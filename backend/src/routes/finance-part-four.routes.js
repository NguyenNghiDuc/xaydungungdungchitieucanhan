import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { verifiedEmailRequired } from '../middleware/auth.js';
import { serialize } from '../utils/serialize.js';
import { fail } from '../services/site.js';
import {
  walletAmount, vndAmount, decimal, labelsSchema, defaultLayout, layoutSchema,
  monthSchema, monthIndex, vietnamMonth, projectPlan, investmentMetrics, createMonthlySummary
} from '../services/finance-part-four.js';

const router = Router();
const id = z.string().min(1).max(191);
const note = z.string().trim().max(300).optional();
const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1) });
const owned = req => ({ id: req.params.id, userId: req.userId });
const handle = (fn, status = 200) => [verifiedEmailRequired, async (req, res, next) => {
  try {
    const result = await fn(req);
    res.set('Cache-Control', 'no-store').status(status);
    if (status === 204) res.end();
    else res.json(serialize(result));
  } catch (err) { next(err); }
}];

router.get('/transactions/labels', ...handle(async req => {
  const labels = await prisma.transactionLabel.groupBy({
    by: ['name'], where: { transaction: { userId: req.userId } }, orderBy: { name: 'asc' }, take: 500
  });
  return labels.map(row => row.name);
}));
router.put('/transactions/:id/labels', ...handle(async req => {
  const { labels } = z.object({ labels: labelsSchema }).strict().parse(req.body);
  return prisma.$transaction(async tx => {
    if (!await tx.transaction.findFirst({ where: owned(req), select: { id: true } })) fail(404, 'Giao dịch không tồn tại.');
    await tx.transactionLabel.deleteMany({ where: { transactionId: req.params.id } });
    if (labels.length) await tx.transactionLabel.createMany({
      data: labels.map(name => ({ transactionId: req.params.id, name })), skipDuplicates: true
    });
    return { labels: await tx.transactionLabel.findMany({ where: { transactionId: req.params.id }, select: { name: true }, orderBy: { name: 'asc' } }) };
  }, { isolationLevel: 'Serializable' });
}));

const reconciliationResult = row => ({ ...row, difference: decimal(row.actualBalance).minus(row.recordedBalance) });
router.get('/reconciliations', ...handle(async req => {
  const { page } = pageSchema.parse(req.query);
  const where = { userId: req.userId }, limit = 30;
  const [items, total] = await prisma.$transaction([
    prisma.walletReconciliation.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit }),
    prisma.walletReconciliation.count({ where })
  ]);
  return { items: items.map(reconciliationResult), page, total, limit };
}));
router.post('/reconciliations', ...handle(async req => {
  const data = z.object({ walletId: id, actualBalance: walletAmount, expectedBalance: walletAmount, expectedCurrency: z.string().length(3), note }).strict().parse(req.body);
  return prisma.$transaction(async tx => {
    const wallet = await tx.wallet.findFirst({ where: { id: data.walletId, userId: req.userId } });
    if (!wallet) fail(404, 'Ví không tồn tại.');
    if (wallet.currency !== data.expectedCurrency || !decimal(wallet.balance).equals(data.expectedBalance)) {
      fail(409, 'Số dư hoặc loại tiền của ví đã thay đổi. Hãy tải lại rồi đối chiếu.');
    }
    return reconciliationResult(await tx.walletReconciliation.create({ data: {
      userId: req.userId, walletId: wallet.id, walletName: wallet.name, currency: wallet.currency,
      recordedBalance: wallet.balance, actualBalance: data.actualBalance, note: data.note
    } }));
  }, { isolationLevel: 'Serializable' });
}, 201));

router.get('/reports/monthly-summaries', ...handle(req => prisma.monthlySummary.findMany({
  where: { userId: req.userId, month: { lt: vietnamMonth() } }, orderBy: { month: 'desc' }, take: 60
})));
router.post('/reports/monthly-summaries/:month', ...handle(req => {
  const month = monthSchema.parse(req.params.month);
  if (month >= vietnamMonth()) fail(400, 'Chỉ tạo báo cáo cho tháng đã kết thúc theo giờ Việt Nam.');
  return createMonthlySummary(prisma, req.userId, month, { refresh: true });
}));

