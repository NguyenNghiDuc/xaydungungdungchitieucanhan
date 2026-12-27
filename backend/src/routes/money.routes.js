import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';
import { debit, fail, reverseDebit, schedule, statement } from '../services/credit.js';

const router = Router();
const name = z.string().trim().min(1).max(100);
const amount = z.coerce.number().int().positive().max(9999999999999);
const calendarDay = z.coerce.number().int().min(1).max(31);
const walletId = z.string().min(1).nullable().optional();
const payment = z.object({ walletId }).strict();
const atomic = (fn) => prisma.$transaction(fn, { isolationLevel: 'Serializable' });
const handle =
  (fn, status = 200) =>
  async (req, res, next) => {
    try {
      const data = await fn(req);
      if (status === 204) res.status(204).end();
      else res.status(status).json(serialize(data));
    } catch (error) {
      next(error);
    }
  };

router.get(
  '/templates',
  handle((req) =>
    prisma.transactionTemplate.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' }
    })
  )
);

router.post(
  '/templates',
  handle(async (req) => {
    const input = z
      .object({ name: name.max(80), transactionId: z.string().min(1) })
      .strict()
      .parse(req.body);
    const row = await prisma.transaction.findFirst({
      where: { id: input.transactionId, userId: req.userId },
      select: {
        type: true,
        amount: true,
        note: true,
        merchant: true,
        walletId: true,
        categoryId: true,
        parts: { select: { amount: true, categoryId: true } },
        wallet: { select: { currency: true } }
      }
    });
    if (!row) fail(404, 'Không tìm thấy giao dịch.');
    const { wallet, ...draft } = row;
    return prisma.transactionTemplate.create({
      data: { name: input.name, userId: req.userId, draft: serialize({ ...draft, currency: wallet.currency }) }
    });
  }, 201)
);

router.delete(
  '/templates/:id',
  handle(async (req) => {
    const deleted = await prisma.transactionTemplate.deleteMany({
      where: { id: req.params.id, userId: req.userId }
    });
    if (!deleted.count) fail(404, 'Mẫu không còn tồn tại.');
  }, 204)
);

router.get(
  '/transactions/:id/history',
  handle(async (req) => {
    const row = await prisma.transaction.findFirst({
      where: { id: req.params.id, userId: req.userId },
      select: { createdAt: true, edits: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] } }
    });
    if (!row) fail(404, 'Không tìm thấy giao dịch.');
    return row;
  })
);

router.get(
  '/installments',
  handle((req) =>
    prisma.installmentPlan.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' },
      include: { periods: { orderBy: { number: 'asc' } } }
    })
  )
);

router.post(
  '/installments',
  handle((req) => {
    const data = z
      .object({
        name,
        principal: amount,
        totalInterest: z.coerce.number().int().min(0).max(9999999999999).default(0),
        months: z.coerce.number().int().min(1).max(360),
        firstDue: z.string().date()
      })
      .strict()
      .parse(req.body);
    if (data.principal < data.months || data.totalInterest + data.principal > 9999999999999) {
      fail(400, 'Kiểm tra lại số tiền gốc, lãi và số kỳ.');
    }
    return prisma.installmentPlan.create({
      data: {
        userId: req.userId,
        name: data.name,
        principal: data.principal,
        totalInterest: data.totalInterest,
        periods: { create: schedule(data) }
      },
      include: { periods: { orderBy: { number: 'asc' } } }
    });
  }, 201)
);

router.delete(
  '/installments/:id',
  handle(async (req) => {
    const result = await prisma.installmentPlan.deleteMany({
      where: { id: req.params.id, userId: req.userId, periods: { none: { paidAt: { not: null } } } }
    });
    if (!result.count) fail(409, 'Chỉ có thể xóa kế hoạch chưa ghi nhận thanh toán.');
  }, 204)
);

router.post(
  '/periods/:id/pay',
  handle((req) =>
    atomic(async (tx) => {
      const data = payment.parse(req.body);
      const period = await tx.installmentPeriod.findFirst({
        where: { id: req.params.id, plan: { userId: req.userId } },
        include: { plan: true }
      });
      if (!period) fail(404, 'Không tìm thấy kỳ thanh toán.');
      if (period.paidAt) fail(409, 'Kỳ này đã thanh toán.');
      const transactionId = await debit(
        tx,
        req.userId,
        data.walletId,
        period.principal.plus(period.interest),
        'Trả góp ' + period.plan.name + ' · kỳ ' + period.number
      );
      return tx.installmentPeriod.update({
        where: { id: period.id },
        data: { paidAt: new Date(), transactionId }
      });
    })
  )
);

