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

function balanceChange(type, amount, reverse = false) {
  const signedAmount = type === 'income' ? amount : -amount;
  return reverse ? -signedAmount : signedAmount;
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
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const [wallets, income, expense, recent, categoryRows] = await Promise.all([
      prisma.wallet.findMany({ where: { userId: req.userId } }),
      prisma.transaction.aggregate({ where: { userId: req.userId, type: 'income', date: { gte: start } }, _sum: { amount: true } }),
      prisma.transaction.aggregate({ where: { userId: req.userId, type: 'expense', date: { gte: start } }, _sum: { amount: true } }),
      prisma.transaction.findMany({ where: { userId: req.userId }, include: { category: true, wallet: true }, orderBy: { date: 'desc' }, take: 8 }),
      prisma.transaction.groupBy({ by: ['categoryId'], where: { userId: req.userId, type: 'expense', date: { gte: start } }, _sum: { amount: true } })
    ]);
    const categories = await prisma.category.findMany({ where: { id: { in: categoryRows.map((row) => row.categoryId).filter(Boolean) }, userId: req.userId } });
    const categoryMap = new Map(categories.map((category) => [category.id, category]));
    res.json(serialize({
      balance: wallets.reduce((sum, wallet) => sum + Number(wallet.balance), 0),
      income: Number(income._sum.amount || 0),
      expense: Number(expense._sum.amount || 0),
      recent,
      byCategory: categoryRows.map((row) => ({
        categoryId: row.categoryId,
        name: categoryMap.get(row.categoryId)?.name || 'Khác',
        color: categoryMap.get(row.categoryId)?.color || '#94a3b8',
        amount: Number(row._sum.amount || 0)
      }))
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
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.search) where.OR = [{ note: { contains: query.search } }, { merchant: { contains: query.search } }];
    if (query.from || query.to) where.date = {};
    if (query.from) where.date.gte = new Date(query.from);
    if (query.to) where.date.lte = new Date(query.to);
    if (query.minAmount || query.maxAmount) {
      where.amount = {
        ...(query.minAmount ? { gte: query.minAmount } : {}),
        ...(query.maxAmount ? { lte: query.maxAmount } : {})
      };
    }
    const [items, total] = await Promise.all([
      prisma.transaction.findMany({
        where,
        include: { category: true, wallet: true, receipt: { select: { id: true, originalName: true } } },
        orderBy: { [query.sort]: query.order },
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
router.get('/transactions/:id', async (req, res, next) => {
  try {
    const transaction = await prisma.transaction.findFirst({
      where: { id: req.params.id, userId: req.userId },
      include: { category: true, wallet: true, receipt: true, recurring: true }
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
router.post('/transactions', async (req, res, next) => {
  try {
    const data = z.object({
      walletId: z.string().min(1),
      categoryId: z.string().nullable().optional(),
      type: z.enum(['income', 'expense']),
      amount: amountSchema,
      note: z.string().trim().max(500).nullable().optional(),
      merchant: z.string().trim().max(120).nullable().optional(),
      date: dateSchema.optional(),
      aiClassified: z.boolean().optional()
    }).strict().parse(req.body);
    if (!(await findOwnedWallet(req.userId, data.walletId))) {
      return res.status(404).json({ message: 'Ví không tồn tại' });
    }
    if (data.categoryId && !(await findOwnedCategory(req.userId, data.categoryId, data.type))) {
      return res.status(400).json({ message: 'Danh mục không hợp lệ với tài khoản hoặc loại giao dịch' });
    }
    const transaction =     await prisma.$transaction(async (tx) => {
      const created = await tx.transaction.create({ data: { ...data, userId: req.userId } });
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
      if (data.categoryId && data.type === 'expense') {
        await notifyBudgetThresholds(tx, { userId: req.userId, categoryId: data.categoryId, transactionDate: created.date });
        await notifySpendingAnomaly(tx, { userId: req.userId, categoryId: data.categoryId, transactionDate: created.date });
      }
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(201).json(serialize(await prisma.transaction.findUnique({
      where: { id: transaction.id }, include: { category: true, wallet: true }
    })));
  } catch (error) { next(error); }
});
router.put('/transactions/:id', async (req, res, next) => {
  try {
    const data = z.object({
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
      const current = await tx.transaction.findFirst({ where: { id: old.id, userId: req.userId } });
      if (!current) throw Object.assign(new Error('Giao dịch không tồn tại'), { status: 404 });
      await tx.wallet.update({
        where: { id: current.walletId },
        data: { balance: { increment: balanceChange(current.type, Number(current.amount), true) } }
      });
      const updated = await tx.transaction.update({ where: { id: current.id }, data });
      if (updated.type === 'expense') {
        const debited = await tx.wallet.updateMany({
          where: { id: updated.walletId, userId: req.userId, balance: { gte: updated.amount } },
          data: { balance: { decrement: updated.amount } }
        });
        if (!debited.count) throw Object.assign(new Error('Số dư ví không đủ'), { status: 409 });
      } else {
        await tx.wallet.update({ where: { id: updated.walletId }, data: { balance: { increment: updated.amount } } });
      }
      await notifyLowWalletBalance(tx, { userId: req.userId, walletId: updated.walletId });
      if (updated.categoryId && updated.type === 'expense') {
        await notifyBudgetThresholds(tx, { userId: req.userId, categoryId: updated.categoryId, transactionDate: updated.date });
        await notifySpendingAnomaly(tx, { userId: req.userId, categoryId: updated.categoryId, transactionDate: updated.date });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.json(serialize(await prisma.transaction.findUnique({
      where: { id: old.id }, include: { category: true, wallet: true }
    })));
  } catch (error) { next(error); }
});
router.delete('/transactions/:id', async (req, res, next) => {
  try {
    const old = await prisma.transaction.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!old) return res.status(404).json({ message: 'Giao dịch không tồn tại' });
    await prisma.$transaction(async (tx) => {
      await tx.wallet.update({
        where: { id: old.walletId },
        data: { balance: { increment: balanceChange(old.type, Number(old.amount), true) } }
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      await tx.transaction.delete({ where: { id: old.id } });
    });
    res.status(204).end();
  } catch (error) { next(error); }
});

async function budgetResponse(budget, userId) {
  const range = budget.endDate ? { startDate: budget.startDate, endDate: budget.endDate } : getBudgetRange(budget.startDate, budget.period);
  const spent = await prisma.transaction.aggregate({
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
      endDate: dateSchema.optional()
    }).strict().parse(req.body);
    const category = await findOwnedCategory(req.userId, data.categoryId, 'expense');
    if (!category) return res.status(400).json({ message: 'Chỉ có thể lập ngân sách cho danh mục chi tiêu của bạn' });
    const range = getBudgetRange(data.startDate, data.period);
    const startDate = range.startDate;
    const endDate = data.endDate || range.endDate;
    if (endDate < startDate) return res.status(400).json({ message: 'Ngày kết thúc phải sau ngày bắt đầu' });
    const budget = await prisma.budget.create({
      data: { ...data, startDate, endDate, userId: req.userId },
      include: { category: true }
    });
    res.status(201).json(serialize(await budgetResponse(budget, req.userId)));
  } catch (error) { next(error); }
});
router.put('/budgets/:id', async (req, res, next) => {
  try {
    const data = z.object({ amount: amountSchema.optional() }).strict().parse(req.body);
    const result = await prisma.budget.updateMany({ where: { id: req.params.id, userId: req.userId }, data });
    if (!result.count) return res.status(404).json({ message: 'Ngân sách không tồn tại' });
    const budget = await prisma.budget.findFirst({ where: { id: req.params.id, userId: req.userId }, include: { category: true } });
    res.json(serialize(await budgetResponse(budget, req.userId)));
  } catch (error) { next(error); }
});
router.delete('/budgets/:id', async (req, res, next) => {
  try {
    const result = await prisma.budget.deleteMany({ where: { id: req.params.id, userId: req.userId } });
    if (!result.count) return res.status(404).json({ message: 'Ngân sách không tồn tại' });
    res.status(204).end();
  } catch (error) { next(error); }
});

export default router;
