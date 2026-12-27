import { categoryTotals } from '../services/transaction-parts.js';
import { Router } from 'express';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';

const router = Router();

// A transparent baseline forecast: average of the previous three complete calendar months.
router.get('/forecast', async (req, res, next) => {
  try {
    const now = new Date();
    const currentStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const historyStart = new Date(now.getFullYear(), now.getMonth() - 3, 1);
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const elapsedDays = Math.max(1, Math.min(daysInMonth, now.getDate()));
    const remainingDays = Math.max(0, daysInMonth - elapsedDays);

    const [wallets, currentIncome, currentExpense, historicalIncome, historicalExpense, historyCount, categoryRows] = await Promise.all([
      prisma.wallet.findMany({ where: { userId: req.userId }, select: { balance: true, currency: true } }),
      prisma.transaction.aggregate({ where: { userId: req.userId, type: 'income', date: { gte: currentStart, lt: nextMonthStart } }, _sum: { amount: true } }),
      prisma.transaction.aggregate({ where: { userId: req.userId, type: 'expense', date: { gte: currentStart, lt: nextMonthStart } }, _sum: { amount: true } }),
      prisma.transaction.aggregate({ where: { userId: req.userId, type: 'income', date: { gte: historyStart, lt: currentStart } }, _sum: { amount: true } }),
      prisma.transaction.aggregate({ where: { userId: req.userId, type: 'expense', date: { gte: historyStart, lt: currentStart } }, _sum: { amount: true } }),
      prisma.transaction.count({ where: { userId: req.userId, date: { gte: historyStart, lt: currentStart } } }),
      categoryTotals(prisma, { by: ['categoryId'], where: { userId: req.userId, type: 'expense', date: { gte: historyStart, lt: currentStart } }, _sum: { amount: true } })
    ]);

    const currentBalance = wallets.reduce((sum, wallet) => sum + Number(wallet.balance), 0);
    const incomeSoFar = Number(currentIncome._sum.amount || 0);
    const expenseSoFar = Number(currentExpense._sum.amount || 0);
    const averageMonthlyIncome = Number(historicalIncome._sum.amount || 0) / 3;
    const averageMonthlyExpense = Number(historicalExpense._sum.amount || 0) / 3;
    const hasHistory = historyCount > 0;
    const expectedIncomeRemaining = hasHistory ? averageMonthlyIncome / daysInMonth * remainingDays : 0;
    const expectedExpenseRemaining = hasHistory ? averageMonthlyExpense / daysInMonth * remainingDays : 0;
    const projectedIncome = incomeSoFar + expectedIncomeRemaining;
    const projectedExpense = expenseSoFar + expectedExpenseRemaining;
    const projectedBalance = currentBalance + expectedIncomeRemaining - expectedExpenseRemaining;

    const categoryIds = categoryRows.map((row) => row.categoryId).filter(Boolean);
    const categories = categoryIds.length
      ? await prisma.category.findMany({ where: { id: { in: categoryIds }, userId: req.userId }, select: { id: true, name: true, color: true } })
      : [];
    const categoryMap = new Map(categories.map((category) => [category.id, category]));
    const topCategories = categoryRows
      .map((row) => ({
        categoryId: row.categoryId,
        name: categoryMap.get(row.categoryId)?.name || 'Khác',
        color: categoryMap.get(row.categoryId)?.color || '#94a3b8',
        averageMonthly: Number(row._sum.amount || 0) / 3
      }))
      .filter((row) => row.averageMonthly > 0)
      .sort((a, b) => b.averageMonthly - a.averageMonthly)
      .slice(0, 5);

    const confidence = historyCount >= 30 ? 'high' : historyCount >= 8 ? 'medium' : hasHistory ? 'low' : 'insufficient';
    const warnings = [];
    if (!hasHistory) warnings.push('Chưa có giao dịch trong 3 tháng trước; dự báo chỉ hiển thị số liệu thực tế đến hiện tại.');
    else if (projectedBalance < 0) warnings.push('Dự báo số dư cuối tháng có thể âm. Hãy rà soát các khoản chi sắp tới.');
    else if (expectedExpenseRemaining > currentBalance) warnings.push('Chi tiêu dự kiến trong thời gian còn lại cao hơn số dư hiện tại.');

    res.json(serialize({
      period: { start: currentStart, end: new Date(nextMonthStart.getTime() - 1) },
      currency: wallets.every((wallet) => wallet.currency === 'VND') ? 'VND' : 'mixed',
      currentBalance,
      actual: { income: incomeSoFar, expense: expenseSoFar },
      expectedRemaining: { income: expectedIncomeRemaining, expense: expectedExpenseRemaining },
      projected: { income: projectedIncome, expense: projectedExpense, endingBalance: projectedBalance },
      historicalAverage: { monthlyIncome: averageMonthlyIncome, monthlyExpense: averageMonthlyExpense },
      confidence,
      historyMonths: 3,
      historyTransactions: historyCount,
      remainingDays,
      topCategories,
      warnings
    }));
  } catch (error) { next(error); }
});

