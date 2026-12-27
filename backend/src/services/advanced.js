import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { categorySum } from './transaction-parts.js';
import { createNotification } from './notification.service.js';

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

const day = 86400000;
const offset = 7 * 3600000;
const localDay = (date) => Math.floor((date.getTime() + offset) / day);
export const challengeDeadline = (days, now = new Date()) => new Date((localDay(now) + days) * day - offset - 1);

export function challengeStats({ contributions, ...goal }, now = new Date()) {
  const days = [...new Set(contributions.map((c) => localDay(c.createdAt)))].sort((a, b) => a - b);
  let longest = 0,
    streak = 0;
  days.forEach((date, i) => {
    streak = date === days[i - 1] + 1 ? streak + 1 : 1;
    longest = Math.max(longest, streak);
  });
  const badges = [];
  if (days.length) badges.push('Bước đầu tiên');
  for (const count of [3, 7, 30]) if (longest >= count) badges.push(count + ' ngày liên tiếp');
  if (goal.savedAmount.times(2).gte(goal.targetAmount)) badges.push('Nửa chặng đường');
  if (goal.savedAmount.gte(goal.targetAmount)) badges.push('Về đích');
  return {
    ...goal,
    badges,
    longest,
    activeDays: days.length,
    daysLeft: Math.max(0, localDay(goal.deadline) - localDay(now) + 1)
  };
}

const normalize = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').trim();
export async function applyRule(userId, data) {
  if (data.categoryId || data.parts?.length) return;
  const text = normalize([data.merchant, data.note].filter(Boolean).join('\n'));
  if (!text) return;
  const rules = await prisma.categoryRule.findMany({
    where: { userId, active: true, category: { userId, type: data.type } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
  });
  const rule = rules
    .map((r) => ({ ...r, match: normalize(r.keyword) }))
    .sort((a, b) => b.match.length - a.match.length)
    .find((r) => r.match && text.includes(r.match));
  if (rule) data.categoryId = rule.categoryId;
}

export function checkMonthly({ period, startDate, endDate }) {
  const month = startDate.getUTCMonth(),
    year = startDate.getUTCFullYear();
  if (
    period !== 'monthly' ||
    +startDate !== Date.UTC(year, month, 1) ||
    +endDate !== Date.UTC(year, month + 1, 1) - 1
  )
    fail(400, 'Chỉ chuyển được ngân sách trọn tháng.');
}

export async function rolloverBudget(userId, id, now = new Date(), auto = false) {
  return prisma.$transaction(
    async (tx) => {
      const source = await tx.budget.findFirst({ where: { id, userId } });
      if (!source) fail(404, 'Không tìm thấy ngân sách.');
      checkMonthly(source);
      if (source.rolledAt || source.endDate >= now || (auto && !source.rolloverEnabled))
        fail(409, 'Ngân sách chưa hết tháng, đã chuyển hoặc đã tắt tự động.');
      const { categoryId, startDate, endDate, rolloverEnabled } = source;
      const scope = { userId, categoryId, period: 'monthly' };
      const next = new Date(+endDate + 1);
      const rows = await tx.budget.findMany({ where: { ...scope, startDate: { in: [startDate, next] } } });
      const targets = rows.filter((row) => +row.startDate === +next);
      if (rows.length - targets.length !== 1 || targets.length > 1)
        fail(409, 'Có nhiều ngân sách cùng danh mục trong một tháng. Hãy gộp trước khi chuyển.');
      const target = targets[0];
      if (target) {
        checkMonthly(target);
        if (target.rolledAt) fail(409, 'Tháng nhận đã chốt.');
      }
      const spent = await categorySum(tx, {
        where: { userId, categoryId, type: 'expense', date: { gte: startDate, lte: endDate } }
      });
      const carry = Prisma.Decimal.max(0, source.amount.minus(spent._sum.amount || 0));
      const base = target ? target.amount : source.amount.minus(source.carriedIn);
      if (base.plus(carry).gt('9999999999999.99')) fail(409, 'Tổng ngân sách vượt giới hạn.');
      const destination = target
        ? await tx.budget.update({
            where: { id: target.id },
            data: { amount: { increment: carry }, carriedIn: { increment: carry } }
          })
        : await tx.budget.create({
            data: {
              ...scope,
              startDate: next,
              endDate: new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 1) - 1),
              amount: base.plus(carry),
              carriedIn: carry,
              rolloverEnabled
            }
          });
      await tx.budget.update({
        where: { id },
        data: { carriedOut: carry, rolledAt: now, rolloverTarget: destination.id }
      });
      return { carry, destination };
    },
    { isolationLevel: 'Serializable' }
  );
}

export async function runAdvancedJobs(now = new Date()) {
  const due = await prisma.budget.findMany({
    where: { rolloverEnabled: true, rolledAt: null, endDate: { lt: now } },
    select: { id: true, userId: true },
    orderBy: { startDate: 'asc' }
  });
  for (const item of due) {
    try {
      await rolloverBudget(item.userId, item.id, now, true);
    } catch (error) {
      if (!error.status) console.error('Budget rollover failed', error.code);
    }
  }
  const plans = await prisma.recurringTransaction.findMany({
    where: { isSubscription: true, isActive: true, nextRunAt: { gt: now, lte: new Date(+now + 3 * day) } }
  });
  for (const plan of plans) {
    const dedupeKey = 'renewal:' + plan.id + ':' + plan.nextRunAt.toISOString();
    if (await prisma.notification.findFirst({ where: { userId: plan.userId, dedupeKey } })) continue;
    try {
      await createNotification(prisma, {
        userId: plan.userId,
        kind: 'recurring',
        title: 'Gói đăng ký sắp gia hạn',
        body:
          plan.merchant +
          ' • ' +
          Number(plan.amount).toLocaleString('vi-VN') +
          ' ₫ ngày ' +
          plan.nextRunAt.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
        dedupeKey
      });
    } catch (error) {
      if (error.code !== 'P2002') throw error;
    }
  }
}
