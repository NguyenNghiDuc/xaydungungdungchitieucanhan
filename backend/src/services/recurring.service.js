import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { createNotification, notifyBudgetThresholds, notifyLowWalletBalance, notifySpendingAnomaly } from './notification.service.js';

export function nextOccurrence(date, frequency, anchorDate = date) {
  const next = new Date(date);
  const anchor = new Date(anchorDate);
  if (frequency === 'daily') next.setUTCDate(next.getUTCDate() + 1);
  if (frequency === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  if (frequency === 'monthly') {
    const anchorDay = anchor.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const finalDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(anchorDay, finalDay));
  }
  if (frequency === 'yearly') {
    const anchorMonth = anchor.getUTCMonth();
    const anchorDay = anchor.getUTCDate();
    next.setUTCDate(1);
    next.setUTCFullYear(next.getUTCFullYear() + 1);
    next.setUTCMonth(anchorMonth);
    const finalDay = new Date(Date.UTC(next.getUTCFullYear(), anchorMonth + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(anchorDay, finalDay));
  }
  return next;
}

export async function runDueRecurringTransactions(now = new Date()) {
  const dueItems = await prisma.recurringTransaction.findMany({
    where: { isActive: true, nextRunAt: { lte: now } },
    orderBy: { nextRunAt: 'asc' },
    take: 50
  });
  let processed = 0;
  for (const due of dueItems) {
    try {
      const created = await prisma.$transaction(async (tx) => {
        const current = await tx.recurringTransaction.findUnique({ where: { id: due.id } });
        if (!current || !current.isActive || current.nextRunAt > now) return false;
        const scheduledFor = current.nextRunAt;
        if (current.endAt && scheduledFor > current.endAt) {
          await tx.recurringTransaction.update({ where: { id: current.id }, data: { isActive: false } });
          return false;
        }
        const alreadyRun = await tx.recurringRun.findUnique({
          where: { recurringId_scheduledFor: { recurringId: current.id, scheduledFor } }
        });
        if (alreadyRun) return false;

        if (current.type === 'expense') {
          const debited = await tx.wallet.updateMany({
            where: { id: current.walletId, userId: current.userId, balance: { gte: current.amount } },
            data: { balance: { decrement: current.amount } }
          });
          if (!debited.count) {
            // Skip missed expense occurrences when the wallet cannot cover them.
            // Advance beyond "now" so the scheduler does not retry every missed
            // day on successive minutes or create a negative wallet balance.
            let nextRunAt = nextOccurrence(scheduledFor, current.frequency, current.startAt);
            while (nextRunAt <= now) nextRunAt = nextOccurrence(nextRunAt, current.frequency, current.startAt);
            await tx.recurringTransaction.update({
              where: { id: current.id },
              data: { nextRunAt, ...(current.endAt && nextRunAt > current.endAt ? { isActive: false } : {}) }
            });
            await createNotification(tx, {
              userId: current.userId,
              kind: 'recurring',
              title: 'Giao dịch định kỳ bị bỏ qua do thiếu số dư',
              body: `${current.note || current.merchant || 'Giao dịch'} chưa được ghi nhận vì ví không đủ số dư. Lịch tiếp theo: ${nextRunAt.toLocaleString('vi-VN')}.`,
              dedupeKey: `recurring-insufficient:${current.id}:${scheduledFor.toISOString()}`
            });
            return true;
          }
        } else {
          await tx.wallet.update({
            where: { id: current.walletId },
            data: { balance: { increment: current.amount } }
          });
        }
        const transaction = await tx.transaction.create({
          data: {
            userId: current.userId,
            walletId: current.walletId,
            categoryId: current.categoryId,
            type: current.type,
            amount: current.amount,
            note: current.note,
            merchant: current.merchant,
            date: scheduledFor,
            recurringId: current.id
          }
        });
        await notifyLowWalletBalance(tx, { userId: current.userId, walletId: current.walletId, now });
        const run = await tx.recurringRun.create({
          data: { recurringId: current.id, scheduledFor, transactionId: transaction.id }
        });
        const nextRunAt = nextOccurrence(scheduledFor, current.frequency);
        await tx.recurringTransaction.update({
          where: { id: current.id },
          data: {
            nextRunAt,
            ...(current.endAt && nextRunAt > current.endAt ? { isActive: false } : {})
          }
        });
        await createNotification(tx, {
          userId: current.userId,
          kind: 'recurring',
          title: 'Giao dịch định kỳ đã được ghi nhận',
          body: `${current.note || current.merchant || 'Giao dịch'} đã được ghi vào ví.`,
          dedupeKey: `recurring:${run.id}`
        });
        if (current.type === 'expense' && current.categoryId) {
          await notifyBudgetThresholds(tx, {
            userId: current.userId,
            categoryId: current.categoryId,
            transactionDate: scheduledFor
          });
          await notifySpendingAnomaly(tx, {
            userId: current.userId,
            categoryId: current.categoryId,
            transactionDate: scheduledFor
          });
        }
        return true;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (created) processed += 1;
    } catch (error) {
      if (error.code !== 'P2002' && error.code !== 'P2034') throw error;
    }
  }
  return processed;
}

export async function runDebtReminders(now = new Date()) {
  const reminderLimit = new Date(now.getTime() + 3 * 86400000);
  const debts = await prisma.debt.findMany({
    where: {
      status: { in: ['open', 'overdue'] },
      dueAt: { not: null, lte: reminderLimit },
      paidAmount: { lt: prisma.debt.fields.principal }
    }
  });
  let created = 0;
  for (const debt of debts) {
    const overdue = debt.dueAt < now;
    const day = debt.dueAt.toISOString().slice(0, 10);
    await prisma.$transaction(async (tx) => {
      if (overdue && debt.status !== 'overdue') {
        await tx.debt.updateMany({ where: { id: debt.id, status: 'open' }, data: { status: 'overdue' } });
      }
      const result = await tx.notification.createMany({
        data: [{
          userId: debt.userId,
          kind: 'debt',
          title: overdue ? 'Khoản nợ đã quá hạn' : 'Sắp đến hạn thanh toán',
          body: `${debt.counterparty}: còn ${Number(debt.principal) - Number(debt.paidAmount)} đến hạn ${day}.`,
          dedupeKey: `debt-due:${debt.id}:${day}`
        }],
        skipDuplicates: true
      });
      created += result.count;
    });
  }
  return created;
}

function utcWeekKey(date) {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

export async function runGoalReminders(now = new Date()) {
  const goals = await prisma.savingGoal.findMany({
    where: { status: 'active', deadline: { not: null } },
    select: {
      id: true, userId: true, name: true, targetAmount: true, savedAmount: true, deadline: true
    }
  });
  const recentStart = new Date(now.getTime() - 30 * 86400000);
  let created = 0;

  for (const goal of goals) {
    const remaining = Math.max(0, Number(goal.targetAmount) - Number(goal.savedAmount));
    if (remaining <= 0) continue;
    const daysRemaining = Math.ceil((new Date(goal.deadline).getTime() - now.getTime()) / 86400000);
    const dayKey = now.toISOString().slice(0, 10);
    let reminder = null;

    if (daysRemaining <= 0) {
      reminder = {
        title: 'Mục tiêu tiết kiệm đã quá hạn',
        body: `Mục tiêu "${goal.name}" còn thiếu ${Math.round(remaining).toLocaleString('vi-VN')} VND. Hãy cập nhật kế hoạch tiết kiệm.`,
        dedupeKey: `goal-overdue:${goal.id}:${dayKey}`
      };
    } else if ([1, 3, 7].includes(daysRemaining)) {
      reminder = {
        title: daysRemaining === 1 ? 'Mục tiêu sắp đến hạn ngày mai' : `Mục tiêu còn ${daysRemaining} ngày`,
        body: `"${goal.name}" còn thiếu ${Math.round(remaining).toLocaleString('vi-VN')} VND để đạt mục tiêu.`,
        dedupeKey: `goal-deadline:${goal.id}:${daysRemaining}`
      };
    } else {
      const recent = await prisma.goalContribution.aggregate({
        where: { goalId: goal.id, createdAt: { gte: recentStart } },
        _sum: { amount: true }
      });
      const recentDailyAverage = Number(recent._sum.amount || 0) / 30;
      const projected = Number(goal.savedAmount) + recentDailyAverage * daysRemaining;
      if (projected < Number(goal.targetAmount)) {
        reminder = {
          title: 'Tiến độ tiết kiệm có nguy cơ chậm',
          body: `Với tốc độ 30 ngày gần nhất, mục tiêu "${goal.name}" có thể chưa đạt ${Math.round(Number(goal.targetAmount)).toLocaleString('vi-VN')} VND trước hạn. Bạn cần khoảng ${Math.round(remaining / Math.max(1, daysRemaining)).toLocaleString('vi-VN')} VND mỗi ngày.`,
          dedupeKey: `goal-risk:${goal.id}:${utcWeekKey(now)}`
        };
      }
    }

    if (!reminder) continue;
    try {
      await prisma.$transaction(async (tx) => {
        const notification = await createNotification(tx, {
          userId: goal.userId,
          kind: 'goal',
          ...reminder
        });
        if (notification) created += 1;
      });
    } catch (error) {
      if (error.code !== 'P2002' && error.code !== 'P2034') throw error;
    }
  }
  return created;
}
