import { allocatedRows } from './transaction-parts.js';
import { prisma } from '../config/prisma.js';
import { createNotification } from './notification.service.js';

function utcDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
function utcWeekStart(date) {
  const start = utcDay(date);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  return start;
}
function money(value) {
  return Math.round(value).toLocaleString('vi-VN');
}

export async function runSmartFinanceReminders(now = new Date()) {
  const today = utcDay(now);
  const weekStart = utcWeekStart(now);
  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
  const historyStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1));
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const isReminderHour = now.getUTCHours() === 13;
  const isSunday = now.getUTCDay() === 0;
  const users = await prisma.user.findMany({
    where: { wallets: { some: { currency: 'VND' } } },
    select: { id: true, settings: { select: { notificationPreferences: true } } }
  });
  let created = 0;

  for (const user of users) {
    const preferences = user.settings?.notificationPreferences || {};
    const [transactions, budgets, goals] = await Promise.all([
      prisma.transaction.findMany({
        where: { userId: user.id, date: { gte: historyStart, lt: weekEnd } },
        include: { parts: { select: { categoryId: true, amount: true } }, wallet: { select: { currency: true } } },
        orderBy: { date: 'asc' }, take: 5000
      }),
      prisma.budget.findMany({
        where: { userId: user.id, startDate: { lte: now },
          OR: [{ endDate: null }, { endDate: { gte: now } }] }
      }),
      prisma.savingGoal.findMany({
        where: { userId: user.id, status: 'active' },
        select: { targetAmount: true, savedAmount: true, deadline: true }
      })
    ]);
    const vnd = allocatedRows(transactions).filter((item) => (item.wallet?.currency || 'VND') === 'VND');
    const history = vnd.filter((item) => item.type === 'expense' && item.date < monthStart);
    const dailyBaseline = history.reduce((sum, item) => sum + Number(item.amount), 0) / 3 / 30;
    const goalReserve = goals.reduce((sum, goal) => {
      if (!goal.deadline || new Date(goal.deadline) <= now) return sum;
      const remaining = Math.max(0, Number(goal.targetAmount) - Number(goal.savedAmount));
      const days = Math.max(1, Math.ceil((new Date(goal.deadline) - now) / 86400000));
      return sum + remaining / days;
    }, 0);
    const activeBudgetDaily = budgets.length ? budgets.reduce((sum, budget) => {
      const spent = vnd.filter((item) => item.type === 'expense'
        && item.categoryId === budget.categoryId && item.date >= budget.startDate
        && item.date < today && (!budget.endDate || item.date <= budget.endDate))
        .reduce((total, item) => total + Number(item.amount), 0);
      const remaining = Math.max(0, Number(budget.amount) - spent);
      const daysLeft = budget.endDate
        ? Math.max(1, Math.ceil((new Date(budget.endDate) - today) / 86400000)) : 30;
      return sum + remaining / daysLeft;
    }, 0) : null;
    const dailyLimit = dailyBaseline > 0
      ? Math.max(0, Math.min(dailyBaseline, activeBudgetDaily ?? dailyBaseline) - goalReserve) : null;

    const tomorrow = new Date(today);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const todayExpenses = vnd.filter((item) => item.type === 'expense'
      && item.date >= today && item.date < tomorrow);
    const weekExpenses = vnd.filter((item) => item.type === 'expense'
      && item.date >= weekStart && item.date <= now && item.date < weekEnd);
    const weekTotal = weekExpenses.reduce((sum, item) => sum + Number(item.amount), 0);
    const elapsedDays = Math.min(7, Math.max(1, Math.floor((today - weekStart) / 86400000) + 1));
    const elapsedLimit = dailyLimit === null ? null : dailyLimit * elapsedDays;
    const weekLimit = dailyLimit === null ? null : dailyLimit * 7;

    if (dailyLimit !== null && weekTotal > 0 && elapsedLimit > 0 && preferences.weekly !== false) {
      const percentage = weekTotal / elapsedLimit;
      for (const threshold of [0.8, 1]) {
        if (percentage < threshold) continue;
        const label = Math.round(threshold * 100);
        try {
          await prisma.$transaction(async (tx) => {
            const notification = await createNotification(tx, {
              userId: user.id, kind: 'weekly',
              title: threshold === 1 ? 'Bạn đã chạm hạn mức chi tiêu tuần' : 'Chi tiêu tuần đang gần chạm hạn mức',
              body: 'Đã chi ' + money(weekTotal) + ' VND, tương đương ' + Math.round(percentage * 100)
                + '% hạn mức lũy kế ' + money(elapsedLimit) + ' VND (' + elapsedDays + '/7 ngày).',
              dedupeKey: 'weekly-limit:' + user.id + ':' + weekStart.toISOString().slice(0, 10) + ':' + label
            });
            if (notification) created += 1;
          });
        } catch (error) {
          if (error.code !== 'P2002' && error.code !== 'P2034') throw error;
        }
      }
    }

    // 20:00 Vietnam time. Daily reminders are opt-in and only sent with no expense entry.
    if (isReminderHour && preferences.daily === true && todayExpenses.length === 0) {
      try {
        await prisma.$transaction(async (tx) => {
          const notification = await createNotification(tx, {
            userId: user.id, kind: 'daily',
            title: 'Bạn chưa ghi nhận chi tiêu hôm nay',
            body: 'Nếu hôm nay có phát sinh khoản chi, hãy ghi lại để kế hoạch tài chính và báo cáo luôn chính xác.',
            dedupeKey: 'daily-no-expense:' + user.id + ':' + today.toISOString().slice(0, 10)
          });
          if (notification) created += 1;
        });
      } catch (error) {
        if (error.code !== 'P2002' && error.code !== 'P2034') throw error;
      }
    }

    if (isReminderHour && isSunday && preferences.weekly !== false) {
      const daysOverLimit = dailyLimit === null ? null : Array.from({ length: 7 }, (_, index) => {
        const start = new Date(weekStart);
        start.setUTCDate(start.getUTCDate() + index);
        const end = new Date(start);
        end.setUTCDate(end.getUTCDate() + 1);
        const total = weekExpenses.filter((item) => item.date >= start && item.date < end)
          .reduce((sum, item) => sum + Number(item.amount), 0);
        return total > dailyLimit;
      }).filter(Boolean).length;
      const summary = weekLimit === null
        ? 'Tuần này bạn đã ghi nhận ' + money(weekTotal) + ' VND chi tiêu. Chưa đủ dữ liệu lịch sử để đặt hạn mức tuần đáng tin cậy.'
        : 'Tuần này bạn đã chi ' + money(weekTotal) + ' / ' + money(weekLimit) + ' VND ('
          + Math.round(weekTotal / Math.max(1, weekLimit) * 100) + '% hạn mức). '
          + daysOverLimit + ' ngày vượt hạn mức ngày.';
      try {
        await prisma.$transaction(async (tx) => {
          const notification = await createNotification(tx, {
            userId: user.id, kind: 'weekly', title: 'Tổng kết tài chính tuần',
            body: summary,
            dedupeKey: 'weekly-summary:' + user.id + ':' + weekStart.toISOString().slice(0, 10)
          });
          if (notification) created += 1;
        });
      } catch (error) {
        if (error.code !== 'P2002' && error.code !== 'P2034') throw error;
      }
    }
  }
  return created;
}