import { nextOccurrence } from '../services/recurring.service.js';

router.get('/cashflow', async (req, res, next) => {
  try {
    const days = Math.min(90, Math.max(1, Math.trunc(Number(req.query.days) || 30)));
    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + days);
    const [wallets, recurringItems, debts] = await Promise.all([
      prisma.wallet.findMany({
        where: { userId: req.userId },
        select: { id: true, name: true, currency: true, balance: true }
      }),
      prisma.recurringTransaction.findMany({
        where: { userId: req.userId, isActive: true, nextRunAt: { lt: end }, OR: [{ endAt: null }, { endAt: { gte: start } }] },
        include: { wallet: { select: { id: true, name: true, currency: true } }, category: { select: { name: true } } }
      }),
      prisma.debt.findMany({
        where: { userId: req.userId, status: { in: ['open', 'overdue'] }, dueAt: { not: null, lt: end }, paidAmount: { lt: prisma.debt.fields.principal } }
      })
    ]);

    const events = [];
    for (const item of recurringItems) {
      let occurrence = new Date(item.nextRunAt);
      let guard = 0;
      while (occurrence < end && guard < 400) {
        if (occurrence >= start && (!item.endAt || occurrence <= item.endAt)) {
          events.push({
            id: `recurring:${item.id}:${occurrence.toISOString()}`,
            date: occurrence,
            type: item.type,
            amount: Number(item.amount),
            direction: item.type === 'income' ? 'in' : 'out',
            title: item.note || item.merchant || 'Giao dịch định kỳ',
            source: 'recurring',
            walletName: item.wallet?.name || '',
            categoryName: item.category?.name || ''
          });
        }
        occurrence = nextOccurrence(occurrence, item.frequency);
        guard += 1;
      }
    }

    for (const debt of debts) {
      const outstanding = Math.max(0, Number(debt.principal) - Number(debt.paidAmount));
      if (!outstanding) continue;
      events.push({
        id: `debt:${debt.id}`,
        date: debt.dueAt < start ? start : debt.dueAt,
        overdue: debt.dueAt < start,
        type: debt.type === 'receivable' ? 'income' : 'expense',
        amount: outstanding,
        direction: debt.type === 'receivable' ? 'in' : 'out',
        title: debt.dueAt < start ? `Quá hạn: ${debt.counterparty}` : debt.type === 'receivable' ? `Dự kiến thu từ ${debt.counterparty}` : `Đến hạn trả ${debt.counterparty}`,
        source: 'debt',
        walletName: '',
        categoryName: 'Công nợ'
      });
    }

    events.sort((a, b) => new Date(a.date) - new Date(b.date));
    let runningBalance = wallets.reduce((sum, wallet) => sum + Number(wallet.balance), 0);
    const openingBalance = runningBalance;
    const daily = Array.from({ length: days }, (_, index) => {
      const date = new Date(start);
      date.setDate(date.getDate() + index);
      return { date: date.toISOString().slice(0, 10), income: 0, expense: 0, net: 0, closingBalance: 0 };
    });
    const dailyMap = new Map(daily.map((day) => [day.date, day]));
    for (const event of events) {
      const key = new Date(event.date).toISOString().slice(0, 10);
      const day = dailyMap.get(key);
      if (!day) continue;
      if (event.direction === 'in') {
        day.income += event.amount;
        day.net += event.amount;
        runningBalance += event.amount;
      } else {
        day.expense += event.amount;
        day.net -= event.amount;
        runningBalance -= event.amount;
      }
      event.projectedBalanceAfter = runningBalance;
    }
    let balance = openingBalance;
    for (const day of daily) {
      balance += day.net;
      day.closingBalance = balance;
    }
    const projectedIncome = events.filter((event) => event.direction === 'in').reduce((sum, event) => sum + event.amount, 0);
    const projectedExpense = events.filter((event) => event.direction === 'out').reduce((sum, event) => sum + event.amount, 0);
    const minDay = daily.reduce((lowest, day) => day.closingBalance < lowest.closingBalance ? day : lowest, daily[0]);
    res.json(serialize({
      days,
      currency: wallets.every((wallet) => wallet.currency === 'VND') ? 'VND' : 'mixed',
      openingBalance,
      projectedIncome,
      projectedExpense,
      projectedNet: projectedIncome - projectedExpense,
      projectedEndingBalance: openingBalance + projectedIncome - projectedExpense,
      lowestProjectedBalance: minDay?.closingBalance ?? openingBalance,
      lowestBalanceDate: minDay?.date ?? start.toISOString().slice(0, 10),
      events,
      daily
    }));
  } catch (error) { next(error); }
});

export default router;
