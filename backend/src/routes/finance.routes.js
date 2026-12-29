import { createHash } from 'node:crypto';
import { labelSchema, monthWindow, vietnamMonth } from '../services/finance-part-four.js';
import { checkMonthly, applyRule, fail } from '../services/advanced.js';
import { categoryTotals, categorySum, partsSchema, validateParts, withDetails, snapshot } from '../services/transaction-parts.js';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';
import { Prisma } from '@prisma/client';
import { notifyBudgetThresholds, notifyLowWalletBalance, notifySpendingAnomaly } from '../services/notification.service.js';

const router = Router();
const amountSchema = z.coerce.number().finite().positive().max(9_999_999_999_999.99);
const nameSchema = z.string().trim().min(1).max(80);
const dateSchema = z.coerce.date();

async function findOwnedWallet(userId, walletId) {
  return prisma.wallet.findFirst({ where: { id: walletId, userId } });
}

async function findOwnedCategory(userId, categoryId, type) {
  if (!categoryId) return null;
  return prisma.category.findFirst({ where: { id: categoryId, userId, ...(type ? { type } : {}) } });
}

function getBudgetRange(date, period) {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  if (period === 'weekly') {
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 7);
    end.setUTCMilliseconds(-1);
    return { startDate: start, endDate: end };
  }
  if (period === 'yearly') {
    return {
      startDate: new Date(Date.UTC(date.getUTCFullYear(), 0, 1)),
      endDate: new Date(Date.UTC(date.getUTCFullYear() + 1, 0, 1) - 1)
    };
  }
  return {
    startDate: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)),
    endDate: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) - 1)
  };
}

router.get('/dashboard', async (req, res, next) => {
  try {
    const { start, end } = monthWindow(vietnamMonth());
    const scope = { userId: req.userId, date: { gte: start, lt: end }, wallet: { currency: 'VND' } };
    const [wallets, income, expense, recent, categoryRows] = await Promise.all([
      prisma.wallet.findMany({ where: { userId: req.userId } }),
      prisma.transaction.aggregate({ where: { ...scope, type: 'income' }, _sum: { amount: true } }),
      prisma.transaction.aggregate({ where: { ...scope, type: 'expense' }, _sum: { amount: true } }),
      prisma.transaction.findMany({ where: { userId: req.userId }, include: withDetails, orderBy: { date: 'desc' }, take: 8 }),
      categoryTotals(prisma, { by: ['categoryId'], where: { ...scope, type: 'expense' }, _sum: { amount: true } })
    ]);
    const categories = await prisma.category.findMany({ where: { id: { in: categoryRows.map((row) => row.categoryId).filter(Boolean) }, userId: req.userId } });
    const categoryMap = new Map(categories.map((category) => [category.id, category]));
    const walletBalancesByCurrency = Object.entries(wallets.reduce((totals, wallet) => {
      const currency = String(wallet.currency || 'VND').toUpperCase();
      totals[currency] = (totals[currency] || 0) + Number(wallet.balance);
      return totals;
    }, {})).map(([currency, balance]) => ({ currency, balance }));
    res.json(serialize({
      balance: walletBalancesByCurrency.find((item) => item.currency === 'VND')?.balance || 0,
      walletBalancesByCurrency,
      income: Number(income._sum.amount || 0),
      expense: Number(expense._sum.amount || 0),
      recent,
      byCategory: categoryRows.map((row) => ({
        categoryId: row.categoryId,
        name: categoryMap.get(row.categoryId)?.name || 'Khác',
        color: categoryMap.get(row.categoryId)?.color || '#94a3b8',
        amount: Number(row._sum.amount || 0)
      })).sort((a, b) => b.amount - a.amount)
    }));
  } catch (error) { next(error); }
});

