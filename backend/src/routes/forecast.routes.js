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
      prisma.transaction.groupBy({ by: ['categoryId'], where: { userId: req.userId, type: 'expense', date: { gte: historyStart, lt: currentStart } }, _sum: { amount: true } })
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

export default router;
