import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { categoryTotals } from './transaction-parts.js';
import { prisma } from '../config/prisma.js';

const offset = 7 * 3600000;
export function vietnamMonth(date = new Date()) {
  return new Date(+date + offset).toISOString().slice(0, 7);
}
export const monthSchema = z.string().regex(/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/, 'Chọn tháng hợp lệ (2000–2100).');
export function monthIndex(month) {
  const [year, number] = month.split('-').map(Number);
  return year * 12 + number - 1;
}
export function monthKey(index) {
  return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`;
}
export function monthWindow(month) {
  const key = monthSchema.parse(month);
  const [year, number] = key.split('-').map(Number);
  return {
    start: new Date(Date.UTC(year, number - 1, 1) - offset),
    end: new Date(Date.UTC(year, number, 1) - offset)
  };
}
export const previousMonth = (now = new Date()) => monthKey(monthIndex(vietnamMonth(now)) - 1);
export function projectPlan(plan, now = new Date()) {
  const remainingMonths = Math.max(0, monthIndex(plan.targetMonth) - monthIndex(vietnamMonth(now)));
  const target = Number(plan.targetAmount), saved = Number(plan.savedAmount), monthly = Number(plan.monthlyContribution);
  const remaining = Math.max(0, target - saved);
  const projected = saved + monthly * remainingMonths;
  return {
    ...plan, remainingMonths, progress: Math.min(100, saved / target * 100),
    remaining, projected, gap: Math.max(0, target - projected),
    requiredMonthly: remaining === 0 ? 0 : remainingMonths ? Math.ceil(remaining / remainingMonths) : null,
    status: remaining === 0 ? 'completed' : !remainingMonths ? 'overdue' : projected >= target ? 'on_track' : 'shortfall'
  };
}
export const decimal = value => new Prisma.Decimal(value);
export const maxMoney = 9_999_999_999_999.99;
export const walletAmount = z.number().finite().min(-maxMoney).max(maxMoney).refine(value => decimal(value).decimalPlaces() <= 2, 'Số tiền chỉ được có tối đa hai chữ số thập phân.');
export const vndAmount = z.number().int().min(0).max(Math.floor(maxMoney));
const cleanLabel = value => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN');
export const labelSchema = z.string().max(160).transform(cleanLabel).pipe(
  z.string().min(1).max(40).refine(value => !/[,\p{Cc}]/u.test(value), 'Nhãn không được chứa dấu phẩy hoặc ký tự điều khiển.')
);
export const labelsSchema = z.array(labelSchema).max(10).transform(values => [...new Set(values)]);
export const widgetKeys = ['health', 'forecast', 'cashflow', 'category', 'flow', 'recent'];
export const defaultLayout = { widgets: widgetKeys, categoryChart: 'donut', flowChart: 'bar' };
export const layoutSchema = z.object({
  widgets: z.array(z.enum(widgetKeys)).max(widgetKeys.length).refine(values => new Set(values).size === values.length, 'Không được chọn trùng tiện ích.'),
  categoryChart: z.enum(['donut', 'bar']),
  flowChart: z.enum(['bar', 'horizontal'])
}).strict();
export function investmentMetrics(row) {
  const cost = decimal(row.costBasis), value = decimal(row.currentValue);
  const gain = value.minus(cost);
  return { ...row, gain, returnPercent: cost.isZero() ? null : Number(gain.dividedBy(cost).times(100).toDecimalPlaces(2)) };
}

// Use the ledger’s current categories (including split transactions), and keep
// currencies separate. Do not present today's wallet balances as historic ones.
export async function computeMonthlySummary(db, userId, month) {
  const { start, end } = monthWindow(month);
  const where = { userId, date: { gte: start, lt: end } };
  const [wallets, groups, categories, totals] = await Promise.all([
    db.wallet.findMany({ where: { userId }, select: { id: true, currency: true } }),
    db.transaction.groupBy({ by: ['walletId', 'type'], where, _sum: { amount: true }, _count: { _all: true } }),
    db.category.findMany({ where: { userId }, select: { id: true, name: true } }),
    categoryTotals(db, { where: { ...where, type: 'expense', wallet: { currency: 'VND' } } })
  ]);
  const currencies = new Map(wallets.map(w => [w.id, w.currency]));
  const empty = currency => ({ currency, income: decimal(0), expense: decimal(0), count: 0 });
  const byCurrency = new Map([['VND', empty('VND')]]);
  for (const group of groups) {
    const currency = currencies.get(group.walletId);
    if (!currency) continue;
    const row = byCurrency.get(currency) || empty(currency);
    row[group.type] = row[group.type].plus(group._sum.amount || 0);
    row.count += group._count._all;
    byCurrency.set(currency, row);
  }
  const names = new Map(categories.map(c => [c.id, c.name]));
  return {
    from: start.toISOString(), toExclusive: end.toISOString(), timezone: 'Asia/Ho_Chi_Minh',
    currencies: [...byCurrency.values()].map(row => ({
      currency: row.currency, income: row.income.toString(), expense: row.expense.toString(),
      remaining: row.income.minus(row.expense).toString(), count: row.count
    })),
    topExpenses: totals.sort((a, b) => decimal(b._sum.amount).comparedTo(a._sum.amount)).slice(0, 5)
      .map(row => ({ categoryId: row.categoryId, name: names.get(row.categoryId) || 'Chưa phân loại', amount: decimal(row._sum.amount).toString() }))
  };
}

export async function createMonthlySummary(db, userId, month, { refresh = false, notify = false } = {}) {
  return db.$transaction(async tx => {
    const where = { userId_month: { userId, month } };
    const existing = await tx.monthlySummary.findUnique({ where });
    if (existing && !refresh) return existing;
    const summary = await computeMonthlySummary(tx, userId, month);
    const row = await tx.monthlySummary.upsert({
      where, create: { userId, month, summary }, update: { summary, generatedAt: new Date() }
    });
    if (!existing && notify) {
      const settings = await tx.userSettings.findUnique({ where: { userId }, select: { notificationPreferences: true } });
      if (settings?.notificationPreferences?.monthlyReport !== false) {
        await tx.notification.createMany({ data: [{
          userId, kind: 'monthlyReport', dedupeKey: 'monthly-report:' + userId + ':' + month,
          title: 'Báo cáo tháng ' + month.slice(5) + '/' + month.slice(0, 4) + ' đã sẵn sàng',
          body: 'Mở mục Báo cáo → Báo cáo cuối tháng để xem tổng hợp theo từng loại tiền tệ.'
        }], skipDuplicates: true });
      }
    }
    return row;
  }, { isolationLevel: 'Serializable' });
}

let running = false;
export async function runMonthlySummaries(now = new Date(), db = prisma) {
  if (running) return 0;
  running = true;
  try {
    const month = previousMonth(now);
    const { end } = monthWindow(month);
    // Bounded batches with retry after conflicts; existing reports are never
    // sent twice. After downtime, the last finished month is created on startup.
    const users = await db.user.findMany({
      where: { status: 'active', emailVerifiedAt: { not: null }, createdAt: { lt: end }, monthlySummaries: { none: { month } } },
      select: { id: true }, orderBy: { id: 'asc' }, take: 100
    });
    let count = 0;
    for (const user of users) {
      try { await createMonthlySummary(db, user.id, month, { notify: true }); count++; }
      catch (err) { console.warn('Monthly summary not created:', err.code || err.name); }
    }
    return count;
  } finally { running = false; }
}