router.get('/wallets', async (req, res, next) => {
  try {
    res.json(serialize(await prisma.wallet.findMany({ where: { userId: req.userId }, orderBy: { createdAt: 'asc' } })));
  } catch (error) { next(error); }
});
router.post('/wallets', async (req, res, next) => {
  try {
    const data = z.object({
      name: nameSchema,
      type: z.enum(['cash', 'bank', 'ewallet']).default('cash'),
      balance: z.coerce.number().finite().min(-9_999_999_999_999.99).max(9_999_999_999_999.99).default(0),
      currency: z.string().trim().length(3).default('VND')
    }).parse(req.body);
    res.status(201).json(serialize(await prisma.wallet.create({ data: { ...data, userId: req.userId } })));
  } catch (error) { next(error); }
});
router.put('/wallets/:id', async (req, res, next) => {
  try {
    const data = z.object({
      name: nameSchema.optional(),
      type: z.enum(['cash', 'bank', 'ewallet']).optional(),
      currency: z.string().trim().length(3).optional()
    }).strict().parse(req.body);
    const wallet = await findOwnedWallet(req.userId, req.params.id);
    if (!wallet) return res.status(404).json({ message: 'Ví không tồn tại' });
    if (data.currency && data.currency !== wallet.currency) {
      const [transactionCount, transferCount, recurringCount] = await Promise.all([
        prisma.transaction.count({ where: { walletId: wallet.id, userId: req.userId } }),
        prisma.walletTransfer.count({ where: { userId: req.userId, OR: [{ fromWalletId: wallet.id }, { toWalletId: wallet.id }] } }),
        prisma.recurringTransaction.count({ where: { walletId: wallet.id, userId: req.userId } })
      ]);
      if (transactionCount || transferCount || recurringCount) {
        return res.status(409).json({
          message: 'Không thể đổi loại tiền của ví đã có giao dịch, chuyển tiền hoặc lịch định kỳ. Hãy tạo ví mới bằng loại tiền cần dùng.'
        });
      }
    }
    res.json(serialize(await prisma.wallet.update({ where: { id: wallet.id }, data })));
  } catch (error) { next(error); }
});
router.delete('/wallets/:id', async (req, res, next) => {
  try {
    const wallet = await findOwnedWallet(req.userId, req.params.id);
    if (!wallet) return res.status(404).json({ message: 'Ví không tồn tại' });
    const transactionCount = await prisma.transaction.count({ where: { walletId: wallet.id, userId: req.userId } });
    if (transactionCount) return res.status(409).json({ message: 'Không thể xóa ví còn giao dịch' });
    const [transfers, recurring] = await Promise.all([
      prisma.walletTransfer.count({ where: { userId: req.userId, OR: [{ fromWalletId: wallet.id }, { toWalletId: wallet.id }] } }),
      prisma.recurringTransaction.count({ where: { walletId: wallet.id, userId: req.userId, isActive: true } })
    ]);
    if (transfers || recurring) return res.status(409).json({ message: 'Ví đang được dùng trong lịch sử chuyển tiền hoặc giao dịch định kỳ' });
    await prisma.wallet.delete({ where: { id: wallet.id } });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.get('/categories', async (req, res, next) => {
  try {
    res.json(serialize(await prisma.category.findMany({ where: { userId: req.userId }, orderBy: { name: 'asc' } })));
  } catch (error) { next(error); }
});
router.post('/categories', async (req, res, next) => {
  try {
    const data = z.object({
      name: nameSchema,
      type: z.enum(['income', 'expense']),
      icon: z.string().trim().max(40).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
    }).strict().parse(req.body);
    res.status(201).json(serialize(await prisma.category.create({ data: { ...data, userId: req.userId } })));
  } catch (error) { next(error); }
});
router.put('/categories/:id', async (req, res, next) => {
  try {
    const data = z.object({
      name: nameSchema.optional(),
      icon: z.string().trim().max(40).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
    }).strict().parse(req.body);
    const result = await prisma.category.updateMany({ where: { id: req.params.id, userId: req.userId }, data });
    if (!result.count) return res.status(404).json({ message: 'Danh mục không tồn tại' });
    res.json(serialize(await prisma.category.findFirst({ where: { id: req.params.id, userId: req.userId } })));
  } catch (error) { next(error); }
});
router.delete('/categories/:id', async (req, res, next) => {
  try {
    const result = await prisma.category.deleteMany({ where: { id: req.params.id, userId: req.userId } });
    if (!result.count) return res.status(404).json({ message: 'Danh mục không tồn tại' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.get('/transactions', async (req, res, next) => {
  try {
    const query = z.object({
      type: z.enum(['income', 'expense']).optional(),
      walletId: z.string().optional(),
      categoryId: z.string().optional(),
      search: z.string().trim().max(100).optional(),
      label: labelSchema.optional(),
      from: z.string().datetime().optional(),
      to: z.string().datetime().optional(),
      minAmount: amountSchema.optional(),
      maxAmount: amountSchema.optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(200).default(100),
      sort: z.enum(['date', 'amount', 'createdAt']).default('date'),
      order: z.enum(['asc', 'desc']).default('desc')
    }).parse(req.query);
    if (query.minAmount && query.maxAmount && query.minAmount > query.maxAmount) {
      return res.status(400).json({ message: 'Số tiền tối thiểu không thể lớn hơn số tiền tối đa' });
    }
    const where = { userId: req.userId };
    if (query.type) where.type = query.type;
    if (query.walletId) where.walletId = query.walletId;
    if (query.from && query.to && new Date(query.from) > new Date(query.to)) {
      return res.status(400).json({ message: 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.' });
    }
    if (query.categoryId) where.AND = [{ OR: [
      { categoryId: query.categoryId }, { parts: { some: { categoryId: query.categoryId } } }
    ] }];
    if (query.label) where.labels = { some: { name: query.label } };
    if (query.search) where.OR = [
      { labels: { some: { name: { contains: query.search } } } },
      { note: { contains: query.search } }, { merchant: { contains: query.search } },
      { category: { name: { contains: query.search } } },
      { parts: { some: { category: { name: { contains: query.search } } } } }
    ];
    if (query.from || query.to) where.date = {};
    if (query.from) where.date.gte = new Date(query.from);
    if (query.to) where.date.lte = new Date(query.to);
    if (query.minAmount || query.maxAmount) {
      where.amount = {
        ...(query.minAmount ? { gte: query.minAmount } : {}),
        ...(query.maxAmount ? { lte: query.maxAmount } : {})
      };
    }
    const [items, total] = await prisma.$transaction([
      prisma.transaction.findMany({
        where,
        include: { ...withDetails, labels: { select: { name: true }, orderBy: { name: 'asc' } }, receipt: { select: { id: true, originalName: true } },
          installmentPayment: { select: { id: true } }, cardPayment: { select: { id: true } },
          _count: { select: { edits: true } } },
        orderBy: [{ [query.sort]: query.order }, { id: query.order }],
        take: query.limit,
        skip: (query.page - 1) * query.limit
      }),
      prisma.transaction.count({ where })
    ]);
    res.set({
      'X-Total-Count': String(total),
      'X-Page': String(query.page),
      'X-Page-Size': String(query.limit)
    }).json(serialize(items));
  } catch (error) { next(error); }
});
function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function assessTransactionRisk(userId, data) {
  const wallet = await findOwnedWallet(userId, data.walletId);
  if (!wallet) return { error: { status: 404, message: 'Ví không tồn tại' } };
  const now = data.date || new Date();
  const recentSince = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const rapidSince = new Date(now.getTime() - 10 * 60 * 1000);
  const [recent, rapid, duplicate] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, walletId: data.walletId, type: 'expense', date: { gte: recentSince, lte: now }, ...(data.categoryId ? { categoryId: data.categoryId } : {}) },
      select: { amount: true }, orderBy: { date: 'desc' }, take: 100
    }),
    prisma.transaction.count({ where: { userId, walletId: data.walletId, date: { gte: rapidSince, lte: now } } }),
    prisma.transaction.findFirst({
      where: { userId, walletId: data.walletId, type: data.type, amount: data.amount, date: { gte: new Date(now.getTime() - 5 * 60 * 1000), lte: new Date(now.getTime() + 5 * 60 * 1000) },
        ...(data.merchant ? { merchant: data.merchant } : {}) },
      select: { id: true, amount: true, merchant: true, date: true }
    })
  ]);
  const amount = Number(data.amount);
  const baseline = median(recent.map((item) => Number(item.amount)));
  const signals = [];
  if (duplicate) signals.push({ code: 'possible_duplicate', severity: 'high', message: 'Có giao dịch cùng số tiền và thông tin gần giống trong vòng 5 phút.' });
  if (data.type === 'expense' && amount >= 1000000 && (!baseline || amount >= baseline * 4)) {
    signals.push({ code: 'unusual_amount', severity: amount >= 5000000 ? 'high' : 'medium', message: baseline ? 'Số tiền cao bất thường so với giao dịch gần đây trong ví.' : 'Giao dịch có giá trị lớn; chưa đủ dữ liệu lịch sử để so sánh.' });
  } else if (data.type === 'expense' && baseline >= 10000 && amount >= 100000 && amount >= baseline * 4) {
    signals.push({ code: 'unusual_amount', severity: 'medium', message: 'Số tiền cao ít nhất 4 lần mức trung vị của các giao dịch cùng danh mục trong 30 ngày.' });
  }
  if (rapid >= 4) signals.push({ code: 'rapid_activity', severity: 'high', message: 'Có ít nhất 4 giao dịch trong ví trong 10 phút gần đây.' });
  const level = signals.some((item) => item.severity === 'high') ? 'high' : signals.length ? 'medium' : 'normal';
  return { requiredConfirmation: signals.length > 0, level, signals, context: { baselineMedian: baseline, recentTransactionCount: recent.length, transactionsInLast10Minutes: rapid, currency: wallet.currency } };
}
router.get('/transactions/:id', async (req, res, next) => {
  try {
    const transaction = await prisma.transaction.findFirst({
      where: { id: req.params.id, userId: req.userId },
      include: { ...withDetails, labels: { select: { name: true }, orderBy: { name: 'asc' } }, receipt: true, recurring: true }
    });
    if (!transaction) return res.status(404).json({ message: 'Giao dịch không tồn tại' });
    res.json(serialize(transaction));
  } catch (error) { next(error); }
});
router.post('/transactions/check-duplicate', async (req, res, next) => {
  try {
    const data = z.object({
      walletId: z.string(),
      type: z.enum(['income', 'expense']),
      amount: amountSchema,
      merchant: z.string().trim().max(120).optional(),
      date: dateSchema
    }).strict().parse(req.body);
    const wallet = await findOwnedWallet(req.userId, data.walletId);
    if (!wallet) return res.status(404).json({ message: 'Ví không tồn tại' });
    const tolerance = 5 * 60 * 1000;
    const matches = await prisma.transaction.findMany({
      where: {
        userId: req.userId,
        walletId: data.walletId,
        type: data.type,
        amount: data.amount,
        date: { gte: new Date(data.date.getTime() - tolerance), lte: new Date(data.date.getTime() + tolerance) },
        ...(data.merchant ? { merchant: data.merchant } : {})
      },
      take: 5,
      orderBy: { date: 'desc' }
    });
    res.json({ duplicate: matches.length > 0, matches: serialize(matches) });
  } catch (error) { next(error); }
});
router.post('/transactions/risk-check', async (req, res, next) => {
  try {
    const data = z.object({ walletId: z.string().min(1), categoryId: z.string().nullable().optional(), type: z.enum(['income', 'expense']), amount: amountSchema, merchant: z.string().trim().max(120).nullable().optional(), date: dateSchema.optional() }).strict().parse(req.body);
    if (data.categoryId && !(await findOwnedCategory(req.userId, data.categoryId, data.type))) return res.status(400).json({ message: 'Danh mục không hợp lệ' });
    const risk = await assessTransactionRisk(req.userId, data);
    if (risk.error) return res.status(risk.error.status).json({ message: risk.error.message });
    res.json(risk);
  } catch (error) { next(error); }
});
router.post('/transactions', async (req, res, next) => {
  try {
    const input = z.object({
      draftId: z.string().uuid().optional(),
      offlineOwner: z.string().optional(),
      parts: partsSchema,
      walletId: z.string().min(1),
      categoryId: z.string().nullable().optional(),
      type: z.enum(['income', 'expense']),
      amount: amountSchema,
      note: z.string().trim().max(500).nullable().optional(),
      merchant: z.string().trim().max(120).nullable().optional(),
      date: dateSchema.optional(),
      aiClassified: z.boolean().optional(),
      riskAcknowledged: z.boolean().optional()
    }).strict().parse(req.body);
    const { draftId, offlineOwner, ...data } = input;
    let payloadHash;
    if (draftId || offlineOwner !== undefined) {
      if (!req.emailVerified || offlineOwner !== req.userId) fail(403, 'Bản nháp thuộc tài khoản khác hoặc chưa xác minh.');
      if (!draftId || !data.date || new Prisma.Decimal(data.amount).decimalPlaces() > 2) fail(400, 'Bản nháp không hợp lệ.');
      payloadHash = createHash('sha256').update(JSON.stringify({ ...data, riskAcknowledged: undefined })).digest('hex');
      const previous = await prisma.syncedDraft.findUnique({ where: { userId_draftId: { userId: req.userId, draftId } } });
      if (previous) {
        if (previous.payloadHash !== payloadHash) fail(409, 'Mã bản nháp đã được sử dụng cho giao dịch khác.');
        return res.json({ id: previous.transactionId, replayed: true });
      }
    }
    if (!req.disabledModules.has('rules')) await applyRule(req.userId, data);
    if (!(await findOwnedWallet(req.userId, data.walletId))) {
      return res.status(404).json({ message: 'Ví không tồn tại' });
    }
    if (data.categoryId && !(await findOwnedCategory(req.userId, data.categoryId, data.type))) {
      return res.status(400).json({ message: 'Danh mục không hợp lệ với tài khoản hoặc loại giao dịch' });
    }
    const risk = await assessTransactionRisk(req.userId, data);
    if (risk.requiredConfirmation && !data.riskAcknowledged) {
      return res.status(409).json({ code: 'TRANSACTION_RISK_CONFIRMATION_REQUIRED', message: 'Giao dịch có dấu hiệu bất thường. Vui lòng kiểm tra và xác nhận trước khi lưu.', risk });
    }
    const { parts = [], riskAcknowledged, ...transactionData } = data;
    const transaction = await prisma.$transaction(async (tx) => {
      await validateParts(tx, req.userId, data.type, data.amount, data.categoryId, parts);
      const created = await tx.transaction.create({ data: {
        ...transactionData, userId: req.userId, ...(parts.length && { parts: { create: parts } })
      } });
      // Keep the receipt and wallet mutation atomic, even when two browser tabs retry.
      if (draftId) await tx.syncedDraft.create({
        data: { userId: req.userId, draftId, transactionId: created.id, payloadHash }
      });
      if (data.type === 'expense') {
        const debited = await tx.wallet.updateMany({
          where: { id: data.walletId, userId: req.userId, balance: { gte: data.amount } },
          data: { balance: { decrement: data.amount } }
        });
        if (!debited.count) throw Object.assign(new Error('Số dư ví không đủ'), { status: 409 });
      } else {
        await tx.wallet.update({ where: { id: data.walletId }, data: { balance: { increment: data.amount } } });
      }
      await notifyLowWalletBalance(tx, { userId: req.userId, walletId: data.walletId, now: created.date });
      if (data.type === 'expense') for (const categoryId of [data.categoryId, ...parts.map(p => p.categoryId)].filter(Boolean)) {
        await notifyBudgetThresholds(tx, { userId: req.userId, categoryId, transactionDate: created.date });
        await notifySpendingAnomaly(tx, { userId: req.userId, categoryId, transactionDate: created.date });
      }
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(201).json(serialize(await prisma.transaction.findUnique({
      where: { id: transaction.id }, include: withDetails
    })));
  } catch (error) { next(error); }
});
router.put('/transactions/:id', async (req, res, next) => {
  try {
    const data = z.object({
      parts: partsSchema,
      walletId: z.string().min(1).optional(),
      categoryId: z.string().nullable().optional(),
      type: z.enum(['income', 'expense']).optional(),
      amount: amountSchema.optional(),
      note: z.string().trim().max(500).nullable().optional(),
      merchant: z.string().trim().max(120).nullable().optional(),
      date: dateSchema.optional()
    }).strict().parse(req.body);
    const old = await prisma.transaction.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!old) return res.status(404).json({ message: 'Giao dịch không tồn tại' });
    const nextWalletId = data.walletId || old.walletId;
    const nextType = data.type || old.type;
    if (!(await findOwnedWallet(req.userId, nextWalletId))) {
      return res.status(404).json({ message: 'Ví không tồn tại' });
    }
    if (data.categoryId && !(await findOwnedCategory(req.userId, data.categoryId, nextType))) {
      return res.status(400).json({ message: 'Danh mục không hợp lệ với tài khoản hoặc loại giao dịch' });
    }
    if (data.categoryId === undefined && data.type && data.type !== old.type && old.categoryId) {
      const category = await findOwnedCategory(req.userId, old.categoryId, nextType);
      if (!category) data.categoryId = null;
    }
    await prisma.$transaction(async (tx) => {
      const current = await tx.transaction.findFirst({
        where: { id: old.id, userId: req.userId },
        include: { ...withDetails, installmentPayment: true, cardPayment: true, debtPayment: { select: { id: true } }, goalContribution: { select: { id: true } } }
      });
      if (!current) throw Object.assign(new Error('Giao dịch không tồn tại'), { status: 404 });
      if (current.installmentPayment || current.cardPayment) {
        throw Object.assign(new Error('Hãy hoàn tác khoản thanh toán trong mục Trả góp hoặc Thẻ tín dụng.'), { status: 409 });
      }
      if (current.debtPayment) {
        throw Object.assign(new Error('Không thể sửa trực tiếp giao dịch thanh toán nợ. Hãy hoàn tác thanh toán từ mục khoản nợ.'), {
          status: 409,
          code: 'DEBT_PAYMENT_TRANSACTION_PROTECTED'
        });
      }
      if (current.goalContribution) {
        throw Object.assign(new Error('Không thể sửa trực tiếp giao dịch đóng góp mục tiêu. Hãy hoàn tác từ mục tiêu tiết kiệm.'), {
          status: 409,
          code: 'GOAL_CONTRIBUTION_TRANSACTION_PROTECTED'
        });
      }

      const nextWalletId = data.walletId || current.walletId;
      const nextType = data.type || current.type;
      const nextAmount = data.amount ?? Number(current.amount);
      const nextCategoryId = data.categoryId === undefined ? current.categoryId : data.categoryId;
      const nextWallet = await tx.wallet.findFirst({ where: { id: nextWalletId, userId: req.userId } });
      if (!nextWallet) throw Object.assign(new Error('Ví không tồn tại'), { status: 404 });
      if (nextCategoryId && !(await tx.category.findFirst({
        where: { id: nextCategoryId, userId: req.userId, type: nextType }
      }))) {
        throw Object.assign(new Error('Danh mục không hợp lệ với tài khoản hoặc loại giao dịch'), { status: 400 });
      }
      const { parts, ...updateData } = data;
      if (parts !== undefined) {
        await validateParts(tx, req.userId, nextType, nextAmount, nextCategoryId, parts);
        updateData.parts = { deleteMany: {}, create: parts };
      } else if (current.parts.length && (nextCategoryId || nextType !== current.type || !current.amount.equals(nextAmount))) {
        throw Object.assign(new Error('Hãy cập nhật các phần chia của giao dịch.'), { status: 400 });
      }
      if (data.categoryId === undefined && data.type && data.type !== current.type && current.categoryId && !nextCategoryId) {
        updateData.categoryId = null;
      } else if (data.categoryId === undefined && data.type && data.type !== current.type && current.categoryId) {
        const compatible = await tx.category.findFirst({
          where: { id: current.categoryId, userId: req.userId, type: nextType },
          select: { id: true }
        });
        if (!compatible) updateData.categoryId = null;
      }

      if (nextWalletId === current.walletId) {
        const oldSigned = current.type === 'income' ? Number(current.amount) : -Number(current.amount);
        const nextSigned = nextType === 'income' ? nextAmount : -nextAmount;
        const delta = nextSigned - oldSigned;
        if (delta < 0) {
          const debited = await tx.wallet.updateMany({
            where: { id: current.walletId, userId: req.userId, balance: { gte: Math.abs(delta) } },
            data: { balance: { decrement: Math.abs(delta) } }
          });
          if (!debited.count) throw Object.assign(new Error('Số dư ví không đủ để điều chỉnh giao dịch'), { status: 409 });
        } else if (delta > 0) {
          await tx.wallet.updateMany({
            where: { id: current.walletId, userId: req.userId },
            data: { balance: { increment: delta } }
          });
        }
      } else {
        const oldWalletUpdate = current.type === 'income'
          ? await tx.wallet.updateMany({
              where: { id: current.walletId, userId: req.userId, balance: { gte: current.amount } },
              data: { balance: { decrement: current.amount } }
            })
          : await tx.wallet.updateMany({
              where: { id: current.walletId, userId: req.userId },
              data: { balance: { increment: current.amount } }
            });
        if (!oldWalletUpdate.count) {
          throw Object.assign(new Error('Không thể hoàn tác ảnh hưởng của giao dịch lên ví cũ'), { status: 409 });
        }
        const nextWalletUpdate = nextType === 'expense'
          ? await tx.wallet.updateMany({
              where: { id: nextWalletId, userId: req.userId, balance: { gte: nextAmount } },
              data: { balance: { decrement: nextAmount } }
            })
          : await tx.wallet.updateMany({
              where: { id: nextWalletId, userId: req.userId },
              data: { balance: { increment: nextAmount } }
            });
        if (!nextWalletUpdate.count) {
          throw Object.assign(new Error(nextType === 'expense' ? 'Số dư ví không đủ' : 'Ví nhận không tồn tại'), { status: 409 });
        }
      }

      const updated = await tx.transaction.update({ where: { id: current.id }, data: updateData, include: withDetails });
      const before = snapshot(current);
      const after = snapshot(updated);
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        await tx.transactionEdit.create({ data: { transactionId: updated.id, before, after } });
      }
      await notifyLowWalletBalance(tx, { userId: req.userId, walletId: current.walletId });
      if (updated.walletId !== current.walletId) {
        await notifyLowWalletBalance(tx, { userId: req.userId, walletId: updated.walletId });
      }
      if (updated.type === 'expense') for (const categoryId of [updated.categoryId, ...updated.parts.map(p => p.categoryId)].filter(Boolean)) {
        await notifyBudgetThresholds(tx, { userId: req.userId, categoryId, transactionDate: updated.date });
        await notifySpendingAnomaly(tx, { userId: req.userId, categoryId, transactionDate: updated.date });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.json(serialize(await prisma.transaction.findUnique({
      where: { id: old.id }, include: withDetails
    })));
  } catch (error) { next(error); }
});
router.delete('/transactions/:id', async (req, res, next) => {
  try {
    const old = await prisma.transaction.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!old) return res.status(404).json({ message: 'Giao dịch không tồn tại' });
    await prisma.$transaction(async (tx) => {
      const current = await tx.transaction.findFirst({
        where: { id: old.id, userId: req.userId },
        include: { labels: { select: { name: true } }, parts: true, edits: true, installmentPayment: true, cardPayment: true, receipt: { select: { id: true } }, recurringRun: { select: { id: true } }, debtPayment: { select: { id: true } }, goalContribution: { select: { id: true } } }
      });
      if (!current) throw Object.assign(new Error('Giao dịch không tồn tại'), { status: 404 });
      if (current.installmentPayment || current.cardPayment) {
        throw Object.assign(new Error('Hãy hoàn tác khoản thanh toán trong mục Trả góp hoặc Thẻ tín dụng.'), { status: 409 });
      }
      if (current.debtPayment) {
        throw Object.assign(new Error('Không thể xóa trực tiếp giao dịch thanh toán nợ. Hãy hoàn tác thanh toán từ mục khoản nợ.'), {
          status: 409,
          code: 'DEBT_PAYMENT_TRANSACTION_PROTECTED'
        });
      }
      if (current.goalContribution) {
        throw Object.assign(new Error('Không thể xóa trực tiếp giao dịch đóng góp mục tiêu. Hãy hoàn tác từ mục tiêu tiết kiệm.'), {
          status: 409,
          code: 'GOAL_CONTRIBUTION_TRANSACTION_PROTECTED'
        });
      }
      const walletUpdate = current.type === 'income'
        ? await tx.wallet.updateMany({
            where: { id: current.walletId, userId: req.userId, balance: { gte: current.amount } },
            data: { balance: { decrement: current.amount } }
          })
        : await tx.wallet.updateMany({
            where: { id: current.walletId, userId: req.userId },
            data: { balance: { increment: current.amount } }
          });
      if (!walletUpdate.count) {
        throw Object.assign(new Error(current.type === 'income'
          ? 'Số dư ví không đủ để hoàn tác khoản thu này. Hãy điều chỉnh số dư hoặc các giao dịch liên quan trước.'
          : 'Ví không tồn tại hoặc không thuộc tài khoản.'), { status: 409 });
      }
      const { debtPayment, goalContribution, receipt, recurringRun, installmentPayment, cardPayment, ...fields } = current;
      await tx.deletedTransaction.create({ data: {
        id: current.id, userId: req.userId,
        snapshot: JSON.parse(JSON.stringify({ ...fields, receiptId: receipt?.id, runId: recurringRun?.id })),
        expiresAt: new Date(Date.now() + 30 * 86_400_000)
      } });
      const deleted = await tx.transaction.deleteMany({ where: { id: current.id, userId: req.userId } });
      if (!deleted.count) throw Object.assign(new Error('Giao dịch không tồn tại'), { status: 404 });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(204).end();
  } catch (error) { next(error); }
});

async function budgetResponse(budget, userId) {
  const range = budget.endDate ? { startDate: budget.startDate, endDate: budget.endDate } : getBudgetRange(budget.startDate, budget.period);
  const spent = await categorySum(prisma, {
    where: {
      userId, categoryId: budget.categoryId, type: 'expense',
      date: { gte: range.startDate, lte: range.endDate }
    },
    _sum: { amount: true }
  });
  return { ...budget, spent: Number(spent._sum.amount || 0) };
}

router.get('/budgets', async (req, res, next) => {
  try {
    const budgets = await prisma.budget.findMany({ where: { userId: req.userId }, include: { category: true }, orderBy: { startDate: 'desc' } });
    res.json(serialize(await Promise.all(budgets.map((budget) => budgetResponse(budget, req.userId)))));
  } catch (error) { next(error); }
});
router.post('/budgets', async (req, res, next) => {
  try {
    const data = z.object({
      categoryId: z.string().min(1),
      amount: amountSchema,
      period: z.enum(['monthly', 'weekly', 'yearly']).default('monthly'),
      startDate: dateSchema,
      rolloverEnabled: z.boolean().optional(),
      endDate: dateSchema.optional()
    }).strict().parse(req.body);
    const category = await findOwnedCategory(req.userId, data.categoryId, 'expense');
    if (!category) return res.status(400).json({ message: 'Chỉ có thể lập ngân sách cho danh mục chi tiêu của bạn' });
    const range = getBudgetRange(data.startDate, data.period);
    const startDate = range.startDate;
    const endDate = data.endDate || range.endDate;
    if (endDate < startDate) return res.status(400).json({ message: 'Ngày kết thúc phải sau ngày bắt đầu' });
    if (data.rolloverEnabled) checkMonthly({ ...data, startDate, endDate });
    const budget = await prisma.$transaction(async tx => {
      if (data.period === 'monthly' && await tx.budget.findFirst({ where: {
        userId: req.userId, categoryId: data.categoryId, period: data.period, startDate
      } })) fail(409, 'Đã có ngân sách cho danh mục này trong tháng.');
      return tx.budget.create({
        data: { ...data, startDate, endDate, userId: req.userId },
        include: { category: true }
      });
    }, { isolationLevel: 'Serializable' });
    res.status(201).json(serialize(await budgetResponse(budget, req.userId)));
  } catch (error) { next(error); }
});
router.put('/budgets/:id', async (req, res, next) => {
  try {
    const data = z.object({ amount: amountSchema.optional(), rolloverEnabled: z.boolean().optional() }).strict().parse(req.body);
    const current = await prisma.budget.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!current) fail(404, 'Ngân sách không tồn tại.');
    if (data.rolloverEnabled) checkMonthly(current);
    if (data.amount && current.carriedIn.gte(data.amount)) fail(400, 'Hạn mức phải lớn hơn phần chuyển đến.');
    const result = await prisma.budget.updateMany({
      where: { id: current.id, userId: req.userId, rolledAt: null, carriedIn: current.carriedIn }, data
    });
    if (!result.count) fail(409, 'Ngân sách đã chốt hoặc vừa thay đổi.');
    const budget = await prisma.budget.findFirst({ where: { id: req.params.id, userId: req.userId }, include: { category: true } });
    res.json(serialize(await budgetResponse(budget, req.userId)));
  } catch (error) { next(error); }
});
router.delete('/budgets/:id', async (req, res, next) => {
  try {
    const result = await prisma.budget.deleteMany({ where: { id: req.params.id, userId: req.userId, rolledAt: null, carriedIn: 0 } });
    if (!result.count) {
      if (!await prisma.budget.findFirst({ where: { id: req.params.id, userId: req.userId } })) fail(404, 'Ngân sách không tồn tại.');
      fail(409, 'Không thể xóa ngân sách đã chốt hoặc đã nhận tiền.');
    }
    res.status(204).end();
  } catch (error) { next(error); }
});

export default router;