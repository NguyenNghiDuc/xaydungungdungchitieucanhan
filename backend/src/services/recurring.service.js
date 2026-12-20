import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { createNotification, notifyBudgetThresholds, notifyLowWalletBalance, notifySpendingAnomaly } from './notification.service.js';

export function nextOccurrence(date, frequency) {
  const next = new Date(date);
  if (frequency === 'daily') next.setUTCDate(next.getUTCDate() + 1);
  if (frequency === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  if (frequency === 'monthly') {
    const day = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const finalDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(day, finalDay));
  }
  if (frequency === 'yearly') {
    const month = next.getUTCMonth();
    const day = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCFullYear(next.getUTCFullYear() + 1);
    next.setUTCMonth(month);
    const finalDay = new Date(Date.UTC(next.getUTCFullYear(), month + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(day, finalDay));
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
        const alreadyRun = await tx.recurringRun.findUnique({
          where: { recurringId_scheduledFor: { recurringId: current.id, scheduledFor } }
        });
        if (alreadyRun) return false;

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
        await tx.wallet.update({
          where: { id: current.walletId },
          data: { balance: { increment: current.type === 'income' ? current.amount : current.amount.negated() } }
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
