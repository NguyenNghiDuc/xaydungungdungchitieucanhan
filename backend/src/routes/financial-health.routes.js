import { creditBalances } from '../services/credit.js';
import { Router } from 'express';
import { prisma } from '../config/prisma.js';

const router = Router();
const clamp = (value, min = 0, max = 100) => Math.max(min, Math.min(max, value));
const round = (value) => Math.round(value * 10) / 10;

// Explainable score based only on recorded VND data. Missing data is reported separately.
router.get('/financial-health', async (req, res, next) => {
  try {
    const now = new Date();
    const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const historyStart = new Date(now.getFullYear(), now.getMonth() - 3, 1);
    const [credit, wallets, income, expense, debts, goals, budgetRows] = await Promise.all([
      creditBalances(prisma, req.userId),
      prisma.wallet.findMany({ where: { userId: req.userId, currency: 'VND' }, select: { balance: true } }),
      prisma.transaction.aggregate({ where: { userId: req.userId, type: 'income', date: { gte: historyStart, lt: currentMonth }, wallet: { currency: 'VND' } }, _sum: { amount: true }, _count: { _all: true } }),
      prisma.transaction.aggregate({ where: { userId: req.userId, type: 'expense', date: { gte: historyStart, lt: currentMonth }, wallet: { currency: 'VND' } }, _sum: { amount: true }, _count: { _all: true } }),
      prisma.debt.findMany({ where: { userId: req.userId, status: { in: ['open', 'overdue'] } }, select: { type: true, principal: true, paidAmount: true } }),
      prisma.savingGoal.findMany({ where: { userId: req.userId, status: 'active' }, select: { targetAmount: true, savedAmount: true } }),
      prisma.budget.findMany({ where: { userId: req.userId, period: 'monthly', startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] }, select: { amount: true } })
    ]);

    const balance = wallets.reduce((sum, row) => sum + Number(row.balance), 0);
    const totalIncome = Number(income._sum.amount || 0);
    const totalExpense = Number(expense._sum.amount || 0);
    const months = 3;
    const averageIncome = totalIncome / months;
    const averageExpense = totalExpense / months;
    const savingsRate = totalIncome > 0 ? (totalIncome - totalExpense) / totalIncome : null;
    const payable = credit.total + debts.filter((d) => d.type === 'payable').reduce((sum, d) => sum + Math.max(0, Number(d.principal) - Number(d.paidAmount)), 0);
    const receivable = debts.filter((d) => d.type === 'receivable').reduce((sum, d) => sum + Math.max(0, Number(d.principal) - Number(d.paidAmount)), 0);
    const goalTarget = goals.reduce((sum, g) => sum + Number(g.targetAmount), 0);
    const goalSaved = goals.reduce((sum, g) => sum + Number(g.savedAmount), 0);
    const budgetTotal = budgetRows.reduce((sum, b) => sum + Number(b.amount), 0);
    const expenseRatio = averageIncome > 0 ? averageExpense / averageIncome : null;
    const runwayMonths = averageExpense > 0 ? balance / averageExpense : null;

    const components = [
      { key: 'savingsRate', label: 'Khả năng tiết kiệm', weight: 30, score: savingsRate === null ? null : clamp(savingsRate * 100, 0, 100), value: savingsRate === null ? null : round(savingsRate * 100), unit: '%', detail: savingsRate === null ? 'Chưa đủ dữ liệu thu nhập trong 3 tháng hoàn chỉnh.' : 'Tỷ lệ thu nhập còn lại sau chi tiêu.' },
      { key: 'spending', label: 'Kiểm soát chi tiêu', weight: 25, score: expenseRatio === null ? null : clamp((1.25 - expenseRatio) / 1.25 * 100), value: expenseRatio === null ? null : round(expenseRatio * 100), unit: '%', detail: expenseRatio === null ? 'Cần ghi nhận thu nhập để đánh giá tỷ lệ chi tiêu.' : 'Chi tiêu trung bình so với thu nhập trung bình.' },
      { key: 'emergencyFund', label: 'Quỹ dự phòng', weight: 20, score: runwayMonths === null ? null : clamp(runwayMonths / 6 * 100), value: runwayMonths === null ? null : round(runwayMonths), unit: 'tháng', detail: runwayMonths === null ? 'Chưa có chi tiêu lịch sử để ước tính số tháng dự phòng.' : 'Số tháng chi tiêu trung bình mà số dư ví VND có thể trang trải.' },
      { key: 'debt', label: 'Áp lực nợ', weight: 15, score: averageIncome > 0 ? clamp((1 - payable / (averageIncome * 6)) * 100) : (payable === 0 ? 100 : null), value: round(payable), unit: '₫', detail: 'Dư nợ phải trả còn lại; khoản phải thu không được trừ vào dư nợ.' },
      { key: 'goals', label: 'Tiến độ mục tiêu', weight: 10, score: goals.length ? clamp(goalSaved / Math.max(goalTarget, 1) * 100) : null, value: goals.length ? round(goalSaved / Math.max(goalTarget, 1) * 100) : null, unit: '%', detail: goals.length ? 'Tỷ lệ tổng số tiền đã tích lũy trên tổng mục tiêu đang hoạt động.' : 'Chưa thiết lập mục tiêu tiết kiệm đang hoạt động.' }
    ];
    const available = components.filter((item) => item.score !== null);
    const weight = available.reduce((sum, item) => sum + item.weight, 0);
    const score = available.length >= 2 && weight ? Math.round(available.reduce((sum, item) => sum + item.score * item.weight, 0) / weight) : null;
    const recommendations = [];
    if (savingsRate !== null && savingsRate < 0.2) recommendations.push('Thử đặt mục tiêu tiết kiệm ít nhất 10–20% thu nhập và rà soát các khoản chi không thiết yếu.');
    if (expenseRatio !== null && expenseRatio > 0.8) recommendations.push('Chi tiêu đang chiếm phần lớn thu nhập; hãy kiểm tra các danh mục có mức chi cao nhất.');
    if (runwayMonths !== null && runwayMonths < 3) recommendations.push('Tăng dần quỹ dự phòng hướng tới 3–6 tháng chi tiêu thiết yếu.');
    if (payable > 0) recommendations.push('Lập kế hoạch thanh toán dư nợ, ưu tiên khoản có hạn gần hoặc chi phí cao.');
    if (!goals.length) recommendations.push('Tạo một mục tiêu tiết kiệm để theo dõi tiến độ tích lũy.');
    if (budgetTotal === 0) recommendations.push('Thiết lập ngân sách tháng cho các danh mục chi tiêu chính.');
    if (!recommendations.length) recommendations.push('Duy trì thói quen ghi chép và rà soát tài chính định kỳ mỗi tháng.');

    res.json({
      score,
      rating: score === null ? 'insufficient' : score >= 80 ? 'strong' : score >= 60 ? 'stable' : score >= 40 ? 'needs_attention' : 'at_risk',
      coverage: { historyMonths: 3, incomeTransactions: income._count._all, expenseTransactions: expense._count._all, availableComponents: available.length, totalComponents: components.length },
      currency: 'VND',
      metrics: { balance, averageMonthlyIncome: averageIncome, averageMonthlyExpense: averageExpense, savingsRate: savingsRate === null ? null : round(savingsRate * 100), expenseRatio: expenseRatio === null ? null : round(expenseRatio * 100), emergencyRunwayMonths: runwayMonths === null ? null : round(runwayMonths), payableDebt: payable, receivableDebt: receivable, budgetTotal, goalProgress: goals.length ? round(goalSaved / Math.max(goalTarget, 1) * 100) : null },
      components: components.map(({ score: componentScore, ...item }) => ({ ...item, score: componentScore === null ? null : Math.round(componentScore) })),
      recommendations
    });
  } catch (error) { next(error); }
});

export default router;