router.delete(
  '/periods/:id/pay',
  handle(
    (req) =>
      atomic(async (tx) => {
        const period = await tx.installmentPeriod.findFirst({
          where: { id: req.params.id, paidAt: { not: null }, plan: { userId: req.userId } }
        });
        if (!period) fail(404, 'Không tìm thấy khoản thanh toán.');
        await reverseDebit(tx, req.userId, period.transactionId);
        await tx.installmentPeriod.update({
          where: { id: period.id },
          data: { paidAt: null, transactionId: null }
        });
      }),
    204
  )
);

router.get(
  '/cards',
  handle(async (req) => {
    const cards = await prisma.creditCard.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' },
      include: { entries: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] } }
    });
    return cards.map((card) => ({ ...card, statement: statement(card) }));
  })
);

router.post(
  '/cards',
  handle((req) => {
    const { opening, ...details } = z
      .object({
        name,
        creditLimit: amount,
        statementDay: calendarDay,
        dueDay: calendarDay,
        opening: z.coerce.number().int().min(0).default(0)
      })
      .strict()
      .parse(req.body);
    if (opening > details.creditLimit) fail(400, 'Dư nợ ban đầu vượt hạn mức.');
    return prisma.creditCard.create({
      data: {
        ...details,
        userId: req.userId,
        outstanding: opening,
        ...(opening && { entries: { create: { kind: 'charge', amount: opening, note: 'Dư nợ ban đầu' } } })
      }
    });
  }, 201)
);

router.delete(
  '/cards/:id',
  handle(async (req) => {
    const result = await prisma.creditCard.deleteMany({
      where: { id: req.params.id, userId: req.userId, entries: { none: {} } }
    });
    if (!result.count) fail(409, 'Chỉ có thể xóa thẻ chưa có lịch sử ghi sổ.');
  }, 204)
);

router.post(
  '/cards/:id/entries',
  handle(
    (req) =>
      atomic(async (tx) => {
        const data = z
          .object({
            kind: z.enum(['charge', 'payment']),
            amount,
            note: z.string().trim().max(200).default(''),
            walletId
          })
          .strict()
          .parse(req.body);
        const card = await tx.creditCard.findFirst({ where: { id: req.params.id, userId: req.userId } });
        if (!card) fail(404, 'Không tìm thấy thẻ.');
        const paying = data.kind === 'payment';
        if (!paying && data.walletId) fail(400, 'Chi tiêu bằng thẻ không được trừ từ ví.');
        const outstanding = card.outstanding.plus(paying ? -data.amount : data.amount);
        if (outstanding.isNegative()) fail(409, 'Số tiền thanh toán lớn hơn dư nợ.');
        if (outstanding.gt(card.creditLimit)) fail(409, 'Giao dịch vượt hạn mức thẻ.');
        const transactionId = paying
          ? await debit(tx, req.userId, data.walletId, data.amount, 'Thanh toán thẻ ' + card.name)
          : null;
        await tx.creditCard.update({ where: { id: card.id }, data: { outstanding } });
        return tx.cardEntry.create({
          data: {
            cardId: card.id,
            amount: data.amount,
            kind: data.kind,
            note: data.note,
            transactionId
          }
        });
      }),
    201
  )
);

router.delete(
  '/cards/:id/entries/:entryId',
  handle(
    (req) =>
      atomic(async (tx) => {
        const card = await tx.creditCard.findFirst({ where: { id: req.params.id, userId: req.userId } });
        if (!card) fail(404, 'Không tìm thấy thẻ.');
        const entry = await tx.cardEntry.findFirst({
          where: { cardId: card.id },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
        });
        if (!entry || entry.id !== req.params.entryId) fail(409, 'Chỉ có thể hoàn tác bút toán gần nhất.');
        await reverseDebit(tx, req.userId, entry.transactionId);
        await tx.cardEntry.delete({ where: { id: entry.id } });
        const outstanding =
          entry.kind === 'payment' ? card.outstanding.plus(entry.amount) : card.outstanding.minus(entry.amount);
        await tx.creditCard.update({ where: { id: card.id }, data: { outstanding } });
      }),
    204
  )
);

router.get(
  '/rates',
  handle((req) => prisma.exchangeRate.findMany({ where: { userId: req.userId } }))
);
router.put(
  '/rates/:currency',
  handle((req) => {
    const currency = z.enum(['USD', 'EUR']).parse(req.params.currency);
    const { vndPerUnit } = z
      .object({ vndPerUnit: z.coerce.number().min(0.0001).max(99999999999) })
      .strict()
      .parse(req.body);
    const userId_currency = { userId: req.userId, currency };
    return prisma.exchangeRate.upsert({
      where: { userId_currency },
      create: { ...userId_currency, vndPerUnit },
      update: { vndPerUnit }
    });
  })
);

export default router;