router.get('/dashboard/preferences', ...handle(async req => {
  const row = await prisma.dashboardPreference.findUnique({ where: { userId: req.userId } });
  return layoutSchema.safeParse(row?.layout).data || defaultLayout;
}));
router.put('/dashboard/preferences', ...handle(async req => {
  const layout = layoutSchema.parse(req.body);
  await prisma.dashboardPreference.upsert({
    where: { userId: req.userId }, create: { userId: req.userId, layout }, update: { layout }
  });
  return layout;
}));

const holding = z.object({
  name: z.string().trim().min(1).max(100),
  kind: z.enum(['stock', 'fund', 'gold', 'deposit', 'other']),
  costBasis: vndAmount, currentValue: vndAmount, note
}).strict();
const plan = z.object({
  name: z.string().trim().min(1).max(100),
  targetAmount: vndAmount.refine(n => n > 0, 'Mục tiêu phải lớn hơn 0.'),
  savedAmount: vndAmount, monthlyContribution: vndAmount,
  targetMonth: monthSchema, note
}).strict();
function validateTarget(targetMonth) {
  const remaining = monthIndex(targetMonth) - monthIndex(vietnamMonth());
  if (remaining < 1 || remaining > 360) fail(400, 'Chọn thời hạn từ tháng sau đến tối đa 30 năm.');
}

router.get('/investments', ...handle(async req => {
  const rows = await prisma.investmentHolding.findMany({ where: { userId: req.userId }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }] });
  const totals = rows.reduce((sum, row) => ({ costBasis: sum.costBasis.plus(row.costBasis), currentValue: sum.currentValue.plus(row.currentValue) }),
    { costBasis: decimal(0), currentValue: decimal(0) });
  return { items: rows.map(investmentMetrics), totals: investmentMetrics(totals) };
}));
router.post('/investments', ...handle(async req => {
  const data = holding.parse(req.body);
  return prisma.$transaction(async tx => {
    if (await tx.investmentHolding.count({ where: { userId: req.userId } }) >= 200) fail(409, 'Đã đạt giới hạn 200 khoản đầu tư.');
    return investmentMetrics(await tx.investmentHolding.create({ data: { ...data, userId: req.userId } }));
  }, { isolationLevel: 'Serializable' });
}, 201));
router.put('/investments/:id', ...handle(async req => {
  const data = holding.parse(req.body);
  return prisma.$transaction(async tx => {
    const updated = await tx.investmentHolding.updateMany({ where: owned(req), data: { ...data, valuedAt: new Date() } });
    if (!updated.count) fail(404, 'Khoản đầu tư không tồn tại.');
    return investmentMetrics(await tx.investmentHolding.findFirst({ where: owned(req) }));
  });
}));
router.delete('/investments/:id', ...handle(async req => {
  if (!(await prisma.investmentHolding.deleteMany({ where: owned(req) })).count) fail(404, 'Khoản đầu tư không tồn tại.');
}, 204));

router.get('/long-term-plans', ...handle(async req => (await prisma.longTermPlan.findMany({
  where: { userId: req.userId }, orderBy: [{ targetMonth: 'asc' }, { id: 'asc' }]
})).map(row => projectPlan(row))));
router.post('/long-term-plans', ...handle(async req => {
  const data = plan.parse(req.body);
  validateTarget(data.targetMonth);
  return prisma.$transaction(async tx => {
    if (await tx.longTermPlan.count({ where: { userId: req.userId } }) >= 100) fail(409, 'Đã đạt giới hạn 100 kế hoạch.');
    return projectPlan(await tx.longTermPlan.create({ data: { ...data, userId: req.userId } }));
  }, { isolationLevel: 'Serializable' });
}, 201));
router.put('/long-term-plans/:id', ...handle(async req => {
  const data = plan.parse(req.body);
  return prisma.$transaction(async tx => {
    const current = await tx.longTermPlan.findFirst({ where: owned(req) });
    if (!current) fail(404, 'Kế hoạch không tồn tại.');
    if (current.targetMonth !== data.targetMonth) validateTarget(data.targetMonth);
    return projectPlan(await tx.longTermPlan.update({ where: { id: current.id }, data }));
  }, { isolationLevel: 'Serializable' });
}));
router.delete('/long-term-plans/:id', ...handle(async req => {
  if (!(await prisma.longTermPlan.deleteMany({ where: owned(req) })).count) fail(404, 'Kế hoạch không tồn tại.');
}, 204));
export default router;
