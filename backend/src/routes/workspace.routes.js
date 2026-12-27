import { fail, applyRule } from '../services/advanced.js';
import { verifiedEmailRequired } from '../middleware/auth.js';
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';
import { createNotification, notifyBudgetThresholds, notifyLowWalletBalance } from '../services/notification.service.js';

const router = Router();
const amount = z.coerce.number().finite().positive().max(9_999_999_999_999.99);
const optionalText = (limit) => z.string().trim().max(limit).nullable().optional();

async function ownedWallet(userId, walletId) {
  return prisma.wallet.findFirst({ where: { id: walletId, userId } });
}

async function ownedCategory(userId, categoryId, type) {
  if (!categoryId) return null;
  return prisma.category.findFirst({ where: { id: categoryId, userId, type } });
}

function rangeFor(date, period) {
  const dateOnly = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  if (period === 'weekly') {
    dateOnly.setUTCDate(dateOnly.getUTCDate() - ((dateOnly.getUTCDay() + 6) % 7));
    const end = new Date(dateOnly);
    end.setUTCDate(end.getUTCDate() + 7);
    end.setUTCMilliseconds(-1);
    return { startDate: dateOnly, endDate: end };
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

router.post('/wallets/transfers', verifiedEmailRequired, async (req, res, next) => {
  try {
    const data = z.object({
      fromWalletId: z.string().min(1),
      toWalletId: z.string().min(1),
      amount,
      note: optionalText(500),
      transferredAt: z.coerce.date().optional()
    }).strict().parse(req.body);
    if (data.fromWalletId === data.toWalletId) return res.status(400).json({ message: 'Ví chuyển và ví nhận phải khác nhau' });
    const [from, to] = await Promise.all([
      ownedWallet(req.userId, data.fromWalletId),
      ownedWallet(req.userId, data.toWalletId)
    ]);
    if (!from || !to) return res.status(404).json({ message: 'Không tìm thấy ví thuộc tài khoản' });
    if (from.currency !== to.currency) return res.status(400).json({ message: 'Chỉ hỗ trợ chuyển giữa các ví cùng loại tiền tệ' });
    const transfer = await prisma.$transaction(async (tx) => {
      const debited = await tx.wallet.updateMany({
        where: { id: from.id, userId: req.userId, balance: { gte: data.amount } },
        data: { balance: { decrement: data.amount } }
      });
      if (!debited.count) throw Object.assign(new Error('Số dư ví không đủ'), { status: 409 });
      await tx.wallet.update({ where: { id: to.id }, data: { balance: { increment: data.amount } } });
      await notifyLowWalletBalance(tx, { userId: req.userId, walletId: from.id, now: data.transferredAt || new Date() });
      return tx.walletTransfer.create({
        data: {
          userId: req.userId,
          fromWalletId: from.id,
          toWalletId: to.id,
          amount: data.amount,
          note: data.note,
          transferredAt: data.transferredAt
        },
        include: { fromWallet: true, toWallet: true }
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(201).json(serialize(transfer));
  } catch (error) { next(error); }
});

router.post('/wallets/external-transfers', verifiedEmailRequired, async (req, res, next) => {
  try {
    const data = z.object({
      fromWalletId: z.string().min(1),
      bankName: z.string().trim().min(2).max(80),
      bankBin: z.string().regex(/^[0-9]{6}$/),
      accountNumber: z.string().regex(/^[0-9]{4,19}$/),
      accountName: z.string().trim().min(2).max(100),
      amount,
      note: optionalText(180)
    }).strict().parse(req.body);
    const wallet = await ownedWallet(req.userId, data.fromWalletId);
    if (!wallet) return res.status(404).json({ message: 'Không tìm thấy ví chuyển thuộc tài khoản.' });
    if (wallet.currency !== 'VND') return res.status(400).json({ message: 'Chuyển VietQR chỉ hỗ trợ ví có đơn vị VND.' });

    const transfer = await prisma.$transaction(async (tx) => {
      const debited = await tx.wallet.updateMany({
        where: { id: wallet.id, userId: req.userId, currency: 'VND', balance: { gte: data.amount } },
        data: { balance: { decrement: data.amount } }
      });
      if (!debited.count) throw Object.assign(new Error('Số dư ví không đủ.'), { status: 409 });
      await notifyLowWalletBalance(tx, { userId: req.userId, walletId: wallet.id });
      return tx.walletTransfer.create({
        data: {
          user: { connect: { id: req.userId } },
          fromWallet: { connect: { id: wallet.id } },
          destinationBankName: data.bankName,
          destinationBankBin: data.bankBin,
          destinationAccount: data.accountNumber,
          destinationAccountName: data.accountName,
          amount: data.amount,
          note: data.note
        },
        include: { fromWallet: true, toWallet: true }
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(201).json(serialize(transfer));
  } catch (error) { next(error); }
});

router.get('/wallets/transfers', async (req, res, next) => {
  try {
    const page = z.coerce.number().int().min(1).default(1).parse(req.query.page);
    const limit = z.coerce.number().int().min(1).max(100).default(30).parse(req.query.limit);
    const [items, total] = await Promise.all([
      prisma.walletTransfer.findMany({
        where: { userId: req.userId },
        include: { fromWallet: true, toWallet: true },
        orderBy: { transferredAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.walletTransfer.count({ where: { userId: req.userId } })
    ]);
    res.json({ items: serialize(items), page, limit, total });
  } catch (error) { next(error); }
});

router.delete('/wallets/transfers/:id', async (req, res, next) => {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const transfer = await tx.walletTransfer.findFirst({
        where: { id: req.params.id, userId: req.userId },
        include: { fromWallet: true, toWallet: true }
      });
      if (!transfer) throw Object.assign(new Error('Giao dịch chuyển tiền không tồn tại'), { status: 404 });
      if (!transfer.toWalletId || !transfer.toWallet) {
        throw Object.assign(new Error('Chuyển khoản ngân hàng đã xác nhận không thể hoàn tác trong ứng dụng. Hãy xử lý hoàn tiền qua ngân hàng.'), { status: 409 });
      }
      if (transfer.fromWallet.userId !== req.userId || transfer.toWallet.userId !== req.userId
        || transfer.fromWallet.currency !== transfer.toWallet.currency) {
        throw Object.assign(new Error('Thông tin ví của giao dịch không hợp lệ; không thể hoàn tác.'), { status: 409 });
      }
      const amount = Number(transfer.amount);
      const claimed = await tx.walletTransfer.deleteMany({ where: { id: transfer.id, userId: req.userId } });
      if (claimed.count !== 1) throw Object.assign(new Error('Giao dịch đã được hoàn tác hoặc không còn tồn tại.'), { status: 409 });
      const debited = await tx.wallet.updateMany({
        where: { id: transfer.toWalletId, userId: req.userId, balance: { gte: amount } },
        data: { balance: { decrement: amount } }
      });
      if (debited.count !== 1) {
        throw Object.assign(new Error('Số dư ví nhận không đủ để hoàn tác. Hãy kiểm tra số dư trước khi thử lại.'), { status: 409 });
      }
      const credited = await tx.wallet.updateMany({
        where: { id: transfer.fromWalletId, userId: req.userId },
        data: { balance: { increment: amount } }
      });
      if (credited.count !== 1) throw Object.assign(new Error('Không thể cập nhật ví chuyển; thao tác đã được hủy.'), { status: 409 });
      return { reversedTransferId: transfer.id, amount };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.json(result);
  } catch (error) { next(error); }
});

router.post('/wallets/:id/adjustments', async (req, res, next) => {
  try {
    const data = z.object({
      type: z.enum(['income', 'expense']),
      amount,
      note: optionalText(500),
      date: z.coerce.date().optional()
    }).strict().parse(req.body);
    const wallet = await ownedWallet(req.userId, req.params.id);
    if (!wallet) return res.status(404).json({ message: 'Ví không tồn tại' });
    const transaction = await prisma.$transaction(async (tx) => {
      const entry = await tx.transaction.create({
        data: {
          userId: req.userId,
          walletId: wallet.id,
          type: data.type,
          amount: data.amount,
          note: data.note || (data.type === 'income' ? 'Cộng tiền vào ví' : 'Trừ tiền khỏi ví'),
          date: data.date
        },
        include: { wallet: true }
      });
      if (data.type === 'expense') {
        const debited = await tx.wallet.updateMany({
          where: { id: wallet.id, userId: req.userId, balance: { gte: data.amount } },
          data: { balance: { decrement: data.amount } }
        });
        if (!debited.count) throw Object.assign(new Error('Số dư ví không đủ'), { status: 409 });
      } else {
        await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: data.amount } } });
      }
      await notifyLowWalletBalance(tx, { userId: req.userId, walletId: wallet.id, now: data.date || new Date() });
      await createNotification(tx, {
        userId: req.userId,
        kind: 'transaction',
        title: 'Số dư ví đã được cập nhật',
        body: `${data.type === 'income' ? 'Đã cộng' : 'Đã trừ'} tiền từ ${wallet.name}.`
      });
      return entry;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(201).json(serialize(transaction));
  } catch (error) { next(error); }
});

router.get('/recurring', async (req, res, next) => {
  try {
    const items = await prisma.recurringTransaction.findMany({
      where: { userId: req.userId },
      include: { wallet: true, category: true },
      orderBy: { nextRunAt: 'asc' }
    });
    res.json(serialize(items));
  } catch (error) { next(error); }
});

async function validateSubscription(userId, plan) {
  if (!plan.merchant || plan.type !== 'expense' || !['monthly', 'yearly'].includes(plan.frequency)) {
    fail(400, 'Gói đăng ký cần tên dịch vụ và chu kỳ chi theo tháng hoặc năm.');
  }
  const wallet = await ownedWallet(userId, plan.walletId);
  if (wallet?.currency !== 'VND') fail(400, 'Hãy chọn ví VND.');
  const vietnamDay = date => new Date(+date + 7 * 3600000).toISOString().slice(0, 10);
  if (plan.isActive && vietnamDay(plan.nextRunAt) < vietnamDay(new Date())) {
    fail(400, 'Chọn ngày gia hạn mới để tránh ghi phí cho kỳ đã qua.');
  }
}

router.post('/recurring', async (req, res, next) => {
  try {
    const data = z.object({
      isSubscription: z.boolean().optional(),
      walletId: z.string(),
      categoryId: z.string().nullable().optional(),
      type: z.enum(['income', 'expense']),
      amount,
      note: optionalText(500),
      merchant: optionalText(120),
      frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
      startAt: z.coerce.date(),
      endAt: z.coerce.date().nullable().optional()
    }).strict().parse(req.body);
    if (!(await ownedWallet(req.userId, data.walletId))) return res.status(404).json({ message: 'Ví không tồn tại' });
    if (data.categoryId && !(await ownedCategory(req.userId, data.categoryId, data.type))) {
      return res.status(400).json({ message: 'Danh mục không hợp lệ' });
    }
    if (data.endAt && data.endAt < data.startAt) return res.status(400).json({ message: 'Ngày kết thúc phải sau ngày bắt đầu' });
    if (data.isSubscription) {
      if (!req.emailVerified) fail(403, 'Hãy xác minh email.');
      await validateSubscription(req.userId, { ...data, isActive: true, nextRunAt: data.startAt });
      if (!req.disabledModules.has('rules')) await applyRule(req.userId, data);
    }
    const item = await prisma.recurringTransaction.create({
      data: { ...data, userId: req.userId, nextRunAt: data.startAt },
      include: { wallet: true, category: true }
    });
    res.status(201).json(serialize(item));
  } catch (error) { next(error); }
});

router.put('/recurring/:id', async (req, res, next) => {
  try {
    const data = z.object({
      walletId: z.string().optional(),
      categoryId: z.string().nullable().optional(),
      type: z.enum(['income', 'expense']).optional(),
      amount: amount.optional(),
      note: optionalText(500),
      merchant: optionalText(120),
      frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']).optional(),
      nextRunAt: z.coerce.date().optional(),
      endAt: z.coerce.date().nullable().optional(),
      isActive: z.boolean().optional()
    }).strict().parse(req.body);
    const item = await prisma.recurringTransaction.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!item) return res.status(404).json({ message: 'Giao dịch định kỳ không tồn tại' });
    const type = data.type || item.type;
    const nextRunAt = data.nextRunAt || item.nextRunAt;
    const endAt = data.endAt === undefined ? item.endAt : data.endAt;
    if (data.walletId && !(await ownedWallet(req.userId, data.walletId))) return res.status(404).json({ message: 'Ví không tồn tại' });
    if (data.categoryId && !(await ownedCategory(req.userId, data.categoryId, type))) return res.status(400).json({ message: 'Danh mục không hợp lệ' });
    if (!item.isSubscription && data.nextRunAt && data.nextRunAt < item.startAt) return res.status(400).json({ message: 'Ngày chạy tiếp theo không thể trước ngày bắt đầu' });
    if (endAt && endAt < nextRunAt) return res.status(400).json({ message: 'Ngày kết thúc không thể trước lần chạy tiếp theo' });
    const updateData = { ...data };
    if (item.isSubscription) {
      if (!req.emailVerified) fail(403, 'Hãy xác minh email.');
      await validateSubscription(req.userId, { ...item, ...data });
      if (data.categoryId === null) {
        const plan = { ...item, ...data };
        if (!req.disabledModules.has('rules')) await applyRule(req.userId, plan);
        updateData.categoryId = plan.categoryId;
      }
      if (data.nextRunAt && await prisma.recurringRun.findUnique({
        where: { recurringId_scheduledFor: { recurringId: item.id, scheduledFor: data.nextRunAt } }
      })) fail(409, 'Kỳ này đã được ghi. Hãy chọn ngày gia hạn khác.');
      if (data.nextRunAt && +data.nextRunAt !== +item.nextRunAt) updateData.startAt = data.nextRunAt;
    }
    if (data.type && data.type !== item.type && data.categoryId === undefined && item.categoryId) {
      const category = await ownedCategory(req.userId, item.categoryId, type);
      if (!category) updateData.categoryId = null;
    }
    const updated = await prisma.recurringTransaction.update({
      where: { id: item.id, nextRunAt: item.nextRunAt },
      data: updateData,
      include: { wallet: true, category: true }
    });
    res.json(serialize(updated));
  } catch (error) { next(error); }
});

router.delete('/recurring/:id', async (req, res, next) => {
  try {
    const result = await prisma.recurringTransaction.deleteMany({ where: { id: req.params.id, userId: req.userId } });
    if (!result.count) return res.status(404).json({ message: 'Giao dịch định kỳ không tồn tại' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.get('/recurring/:id/runs', async (req, res, next) => {
  try {
    const plan = await prisma.recurringTransaction.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!plan) return res.status(404).json({ message: 'Giao dịch định kỳ không tồn tại' });
    const runs = await prisma.recurringRun.findMany({
      where: { recurringId: plan.id },
      include: { transaction: true },
      orderBy: { scheduledFor: 'desc' },
      take: 100
    });
    res.json(serialize(runs));
  } catch (error) { next(error); }
});

router.get('/goals', async (req, res, next) => {
  try {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000);
    const goals = await prisma.savingGoal.findMany({
      where: { userId: req.userId },
      include: { contributions: { where: { createdAt: { gte: thirtyDaysAgo } }, orderBy: { createdAt: 'desc' } } },
      orderBy: { createdAt: 'desc' }
    });
    res.json(serialize(goals.map((goal) => {
      const remainingAmount = Math.max(0, Number(goal.targetAmount) - Number(goal.savedAmount));
      const daysRemaining = goal.deadline
        ? Math.max(0, Math.ceil((new Date(goal.deadline).getTime() - now.getTime()) / 86400000))
        : null;
      const dailyRequired = daysRemaining !== null && remainingAmount > 0
        ? remainingAmount / Math.max(1, daysRemaining)
        : null;
      const recentSaved = goal.contributions.reduce((sum, item) => sum + Number(item.amount), 0);
      const recentDailyAverage = recentSaved / 30;
      const projectedByDeadline = daysRemaining === null ? null
        : Number(goal.savedAmount) + recentDailyAverage * daysRemaining;
      return {
        ...goal,
        progress: Math.min(100, Number(goal.savedAmount) / Number(goal.targetAmount) * 100),
        remainingAmount,
        daysRemaining,
        dailyRequired,
        monthlyRequired: dailyRequired === null ? null : dailyRequired * 30,
        recentSaved,
        recentDailyAverage,
        projectedByDeadline,
        atRisk: goal.status === 'active' && remainingAmount > 0 && daysRemaining !== null
          && (daysRemaining === 0 || projectedByDeadline < Number(goal.targetAmount))
      };
    })));
  } catch (error) { next(error); }
});

router.post('/goals', async (req, res, next) => {
  try {
    const data = z.object({
      name: z.string().trim().min(1).max(100),
      targetAmount: amount,
      deadline: z.coerce.date().nullable().optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
    }).strict().parse(req.body);
    const goal = await prisma.savingGoal.create({ data: { ...data, userId: req.userId } });
    res.status(201).json(serialize(goal));
  } catch (error) { next(error); }
});

router.put('/goals/:id', async (req, res, next) => {
  try {
    const data = z.object({
      name: z.string().trim().min(1).max(100).optional(),
      targetAmount: amount.optional(),
      deadline: z.coerce.date().nullable().optional(),
      status: z.enum(['active', 'paused']).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
    }).strict().parse(req.body);
    const goal = await prisma.savingGoal.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!goal) return res.status(404).json({ message: 'Mục tiêu không tồn tại' });
    if (goal.challengeDays && ((data.targetAmount && !goal.targetAmount.eq(data.targetAmount)) ||
        (data.deadline !== undefined && +data.deadline !== +goal.deadline) || goal.status === 'completed')) {
      fail(409, 'Thử thách có hạn và số tiền cố định.');
    }
    if (data.targetAmount && data.targetAmount < Number(goal.savedAmount)) {
      return res.status(400).json({ message: 'Mục tiêu không thể thấp hơn số tiền đã tiết kiệm' });
    }
    res.json(serialize(await prisma.savingGoal.update({ where: { id: goal.id }, data })));
  } catch (error) { next(error); }
});

router.delete('/goals/:id', async (req, res, next) => {
  try {
    const result = await prisma.savingGoal.deleteMany({ where: { id: req.params.id, userId: req.userId } });
    if (!result.count) return res.status(404).json({ message: 'Mục tiêu không tồn tại' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.get('/goals/:id/contributions', async (req, res, next) => {
  try {
    const goal = await prisma.savingGoal.findFirst({
      where: { id: req.params.id, userId: req.userId },
      select: { id: true }
    });
    if (!goal) return res.status(404).json({ message: 'Mục tiêu không tồn tại' });
    const items = await prisma.goalContribution.findMany({
      where: { goalId: goal.id },
      include: { wallet: { select: { id: true, name: true, currency: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100
    });
    res.json(serialize(items.map((item) => ({ ...item, canReverse: Boolean(item.walletId && item.transactionId) }))));
  } catch (error) { next(error); }
});

router.post('/goals/:id/contributions', async (req, res, next) => {
  try {
    const data = z.object({
      walletId: z.string().min(1),
      amount,
      note: optionalText(300)
    }).strict().parse(req.body);
    const result = await prisma.$transaction(async (tx) => {
      const goal = await tx.savingGoal.findFirst({ where: { id: req.params.id, userId: req.userId } });
      if (!goal) throw Object.assign(new Error('Mục tiêu không tồn tại'), { status: 404 });
      if (goal.challengeDays && goal.deadline < new Date()) fail(409, 'Thử thách đã hết hạn.');
      if (goal.status !== 'active') throw Object.assign(new Error('Chỉ có thể đóng góp cho mục tiêu đang hoạt động'), { status: 409 });
      const wallet = await tx.wallet.findFirst({ where: { id: data.walletId, userId: req.userId } });
      if (!wallet) throw Object.assign(new Error('Ví không tồn tại'), { status: 404 });
      const settings = await tx.userSettings.findUnique({ where: { userId: req.userId }, select: { currency: true } });
      const goalCurrency = settings?.currency || 'VND';
      if (wallet.currency !== goalCurrency) {
        throw Object.assign(new Error('Ví phải sử dụng loại tiền ' + goalCurrency + ' theo cài đặt tài khoản'), { status: 400 });
      }
      const nextSaved = Number(goal.savedAmount) + data.amount;
      if (nextSaved > Number(goal.targetAmount)) throw Object.assign(new Error('Khoản tiết kiệm vượt số tiền còn lại của mục tiêu'), { status: 400 });
      const debited = await tx.wallet.updateMany({
        where: { id: wallet.id, userId: req.userId, balance: { gte: data.amount } },
        data: { balance: { decrement: data.amount } }
      });
      if (!debited.count) throw Object.assign(new Error('Số dư ví không đủ để đóng góp'), { status: 409 });
      const transaction = await tx.transaction.create({
        data: {
          userId: req.userId,
          walletId: wallet.id,
          type: 'expense',
          amount: data.amount,
          note: data.note || ('Đóng góp mục tiêu tiết kiệm: ' + goal.name)
        }
      });
      const updatedCount = await tx.savingGoal.updateMany({
        where: { id: goal.id, userId: req.userId, savedAmount: goal.savedAmount, status: 'active' },
        data: {
          savedAmount: { increment: data.amount },
          ...(nextSaved >= Number(goal.targetAmount) ? { status: 'completed' } : {})
        }
      });
      if (!updatedCount.count) throw Object.assign(new Error('Mục tiêu vừa thay đổi; vui lòng tải lại và thử lại'), { status: 409 });
      const updated = await tx.savingGoal.findUnique({ where: { id: goal.id } });
      const contribution = await tx.goalContribution.create({
        data: { goalId: goal.id, walletId: wallet.id, transactionId: transaction.id, amount: data.amount, note: data.note }
      });
      if (updated.status === 'completed') {
        await createNotification(tx, {
          userId: req.userId,
          kind: 'goal',
          title: 'Bạn đã hoàn thành mục tiêu tiết kiệm',
          body: 'Chúc mừng! Mục tiêu "' + goal.name + '" đã hoàn thành.',
          dedupeKey: 'goal-completed:' + goal.id
        });
      }
      return { contribution, goal: updated, transaction };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(201).json(serialize(result));
  } catch (error) { next(error); }
});

// Reverse a contribution atomically; legacy contributions without wallet/transaction
// links are intentionally blocked instead of guessing which wallet to credit.
router.delete('/goals/:id/contributions/:contributionId', async (req, res, next) => {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const contribution = await tx.goalContribution.findFirst({
        where: {
          id: req.params.contributionId,
          goalId: req.params.id,
          goal: { userId: req.userId }
        },
        include: { goal: true, wallet: true, transaction: true }
      });
      if (!contribution) throw Object.assign(new Error('Khoản đóng góp không tồn tại'), { status: 404 });
      if (!contribution.walletId || !contribution.wallet || !contribution.transactionId || !contribution.transaction) {
        throw Object.assign(new Error('Khoản đóng góp cũ thiếu liên kết ví hoặc giao dịch; không thể hoàn tác tự động.'), { status: 409 });
      }
      if (contribution.wallet.userId !== req.userId || contribution.transaction.userId !== req.userId
        || contribution.transaction.walletId !== contribution.walletId
        || contribution.transaction.type !== 'expense'
        || Math.abs(Number(contribution.transaction.amount) - Number(contribution.amount)) > 0.000001) {
        throw Object.assign(new Error('Dữ liệu khoản đóng góp không khớp; cần đối soát trước khi hoàn tác.'), { status: 409 });
      }
      const amountToReverse = Number(contribution.amount);
      const nextSaved = Number(contribution.goal.savedAmount) - amountToReverse;
      if (nextSaved < -0.000001) {
        throw Object.assign(new Error('Tiến độ mục tiêu không khớp lịch sử đóng góp; đã hủy hoàn tác.'), { status: 409 });
      }
      const claimed = await tx.goalContribution.deleteMany({
        where: { id: contribution.id, goalId: contribution.goalId, transactionId: contribution.transactionId }
      });
      if (claimed.count !== 1) throw Object.assign(new Error('Khoản đóng góp đã được hoàn tác hoặc không còn tồn tại.'), { status: 409 });
      const updatedGoal = await tx.savingGoal.updateMany({
        where: { id: contribution.goalId, userId: req.userId, savedAmount: contribution.goal.savedAmount },
        data: {
          savedAmount: { decrement: amountToReverse },
          ...(contribution.goal.status === 'completed' && nextSaved < Number(contribution.goal.targetAmount)
            ? { status: 'active' } : {})
        }
      });
      if (!updatedGoal.count) throw Object.assign(new Error('Tiến độ mục tiêu vừa thay đổi; vui lòng tải lại.'), { status: 409 });
      await tx.wallet.update({
        where: { id: contribution.walletId },
        data: { balance: { increment: amountToReverse } }
      });
      const deletedTransaction = await tx.transaction.deleteMany({
        where: { id: contribution.transactionId, userId: req.userId }
      });
      if (!deletedTransaction.count) throw Object.assign(new Error('Không thể xóa giao dịch đóng góp; đã hủy hoàn tác.'), { status: 409 });
      if (contribution.goal.status === 'completed') {
        await tx.notification.deleteMany({ where: { dedupeKey: 'goal-completed:' + contribution.goalId, userId: req.userId } });
      }
      return { id: contribution.id, goalId: contribution.goalId, savedAmount: nextSaved };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.json(serialize(result));
  } catch (error) { next(error); }
});
router.get('/debts', async (req, res, next) => {
  try {
    const debts = await prisma.debt.findMany({
      where: { userId: req.userId },
      include: { payments: { orderBy: { paidAt: 'desc' }, take: 10 } },
      orderBy: [{ status: 'asc' }, { dueAt: 'asc' }]
    });
    const totals = debts.reduce((result, debt) => {
      const remaining = Math.max(0, Number(debt.principal) - Number(debt.paidAmount));
      result[debt.type] += remaining;
      return result;
    }, { payable: 0, receivable: 0 });
    res.json({ items: serialize(debts), totals });
  } catch (error) { next(error); }
});

router.post('/debts', async (req, res, next) => {
  try {
    const data = z.object({
      type: z.enum(['payable', 'receivable']),
      counterparty: z.string().trim().min(1).max(120),
      description: optionalText(500),
      principal: amount,
      borrowedAt: z.coerce.date().optional(),
      dueAt: z.coerce.date().nullable().optional()
    }).strict().parse(req.body);
    const debt = await prisma.debt.create({ data: { ...data, userId: req.userId } });
    res.status(201).json(serialize(debt));
  } catch (error) { next(error); }
});

router.put('/debts/:id', async (req, res, next) => {
  try {
    const data = z.object({
      counterparty: z.string().trim().min(1).max(120).optional(),
      principal: amount.optional(),
      description: optionalText(500),
      dueAt: z.coerce.date().nullable().optional(),
      status: z.enum(['open', 'settled', 'overdue']).optional()
    }).strict().parse(req.body);
    const debt = await prisma.debt.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!debt) return res.status(404).json({ message: 'Khoản nợ không tồn tại' });
    if (data.principal !== undefined && data.principal < Number(debt.paidAmount)) {
      return res.status(400).json({ message: 'Số tiền gốc không thể thấp hơn số tiền đã thanh toán.' });
    }
    const nextPrincipal = data.principal ?? Number(debt.principal);
    const fullyPaid = Number(debt.paidAmount) >= nextPrincipal;
    if (data.status === 'settled' && !fullyPaid) {
      return res.status(400).json({ message: 'Không thể đánh dấu đã tất toán khi khoản nợ vẫn còn dư.' });
    }
    if (data.status && data.status !== 'settled' && fullyPaid) {
      return res.status(409).json({ message: 'Khoản nợ đã thanh toán đủ; không thể chuyển về trạng thái chưa tất toán.' });
    }
    const updateData = { ...data };
    if (data.principal !== undefined && data.status === undefined) {
      updateData.status = fullyPaid ? 'settled'
        : (data.dueAt ?? debt.dueAt) && (data.dueAt ?? debt.dueAt) < new Date() ? 'overdue' : 'open';
    }
    const result = await prisma.debt.updateMany({ where: { id: debt.id, userId: req.userId }, data: updateData });
    if (!result.count) return res.status(404).json({ message: 'Khoản nợ không tồn tại' });
    res.json(serialize(await prisma.debt.findFirst({ where: { id: debt.id, userId: req.userId } })));
  } catch (error) { next(error); }
});

router.delete('/debts/:id', async (req, res, next) => {
  try {
    const result = await prisma.debt.deleteMany({ where: { id: req.params.id, userId: req.userId } });
    if (!result.count) return res.status(404).json({ message: 'Khoản nợ không tồn tại' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.post('/debts/:id/payments', async (req, res, next) => {
  try {
    const data = z.object({
      walletId: z.string(),
      amount,
      paidAt: z.coerce.date().optional(),
      note: optionalText(300)
    }).strict().parse(req.body);
    const wallet = await ownedWallet(req.userId, data.walletId);
    if (!wallet) return res.status(404).json({ message: 'Ví không tồn tại' });
    const result = await prisma.$transaction(async (tx) => {
      const debt = await tx.debt.findFirst({ where: { id: req.params.id, userId: req.userId } });
      if (!debt) throw Object.assign(new Error('Khoản nợ không tồn tại'), { status: 404 });
      const remaining = Number(debt.principal) - Number(debt.paidAmount);
      if (data.amount > remaining) throw Object.assign(new Error('Số tiền thanh toán vượt dư nợ'), { status: 400 });
      const type = debt.type === 'payable' ? 'expense' : 'income';
      const transaction = await tx.transaction.create({
        data: {
          userId: req.userId,
          walletId: wallet.id,
          type,
          amount: data.amount,
          note: data.note || `Thanh toán khoản ${debt.type === 'payable' ? 'nợ' : 'cho vay'}: ${debt.counterparty}`,
          date: data.paidAt
        }
      });
      if (type === 'expense') {
        const debited = await tx.wallet.updateMany({
          where: { id: wallet.id, userId: req.userId, balance: { gte: data.amount } },
          data: { balance: { decrement: data.amount } }
        });
        if (!debited.count) throw Object.assign(new Error('Số dư ví không đủ'), { status: 409 });
      } else {
        await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: data.amount } } });
      }
      await notifyLowWalletBalance(tx, { userId: req.userId, walletId: wallet.id });
      const paidAmount = Number(debt.paidAmount) + data.amount;
      const updatedDebt = await tx.debt.update({
        where: { id: debt.id },
        data: { paidAmount, status: paidAmount >= Number(debt.principal) ? 'settled' : 'open' }
      });
      const payment = await tx.debtPayment.create({
        data: { debtId: debt.id, walletId: wallet.id, transactionId: transaction.id, amount: data.amount, paidAt: data.paidAt, note: data.note }
      });
      await createNotification(tx, {
        userId: req.userId,
        kind: 'debt',
        title: 'Đã ghi nhận thanh toán khoản nợ',
        body: `${debt.counterparty}: đã thanh toán ${data.amount}.`
      });
      if (type === 'expense') await notifyBudgetThresholds(tx, { userId: req.userId, categoryId: null, transactionDate: data.paidAt || new Date() });
      return { payment, debt: updatedDebt };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(201).json(serialize(result));
  } catch (error) { next(error); }
});

// Revert a debt payment as one atomic operation. Deleting the payment record
// removes it from the effective payment history; the linked transaction is
// deleted only after the wallet and debt aggregates have been reconciled.
router.delete('/debts/:id/payments/:paymentId', async (req, res, next) => {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const payment = await tx.debtPayment.findFirst({
        where: {
          id: req.params.paymentId,
          debtId: req.params.id,
          debt: { userId: req.userId }
        },
        include: { debt: true, wallet: true, transaction: true }
      });
      if (!payment) throw Object.assign(new Error('Khoản thanh toán không tồn tại'), { status: 404 });
      if (!payment.transactionId || !payment.transaction || !payment.wallet) {
        throw Object.assign(new Error('Khoản thanh toán thiếu liên kết giao dịch hoặc ví; không thể hoàn tác tự động.'), { status: 409 });
      }
      if (payment.transaction.userId !== req.userId || payment.wallet.userId !== req.userId) {
        throw Object.assign(new Error('Không có quyền hoàn tác khoản thanh toán này'), { status: 404 });
      }
      const amount = Number(payment.amount);
      const debt = payment.debt;
      const expectedTransactionType = debt.type === 'payable' ? 'expense' : 'income';
      if (payment.transaction.walletId !== payment.walletId
        || payment.transaction.type !== expectedTransactionType
        || Math.abs(Number(payment.transaction.amount) - amount) > 0.000001) {
        throw Object.assign(new Error('Giao dịch gốc không khớp với khoản thanh toán; cần đối soát thủ công trước khi hoàn tác.'), { status: 409 });
      }
      const nextPaidAmount = Number(debt.paidAmount) - amount;
      if (nextPaidAmount < -0.000001) {
        throw Object.assign(new Error('Dữ liệu dư nợ không khớp với lịch sử thanh toán; đã hủy hoàn tác để bảo toàn dữ liệu.'), { status: 409 });
      }

      // Claim the payment first. Concurrent reversals serialize on this row;
      // only one request can delete the matching payment record.
      const claimed = await tx.debtPayment.deleteMany({
        where: {
          id: payment.id,
          debtId: debt.id,
          transactionId: payment.transactionId
        }
      });
      if (claimed.count !== 1) {
        throw Object.assign(new Error('Khoản thanh toán đã được hoàn tác hoặc không còn tồn tại.'), { status: 409 });
      }

      // Reverse the original wallet effect, using a conditional update so an
      // income reversal cannot silently make a wallet negative.
      const walletUpdate = debt.type === 'payable'
        ? await tx.wallet.updateMany({
            where: { id: payment.walletId, userId: req.userId },
            data: { balance: { increment: amount } }
          })
        : await tx.wallet.updateMany({
            where: { id: payment.walletId, userId: req.userId, balance: { gte: amount } },
            data: { balance: { decrement: amount } }
          });
      if (walletUpdate.count !== 1) {
        throw Object.assign(new Error(debt.type === 'receivable'
          ? 'Số dư ví không đủ để hoàn tác khoản tiền đã thu.'
          : 'Ví không tồn tại hoặc không thuộc tài khoản.'), { status: 409 });
      }

      const debtUpdate = await tx.debt.updateMany({
        where: { id: debt.id, userId: req.userId, paidAmount: { gte: payment.amount } },
        data: {
          paidAmount: { decrement: payment.amount },
          status: nextPaidAmount >= Number(debt.principal) ? 'settled'
            : debt.dueAt && debt.dueAt < new Date() ? 'overdue' : 'open'
        }
      });
      if (debtUpdate.count !== 1) {
        throw Object.assign(new Error('Dư nợ đã thay đổi hoặc không đủ để hoàn tác khoản thanh toán.'), { status: 409 });
      }

      const transactionDelete = await tx.transaction.deleteMany({
        where: { id: payment.transactionId, userId: req.userId }
      });
      if (transactionDelete.count !== 1) {
        throw Object.assign(new Error('Không tìm thấy giao dịch gốc; toàn bộ thao tác hoàn tác đã được hủy.'), { status: 409 });
      }

      const updatedDebt = await tx.debt.findFirst({ where: { id: debt.id, userId: req.userId } });
      const updatedWallet = await tx.wallet.findFirst({ where: { id: payment.walletId, userId: req.userId } });
      return { reversedPaymentId: payment.id, debt: updatedDebt, wallet: updatedWallet };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.json(serialize(result));
  } catch (error) {
    if (error.code === 'P2034') {
      return res.status(409).json({ message: 'Dữ liệu vừa được thay đổi bởi thao tác khác. Vui lòng tải lại và thử lại.' });
    }
    next(error);
  }
});

router.get('/notifications', async (req, res, next) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' },
      take: 100
    });
    res.json(serialize(notifications));
  } catch (error) { next(error); }
});

router.patch('/notifications/read-all', async (req, res, next) => {
  try {
    const result = await prisma.notification.updateMany({
      where: { userId: req.userId, readAt: null },
      data: { readAt: new Date() }
    });
    res.json({ updated: result.count });
  } catch (error) { next(error); }
});

router.patch('/notifications/:id/read', async (req, res, next) => {
  try {
    const result = await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.userId, readAt: null },
      data: { readAt: new Date() }
    });
    if (!result.count) return res.status(404).json({ message: 'Thông báo chưa đọc không tồn tại' });
    res.json({ read: true });
  } catch (error) { next(error); }
});

router.delete('/notifications/:id', async (req, res, next) => {
  try {
    const result = await prisma.notification.deleteMany({ where: { id: req.params.id, userId: req.userId } });
    if (!result.count) return res.status(404).json({ message: 'Thông báo không tồn tại' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.get('/settings', async (req, res, next) => {
  try {
    const settings = await prisma.userSettings.findUnique({ where: { userId: req.userId } });
    res.json(serialize(settings || {
      theme: 'light', language: 'vi', currency: 'VND', dateFormat: 'dd/MM/yyyy', notificationPreferences: {}
    }));
  } catch (error) { next(error); }
});

router.put('/settings', async (req, res, next) => {
  try {
    const data = z.object({
      theme: z.enum(['light', 'dark', 'system']).optional(),
      language: z.enum(['vi', 'en']).optional(),
      currency: z.enum(['VND', 'USD', 'EUR', 'JPY']).optional(),
      dateFormat: z.enum(['dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd']).optional(),
      notificationPreferences: z.record(z.string(), z.boolean()).optional()
    }).strict().parse(req.body);
    const settings = await prisma.userSettings.upsert({
      where: { userId: req.userId },
      create: { userId: req.userId, ...data },
      update: data
    });
    res.json(serialize(settings));
  } catch (error) { next(error); }
});

export default router;