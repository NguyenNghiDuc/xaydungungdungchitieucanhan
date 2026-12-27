import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { nextOccurrence, runDueRecurringTransactions, runGoalReminders } from '../src/services/recurring.service.js';
import { runSmartFinanceReminders } from '../src/services/smart-finance-reminder.service.js';

const prisma = new PrismaClient();
const api = process.env.TEST_API_URL || 'http://localhost:4000/api';
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const emailA = `safespend-a-${suffix}@example.test`;
const emailB = `safespend-b-${suffix}@example.test`;
let tokenA;
let tokenB;
let refreshTokenA;
let userAId;
let userBId;
let walletA;
let walletB;
let expenseCategory;
let incomeCategory;
let transactionId;
let budgetId;

async function request(path, { token, method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body instanceof FormData ? {} : body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
    },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined
  });
  const data = response.status === 204 ? null : await response.json();
  return { response, data };
}

after(async () => {
  await prisma.user.deleteMany({ where: { email: { in: [emailA, emailB] } } });
  await prisma.$disconnect();
});

test('SafeSpend API auth and finance integration against MySQL', async () => {
  const january31 = new Date('2026-01-31T09:30:00.000Z');
  assert.equal(nextOccurrence(january31, 'monthly', january31).toISOString(), '2026-02-28T09:30:00.000Z');
  const february28 = nextOccurrence(january31, 'monthly', january31);
  assert.equal(nextOccurrence(february28, 'monthly', january31).toISOString(), '2026-03-31T09:30:00.000Z');
  const leapDay = new Date('2024-02-29T09:30:00.000Z');
  assert.equal(nextOccurrence(leapDay, 'yearly', leapDay).toISOString(), '2025-02-28T09:30:00.000Z');
  assert.equal(nextOccurrence(new Date('2025-02-28T09:30:00.000Z'), 'yearly', leapDay).toISOString(), '2026-02-28T09:30:00.000Z');
  assert.equal(nextOccurrence(new Date('2027-02-28T09:30:00.000Z'), 'yearly', leapDay).toISOString(), '2028-02-29T09:30:00.000Z');

  const health = await request('/health');
  assert.equal(health.response.status, 200);
  assert.equal(health.data.database, 'connected');

  const unauthorized = await request('/dashboard');
  assert.equal(unauthorized.response.status, 401);
  const invalidToken = await request('/wallets', { token: 'not-a-jwt' });
  assert.equal(invalidToken.response.status, 401);

  const registerA = await request('/auth/register', {
    method: 'POST',
    body: { name: 'SafeSpend Tester A', email: emailA, password: 'a-strong-password' }
  });
  assert.equal(registerA.response.status, 201);
  tokenA = registerA.data.token;
  refreshTokenA = registerA.data.refreshToken;
  userAId = registerA.data.user.id;

  const registerB = await request('/auth/register', {
    method: 'POST',
    body: { name: 'SafeSpend Tester B', email: emailB, password: 'a-strong-password' }
  });
  assert.equal(registerB.response.status, 201);
  tokenB = registerB.data.token;
  userBId = registerB.data.user.id;

  await prisma.user.updateMany({ where: { id: { in: [userAId, userBId] } }, data: { emailVerifiedAt: new Date() } });

  const duplicate = await request('/auth/register', {
    method: 'POST',
    body: { name: 'Duplicate User', email: emailA, password: 'a-strong-password' }
  });
  assert.equal(duplicate.response.status, 409);

  const badLogin = await request('/auth/login', {
    method: 'POST',
    body: { email: emailA, password: 'wrong-password' }
  });
  assert.equal(badLogin.response.status, 401);
  const login = await request('/auth/login', {
    method: 'POST',
    body: { email: emailA, password: 'a-strong-password' },
    headers: { 'User-Agent': 'SafeSpend Integration New Device/1.0' }
  });
  assert.equal(login.response.status, 200);
  const newDeviceActivity = await request('/auth/security/activity', { token: login.data.accessToken });
  assert.equal(newDeviceActivity.response.status, 200);
  assert.ok(newDeviceActivity.data.some((event) => event.newDevice === true));
  assert.ok(newDeviceActivity.data.some((event) => event.failed === true));
  const loginRisk = await request('/auth/security/risk', { token: login.data.accessToken });
  assert.equal(loginRisk.response.status, 200);
  assert.ok(loginRisk.data.failedAttempts24h >= 1);
  assert.equal(loginRisk.data.level, 'review');
  assert.ok(Array.isArray(loginRisk.data.signals));
  assert.equal(typeof loginRisk.data.unusualLoginTime, 'boolean');
  assert.equal(loginRisk.data.loginHistoryDays, 90);
  const newDeviceAlert = await request('/notifications', { token: login.data.accessToken });
  assert.ok(newDeviceAlert.data.some((item) => item.title === 'Đăng nhập từ thiết bị mới'));
  const activeSessions = await request('/auth/sessions', { token: login.data.accessToken });
  assert.equal(activeSessions.response.status, 200);
  assert.ok(activeSessions.data.some((session) => session.current));
  assert.equal(login.data.user.id, userAId);

  const revokeOthers = await request('/auth/sessions/revoke-others', {
    token: tokenA, method: 'POST'
  });
  assert.equal(revokeOthers.response.status, 200);
  assert.ok(revokeOthers.data.revokedSessions >= 1);
  const sessionsAfterRevoke = await request('/auth/sessions', { token: tokenA });
  assert.equal(sessionsAfterRevoke.response.status, 200);
  assert.equal(sessionsAfterRevoke.data.length, 1);
  assert.equal(sessionsAfterRevoke.data[0].current, true);
  const revokedDeviceRefresh = await request('/auth/refresh', {
    method: 'POST', body: { refreshToken: login.data.refreshToken }
  });
  assert.equal(revokedDeviceRefresh.response.status, 401);
  const securityAfterRevoke = await request('/auth/security/activity', { token: tokenA });
  assert.ok(securityAfterRevoke.data.some((event) => event.action === 'security.sessions_revoked_others'));

  const refreshed = await request('/auth/refresh', {
    method: 'POST',
    body: { refreshToken: refreshTokenA }
  });
  assert.equal(refreshed.response.status, 200);
  tokenA = refreshed.data.accessToken;
  const reusedRefreshToken = await request('/auth/refresh', {
    method: 'POST',
    body: { refreshToken: refreshTokenA }
  });
  assert.equal(reusedRefreshToken.response.status, 401);

  const me = await request('/auth/me', { token: tokenA });
  assert.equal(me.response.status, 200);
  assert.equal(me.data.email, emailA);
  assert.equal(me.data.phoneNumber, null);

  const updatedProfile = await request('/auth/me', {
    token: tokenA,
    method: 'PUT',
    body: { name: 'SafeSpend Tester A', phoneNumber: '0912345678' }
  });
  assert.equal(updatedProfile.response.status, 200);
  assert.equal(updatedProfile.data.phoneNumber, '0912345678');
  const reloadedProfile = await request('/auth/me', { token: tokenA });
  assert.equal(reloadedProfile.data.phoneNumber, '0912345678');
  const invalidPhone = await request('/auth/me', {
    token: tokenA,
    method: 'PUT',
    body: { name: 'SafeSpend Tester A', phoneNumber: '12345' }
  });
  assert.equal(invalidPhone.response.status, 400);
  const clearedPhone = await request('/auth/me', {
    token: tokenA,
    method: 'PUT',
    body: { name: 'SafeSpend Tester A', phoneNumber: '' }
  });
  assert.equal(clearedPhone.response.status, 200);
  assert.equal(clearedPhone.data.phoneNumber, null);

  const categoriesA = await request('/categories', { token: tokenA });
  const categoriesB = await request('/categories', { token: tokenB });
  assert.equal(categoriesA.data.length, 7);
  expenseCategory = categoriesA.data.find((category) => category.type === 'expense');
  incomeCategory = categoriesA.data.find((category) => category.type === 'income');
  assert.ok(expenseCategory);
  assert.ok(incomeCategory);

  const createdWallet = await request('/wallets', {
    token: tokenA,
    method: 'POST',
    body: { name: 'Integration wallet', type: 'cash', balance: 1000 }
  });
  assert.equal(createdWallet.response.status, 201);
  walletA = createdWallet.data;
  walletB = (await request('/wallets', { token: tokenB })).data[0];
  assert.ok(walletB);

  const badAmount = await request('/transactions', {
    token: tokenA,
    method: 'POST',
    body: { walletId: walletA.id, type: 'expense', amount: -1 }
  });
  assert.equal(badAmount.response.status, 400);

  const foreignCategory = await request('/transactions', {
    token: tokenA,
    method: 'POST',
    body: { walletId: walletA.id, categoryId: categoriesB.data[0].id, type: 'expense', amount: 10 }
  });
  assert.equal(foreignCategory.response.status, 400);

  const createdTransaction = await request('/transactions', {
    token: tokenA,
    method: 'POST',
    body: {
      walletId: walletA.id, categoryId: expenseCategory.id, type: 'expense',
      amount: 100, note: 'Integration test expense', date: new Date().toISOString()
    }
  });
  assert.equal(createdTransaction.response.status, 201);
  transactionId = createdTransaction.data.id;
  assert.equal(Number(createdTransaction.data.wallet.balance), 900);

  const recurringStart = new Date(Date.now() - 2 * 86400000);
  const insufficientRecurring = await request('/recurring', {
    token: tokenA,
    method: 'POST',
    body: {
      walletId: walletA.id,
      categoryId: expenseCategory.id,
      type: 'expense',
      amount: 1000,
      frequency: 'daily',
      startAt: recurringStart.toISOString(),
      note: 'Recurring expense must not overdraw'
    }
  });
  assert.equal(insufficientRecurring.response.status, 201);
  await runDueRecurringTransactions(new Date());
  const walletAfterSkippedRecurring = await request('/wallets', { token: tokenA });
  assert.equal(Number(walletAfterSkippedRecurring.data.find((wallet) => wallet.id === walletA.id).balance), 900);
  const skippedPlan = await prisma.recurringTransaction.findUnique({ where: { id: insufficientRecurring.data.id } });
  assert.ok(skippedPlan.nextRunAt > new Date());
  const skippedNotice = await prisma.notification.findFirst({
    where: { userId: userAId, dedupeKey: { startsWith: `recurring-insufficient:${insufficientRecurring.data.id}:` } }
  });
  assert.ok(skippedNotice);
  const changedRecurringType = await request(`/recurring/${insufficientRecurring.data.id}`, {
    token: tokenA,
    method: 'PUT',
    body: { type: 'income' }
  });
  assert.equal(changedRecurringType.response.status, 200);
  assert.equal(changedRecurringType.data.categoryId, null);
  const invalidRecurringEnd = await request(`/recurring/${insufficientRecurring.data.id}`, {
    token: tokenA,
    method: 'PUT',
    body: { endAt: new Date(Date.now() - 86400000).toISOString() }
  });
  assert.equal(invalidRecurringEnd.response.status, 400);
  const recurringRetry = await runDueRecurringTransactions(new Date());
  assert.equal(recurringRetry, 0);
  const walletAfterRecurringRetry = await request('/wallets', { token: tokenA });
  assert.equal(Number(walletAfterRecurringRetry.data.find((wallet) => wallet.id === walletA.id).balance), 900);
  assert.equal((await request(`/recurring/${insufficientRecurring.data.id}`, { token: tokenA, method: 'DELETE' })).response.status, 204);

  const incomeToReverse = await request('/transactions', {
    token: tokenA, method: 'POST',
    body: { walletId: walletA.id, categoryId: incomeCategory.id, type: 'income', amount: 1000, note: 'Income reversal guard test' }
  });
  assert.equal(incomeToReverse.response.status, 201);
  const expenseAfterIncome = await request('/transactions', {
    token: tokenA, method: 'POST',
    body: { walletId: walletA.id, categoryId: expenseCategory.id, type: 'expense', amount: 1000, note: 'Spend income before reversal' }
  });
  assert.equal(expenseAfterIncome.response.status, 201);
  assert.equal(Number(expenseAfterIncome.data.wallet.balance), 900);
  const unsafeIncomeUpdate = await request(`/transactions/${incomeToReverse.data.id}`, {
    token: tokenA, method: 'PUT', body: { amount: 50 }
  });
  assert.equal(unsafeIncomeUpdate.response.status, 409);
  const unsafeIncomeDelete = await request(`/transactions/${incomeToReverse.data.id}`, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(unsafeIncomeDelete.response.status, 409);
  assert.equal(await prisma.transaction.count({ where: { id: incomeToReverse.data.id } }), 1);
  assert.equal(Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance), 900);
  assert.equal((await request(`/transactions/${expenseAfterIncome.data.id}`, { token: tokenA, method: 'DELETE' })).response.status, 204);
  assert.equal((await request(`/transactions/${incomeToReverse.data.id}`, { token: tokenA, method: 'DELETE' })).response.status, 204);
  assert.equal(Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance), 900);

  const currencyChangeWithHistory = await request(`/wallets/${walletA.id}`, {
    token: tokenA,
    method: 'PUT',
    body: { currency: 'USD' }
  });
  assert.equal(currencyChangeWithHistory.response.status, 409);
  const walletAfterRejectedCurrencyChange = await request('/wallets', { token: tokenA });
  assert.equal(walletAfterRejectedCurrencyChange.data.find((wallet) => wallet.id === walletA.id).currency, 'VND');
  const transactionRisk = await request('/transactions/risk-check', {
    token: tokenA, method: 'POST',
    body: { walletId: walletA.id, categoryId: expenseCategory.id, type: 'expense', amount: 1000000, merchant: 'Risk test', date: new Date().toISOString() }
  });
  assert.equal(transactionRisk.response.status, 200);
  assert.equal(transactionRisk.data.requiredConfirmation, true);
  assert.ok(transactionRisk.data.signals.some((signal) => signal.code === 'unusual_amount'));
  const unconfirmedRiskyTransaction = await request('/transactions', {
    token: tokenA, method: 'POST',
    body: { walletId: walletA.id, categoryId: expenseCategory.id, type: 'expense', amount: 1000000, merchant: 'Risk test', date: new Date().toISOString() }
  });
  assert.equal(unconfirmedRiskyTransaction.response.status, 409);
  assert.equal(unconfirmedRiskyTransaction.data.code, 'TRANSACTION_RISK_CONFIRMATION_REQUIRED');
  const lowBalanceAlerts = await request('/notifications', { token: tokenA });
  assert.ok(lowBalanceAlerts.data.some((item) => item.kind === 'wallet' && item.title === 'Số dư ví sắp cạn'));

  const dashboard = await request('/dashboard', { token: tokenA });
  assert.equal(dashboard.response.status, 200);
  assert.equal(dashboard.data.expense, 100);
  assert.equal(dashboard.data.balance, 900);

  const forecast = await request('/forecast', { token: tokenA });
  assert.equal(forecast.response.status, 200);
  assert.equal(forecast.data.currentBalance, 900);
  assert.equal(forecast.data.actual.expense, 100);
  assert.equal(forecast.data.confidence, 'insufficient');
  assert.equal(forecast.data.projected.endingBalance, 900);
  const financialHealth = await request('/financial-health', { token: tokenA });
  assert.equal(financialHealth.response.status, 200);
  assert.equal(financialHealth.data.currency, 'VND');
  assert.equal(financialHealth.data.components.length, 5);
  assert.equal(financialHealth.data.coverage.totalComponents, 5);
  assert.equal(typeof financialHealth.data.recommendations[0], 'string');
  const isolatedHealth = await request('/financial-health', { token: tokenB });
  assert.equal(isolatedHealth.response.status, 200);
  assert.equal(isolatedHealth.data.metrics.balance, 0);
  assert.equal(isolatedHealth.data.coverage.incomeTransactions, 0);

  const isolatedForecast = await request('/forecast', { token: tokenB });
  assert.equal(isolatedForecast.response.status, 200);
  assert.equal(isolatedForecast.data.currentBalance, 0);

  const futureDate = (days) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return date.toISOString();
  };
  const recurringCashflow = await request('/recurring', {
    token: tokenA,
    method: 'POST',
    body: { walletId: walletA.id, categoryId: incomeCategory.id, type: 'income', amount: 500, frequency: 'monthly', startAt: futureDate(5), note: 'Scheduled salary' }
  });
  assert.equal(recurringCashflow.response.status, 201);
  const dueDebt = await request('/debts', {
    token: tokenA,
    method: 'POST',
    body: { type: 'payable', counterparty: 'Cashflow test lender', principal: 200, dueAt: futureDate(8) }
  });
  assert.equal(dueDebt.response.status, 201);
  const prematureDebtSettlement = await request(`/debts/${dueDebt.data.id}`, {
    token: tokenA,
    method: 'PUT',
    body: { status: 'settled' }
  });
  assert.equal(prematureDebtSettlement.response.status, 400);
  const debtAfterRejectedSettlement = await prisma.debt.findUnique({ where: { id: dueDebt.data.id } });
  assert.equal(debtAfterRejectedSettlement.status, 'open');
  const cashflow = await request('/cashflow?days=30', { token: tokenA });
  assert.equal(cashflow.response.status, 200);
  assert.equal(cashflow.data.events.length, 2);
  assert.equal(cashflow.data.projectedIncome, 500);
  assert.equal(cashflow.data.projectedExpense, 200);
  assert.equal(cashflow.data.projectedEndingBalance, 1200);
  assert.ok(cashflow.data.daily.length === 30);
  const isolatedCashflow = await request('/cashflow?days=30', { token: tokenB });
  assert.equal(isolatedCashflow.response.status, 200);
  assert.equal(isolatedCashflow.data.events.length, 0);
  assert.equal(isolatedCashflow.data.projectedEndingBalance, 0);

  const filtered = await request('/transactions?type=expense&search=Integration', { token: tokenA });
  assert.equal(filtered.response.status, 200);
  assert.equal(filtered.data.length, 1);

  const badUpdateCategory = await request(`/transactions/${transactionId}`, {
    token: tokenA,
    method: 'PUT',
    body: { type: 'income', categoryId: expenseCategory.id }
  });
  assert.equal(badUpdateCategory.response.status, 400);

  const crossWalletUpdate = await request(`/transactions/${transactionId}`, {
    token: tokenA,
    method: 'PUT',
    body: { walletId: walletB.id, amount: 250 }
  });
  assert.equal(crossWalletUpdate.response.status, 404);
  const walletAfterDeniedUpdate = await request('/wallets', { token: tokenA });
  assert.equal(Number(walletAfterDeniedUpdate.data.find((wallet) => wallet.id === walletA.id).balance), 900);

  const budget = await request('/budgets', {
    token: tokenA,
    method: 'POST',
    body: { categoryId: expenseCategory.id, amount: 500, startDate: new Date().toISOString() }
  });
  assert.equal(budget.response.status, 201);
  budgetId = budget.data.id;

  const updatedTransaction = await request(`/transactions/${transactionId}`, {
    token: tokenA,
    method: 'PUT',
    body: { amount: 250, note: 'Updated integration expense' }
  });
  assert.equal(updatedTransaction.response.status, 200);
  assert.equal(Number(updatedTransaction.data.wallet.balance), 750);

  const budgetList = await request('/budgets', { token: tokenA });
  assert.equal(Number(budgetList.data.find((item) => item.id === budgetId).spent), 250);
  const updateBudget = await request(`/budgets/${budgetId}`, { token: tokenA, method: 'PUT', body: { amount: 600 } });
  assert.equal(Number(updateBudget.data.amount), 600);
  const foreignDashboardWallet = await prisma.wallet.create({
    data: { userId: userAId, name: 'Dashboard USD wallet', type: 'cash', currency: 'USD', balance: 125 }
  });
  const multiCurrencyDashboard = await request('/dashboard', { token: tokenA });
  assert.equal(multiCurrencyDashboard.response.status, 200);
  assert.equal(multiCurrencyDashboard.data.balance, 750);
  assert.deepEqual(multiCurrencyDashboard.data.walletBalancesByCurrency, [
    { currency: 'VND', balance: 750 }, { currency: 'USD', balance: 125 }
  ]);
  await prisma.wallet.delete({ where: { id: foreignDashboardWallet.id } });
  const report = await request('/reports/summary', { token: tokenA });
  assert.equal(report.response.status, 200);
  assert.equal(report.data.expense, 250);
  assert.deepEqual(report.data.walletBalancesByCurrency, [{ currency: 'VND', balance: 750 }]);
  const foreignCurrencyWallet = await prisma.wallet.create({
    data: { userId: userAId, name: 'USD integration wallet', type: 'cash', currency: 'USD', balance: 100 }
  });
  const multiCurrencyReport = await request('/reports/summary', { token: tokenA });
  assert.equal(multiCurrencyReport.response.status, 200);
  assert.deepEqual(multiCurrencyReport.data.walletBalancesByCurrency, [
    { currency: 'VND', balance: 750 }, { currency: 'USD', balance: 100 }
  ]);
  assert.equal(multiCurrencyReport.data.totalAssets, 750 + multiCurrencyReport.data.debtTotals.receivable);
  await prisma.wallet.delete({ where: { id: foreignCurrencyWallet.id } });
  const exportedReport = await fetch(`${api}/reports/export?format=csv`, {
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  assert.equal(exportedReport.status, 200);
  assert.match(exportedReport.headers.get('content-type'), /text\/csv/);
  assert.match(await exportedReport.text(), /Updated integration expense/);
  const otherUserDeleteBudget = await request(`/budgets/${budgetId}`, { token: tokenB, method: 'DELETE' });
  assert.equal(otherUserDeleteBudget.response.status, 404);

  const deleteWalletWithTransaction = await request(`/wallets/${walletA.id}`, { token: tokenA, method: 'DELETE' });
  assert.equal(deleteWalletWithTransaction.response.status, 409);
  const deleteTransaction = await request(`/transactions/${transactionId}`, { token: tokenA, method: 'DELETE' });
  assert.equal(deleteTransaction.response.status, 204);
  transactionId = null;
  const walletAfterDelete = await request('/wallets', { token: tokenA });
  assert.equal(Number(walletAfterDelete.data.find((wallet) => wallet.id === walletA.id).balance), 1000);

  const goal = await request('/goals', {
    token: tokenA,
    method: 'POST',
    body: { name: 'Emergency fund', targetAmount: 500, deadline: new Date(Date.now() + 7 * 86400000).toISOString() }
  });
  assert.equal(goal.response.status, 201);
  const updatedGoal = await request('/goals/' + goal.data.id, {
    token: tokenA, method: 'PUT', body: { name: 'Emergency fund updated', targetAmount: 500 }
  });
  assert.equal(updatedGoal.response.status, 200);
  assert.equal(updatedGoal.data.name, 'Emergency fund updated');
  const foreignGoalEdit = await request('/goals/' + goal.data.id, {
    token: tokenB, method: 'PUT', body: { name: 'Unauthorized edit' }
  });
  assert.equal(foreignGoalEdit.response.status, 404);
  const contributionWithoutWallet = await request('/goals/' + goal.data.id + '/contributions', {
    token: tokenA, method: 'POST', body: { amount: 50 }
  });
  assert.equal(contributionWithoutWallet.response.status, 400);
  const foreignWalletContribution = await request('/goals/' + goal.data.id + '/contributions', {
    token: tokenA, method: 'POST', body: { walletId: walletB.id, amount: 50 }
  });
  assert.equal(foreignWalletContribution.response.status, 404);
  const contribution = await request('/goals/' + goal.data.id + '/contributions', {
    token: tokenA, method: 'POST', body: { walletId: walletA.id, amount: 50 }
  });
  assert.equal(contribution.response.status, 201);
  assert.equal(Number(contribution.data.goal.savedAmount), 50);
  const targetBelowSaved = await request('/goals/' + goal.data.id, {
    token: tokenA, method: 'PUT', body: { targetAmount: 25 }
  });
  assert.equal(targetBelowSaved.response.status, 400);
  assert.ok(contribution.data.transaction?.id);
  assert.equal(Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance), 950);
  const directGoalTransactionEdit = await request('/transactions/' + contribution.data.transaction.id, {
    token: tokenA, method: 'PUT', body: { amount: 40 }
  });
  assert.equal(directGoalTransactionEdit.response.status, 409);
  const directGoalTransactionDelete = await request('/transactions/' + contribution.data.transaction.id, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(directGoalTransactionDelete.response.status, 409);
  const contributionHistory = await request('/goals/' + goal.data.id + '/contributions', { token: tokenA });
  assert.equal(contributionHistory.response.status, 200);
  assert.equal(contributionHistory.data.length, 1);
  assert.equal(contributionHistory.data[0].canReverse, true);
  const goalOverview = await request('/goals', { token: tokenA });
  assert.equal(goalOverview.response.status, 200);
  assert.equal(Number(goalOverview.data[0].savedAmount), 50);
  assert.equal(Number(goalOverview.data[0].remainingAmount), 450);
  assert.equal(Number(goalOverview.data[0].recentSaved), 50);
  await runGoalReminders();
  const goalReminder = await request('/notifications', { token: tokenA });
  assert.ok(goalReminder.data.some((item) => item.kind === 'goal' && item.title === 'Mục tiêu còn 7 ngày'));
  const foreignGoal = await request('/goals/' + goal.data.id + '/contributions', {
    token: tokenB, method: 'POST', body: { walletId: walletA.id, amount: 10 }
  });
  assert.equal(foreignGoal.response.status, 404);
  const reversedContribution = await request('/goals/' + goal.data.id + '/contributions/' + contribution.data.contribution.id, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(reversedContribution.response.status, 200);
  assert.equal(Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance), 1000);
  assert.equal(Number((await prisma.savingGoal.findUnique({ where: { id: goal.data.id } })).savedAmount), 0);
  assert.equal(await prisma.goalContribution.count({ where: { goalId: goal.data.id } }), 0);
  assert.equal(await prisma.transaction.count({ where: { id: contribution.data.transaction.id } }), 0);
  const reverseGoalContributionTwice = await request('/goals/' + goal.data.id + '/contributions/' + contribution.data.contribution.id, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(reverseGoalContributionTwice.response.status, 404);

  const rollbackGoal = await request('/goals', {
    token: tokenA, method: 'POST', body: { name: 'Rollback goal', targetAmount: 100 }
  });
  const rollbackContribution = await request('/goals/' + rollbackGoal.data.id + '/contributions', {
    token: tokenA, method: 'POST', body: { walletId: walletA.id, amount: 20 }
  });
  assert.equal(rollbackContribution.response.status, 201);
  await prisma.savingGoal.update({ where: { id: rollbackGoal.data.id }, data: { savedAmount: 0 } });
  const failedGoalReverse = await request('/goals/' + rollbackGoal.data.id + '/contributions/' + rollbackContribution.data.contribution.id, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(failedGoalReverse.response.status, 409);
  assert.equal(Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance), 980);
  assert.equal(await prisma.goalContribution.count({ where: { goalId: rollbackGoal.data.id } }), 1);
  assert.equal(await prisma.transaction.count({ where: { id: rollbackContribution.data.transaction.id } }), 1);
  await prisma.savingGoal.update({ where: { id: rollbackGoal.data.id }, data: { savedAmount: 20 } });
  const cleanupGoalReverse = await request('/goals/' + rollbackGoal.data.id + '/contributions/' + rollbackContribution.data.contribution.id, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(cleanupGoalReverse.response.status, 200);
  assert.equal(Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance), 1000);

  const debt = await request('/debts', {
    token: tokenA,
    method: 'POST',
    body: { type: 'payable', counterparty: 'Integration lender', principal: 100 }
  });
  assert.equal(debt.response.status, 201);
  const payment = await request(`/debts/${debt.data.id}/payments`, {
    token: tokenA,
    method: 'POST',
    body: { walletId: walletA.id, amount: 25 }
  });
  assert.equal(payment.response.status, 201);
  assert.equal(Number(payment.data.debt.paidAmount), 25);

  // Debt-linked transactions cannot be edited/deleted through generic finance
  // endpoints. They must be reversed through the debt-payment workflow.
  const protectedPaymentRecord = await prisma.debtPayment.findFirst({ where: { debtId: debt.data.id } });
  assert.ok(protectedPaymentRecord?.transactionId);
  const balanceAfterDebtPayment = Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance);
  assert.equal(balanceAfterDebtPayment, 975);
  const directEditDebtTransaction = await request(`/transactions/${protectedPaymentRecord.transactionId}`, {
    token: tokenA, method: 'PUT', body: { amount: 10 }
  });
  assert.equal(directEditDebtTransaction.response.status, 409);
  const directDeleteDebtTransaction = await request(`/transactions/${protectedPaymentRecord.transactionId}`, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(directDeleteDebtTransaction.response.status, 409);
  assert.equal(Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance), balanceAfterDebtPayment);
  assert.equal(Number((await prisma.debt.findUnique({ where: { id: debt.data.id } })).paidAmount), 25);
  assert.ok(await prisma.debtPayment.findUnique({ where: { id: protectedPaymentRecord.id } }));

  // Another user cannot read, edit, delete, or reverse the owner's payment.
  const foreignPaymentTransactionRead = await request(`/transactions/${protectedPaymentRecord.transactionId}`, { token: tokenB });
  assert.equal(foreignPaymentTransactionRead.response.status, 404);
  const foreignPaymentTransactionEdit = await request(`/transactions/${protectedPaymentRecord.transactionId}`, {
    token: tokenB, method: 'PUT', body: { amount: 10 }
  });
  assert.equal(foreignPaymentTransactionEdit.response.status, 404);
  const foreignPaymentTransactionDelete = await request(`/transactions/${protectedPaymentRecord.transactionId}`, {
    token: tokenB, method: 'DELETE'
  });
  assert.equal(foreignPaymentTransactionDelete.response.status, 404);
  const foreignPaymentReverse = await request(`/debts/${debt.data.id}/payments/${protectedPaymentRecord.id}`, {
    token: tokenB, method: 'DELETE'
  });
  assert.equal(foreignPaymentReverse.response.status, 404);

  // Successful reversal reconciles all three records in one DB transaction.
  const reversedPayment = await request(`/debts/${debt.data.id}/payments/${protectedPaymentRecord.id}`, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(reversedPayment.response.status, 200);
  assert.equal(Number(reversedPayment.data.debt.paidAmount), 0);
  assert.equal(Number(reversedPayment.data.wallet.balance), 1000);
  assert.equal(await prisma.debtPayment.count({ where: { id: protectedPaymentRecord.id } }), 0);
  assert.equal(await prisma.transaction.count({ where: { id: protectedPaymentRecord.transactionId } }), 0);
  const reverseTwice = await request(`/debts/${debt.data.id}/payments/${protectedPaymentRecord.id}`, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(reverseTwice.response.status, 404);
  assert.equal(Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance), 1000);

  // Concurrent duplicate requests must not refund the same payment twice.
  const concurrentDebt = await request('/debts', {
    token: tokenA, method: 'POST', body: { type: 'payable', counterparty: 'Concurrent reversal lender', principal: 20 }
  });
  const concurrentPayment = await request(`/debts/${concurrentDebt.data.id}/payments`, {
    token: tokenA, method: 'POST', body: { walletId: walletA.id, amount: 10 }
  });
  assert.equal(concurrentPayment.response.status, 201);
  const concurrentPaymentRecord = await prisma.debtPayment.findFirst({ where: { debtId: concurrentDebt.data.id } });
  const concurrentResults = await Promise.all([
    request(`/debts/${concurrentDebt.data.id}/payments/${concurrentPaymentRecord.id}`, { token: tokenA, method: 'DELETE' }),
    request(`/debts/${concurrentDebt.data.id}/payments/${concurrentPaymentRecord.id}`, { token: tokenA, method: 'DELETE' })
  ]);
  assert.equal(concurrentResults.filter((item) => item.response.status === 200).length, 1);
  assert.equal(concurrentResults.filter((item) => [404, 409].includes(item.response.status)).length, 1);
  assert.equal(Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance), 1000);
  assert.equal(Number((await prisma.debt.findUnique({ where: { id: concurrentDebt.data.id } })).paidAmount), 0);
  assert.equal(await prisma.debtPayment.count({ where: { id: concurrentPaymentRecord.id } }), 0);

  // Force a consistency failure after the wallet update. The wallet credit,
  // payment deletion and transaction deletion must all roll back.
  const rollbackDebt = await request('/debts', {
    token: tokenA, method: 'POST', body: { type: 'payable', counterparty: 'Rollback lender', principal: 50 }
  });
  assert.equal(rollbackDebt.response.status, 201);
  const rollbackPayment = await request(`/debts/${rollbackDebt.data.id}/payments`, {
    token: tokenA, method: 'POST', body: { walletId: walletA.id, amount: 20 }
  });
  assert.equal(rollbackPayment.response.status, 201);
  const rollbackPaymentRecord = await prisma.debtPayment.findFirst({ where: { debtId: rollbackDebt.data.id } });
  assert.ok(rollbackPaymentRecord?.transactionId);
  const balanceBeforeForcedRollback = Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance);
  // Simulate a stale/corrupt aggregate so the guarded Debt update fails after
  // the wallet update has executed inside the reversal transaction.
  await prisma.debt.update({ where: { id: rollbackDebt.data.id }, data: { paidAmount: 0 } });
  const failedReverse = await request(`/debts/${rollbackDebt.data.id}/payments/${rollbackPaymentRecord.id}`, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(failedReverse.response.status, 409);
  assert.equal(Number((await prisma.wallet.findUnique({ where: { id: walletA.id } })).balance), balanceBeforeForcedRollback);
  assert.equal(await prisma.debtPayment.count({ where: { id: rollbackPaymentRecord.id } }), 1);
  assert.equal(await prisma.transaction.count({ where: { id: rollbackPaymentRecord.transactionId } }), 1);
  assert.equal(Number((await prisma.debt.findUnique({ where: { id: rollbackDebt.data.id } })).paidAmount), 0);
  // Restore the intentionally corrupted fixture and clean it up through the
  // supported reversal endpoint so the remaining integration suite is valid.
  await prisma.debt.update({ where: { id: rollbackDebt.data.id }, data: { paidAmount: 20 } });
  const cleanupReverse = await request(`/debts/${rollbackDebt.data.id}/payments/${rollbackPaymentRecord.id}`, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(cleanupReverse.response.status, 200);
  assert.equal(Number(cleanupReverse.data.debt.paidAmount), 0);
  assert.equal(Number(cleanupReverse.data.wallet.balance), 1000);

  const ownNotifications = await request('/notifications', { token: tokenA });
  const foreignNotifications = await request('/notifications', { token: tokenB });
  assert.ok(ownNotifications.data.some((item) => item.kind === 'debt'));
  assert.equal(foreignNotifications.data.length, 0);

  const isolatedDashboard = await request('/dashboard', { token: tokenB });
  assert.equal(isolatedDashboard.data.expense, 0);

  const missingOcrImage = await request('/ai/ocr', { token: tokenA, method: 'POST', body: new FormData() });
  assert.equal(missingOcrImage.response.status, 400);
  const invalidOcrType = new FormData();
  invalidOcrType.append('image', new Blob(['not an image'], { type: 'text/plain' }), 'receipt.txt');
  const rejectedOcr = await request('/ai/ocr', { token: tokenA, method: 'POST', body: invalidOcrType });
  assert.equal(rejectedOcr.response.status, 400);

  const aiConversation = await request('/ai/conversations', { token: tokenA, method: 'POST', body: { title: 'Kế hoạch tiết kiệm' } });
  assert.equal(aiConversation.response.status, 201);
  const aiConversationRead = await request(`/ai/conversations/${aiConversation.data.id}`, { token: tokenA });
  assert.equal(aiConversationRead.response.status, 200);
  assert.equal(aiConversationRead.data.title, 'Kế hoạch tiết kiệm');
  const foreignAiConversation = await request(`/ai/conversations/${aiConversation.data.id}`, { token: tokenB });
  assert.equal(foreignAiConversation.response.status, 404);
  const aiConversationDelete = await request(`/ai/conversations/${aiConversation.data.id}`, { token: tokenA, method: 'DELETE' });
  assert.equal(aiConversationDelete.response.status, 204);

  const agentInsights = await request('/ai/agent/insights', { token: tokenA });
  assert.equal(agentInsights.response.status, 200);
  assert.equal(agentInsights.data.currency, 'VND');
  assert.ok(Array.isArray(agentInsights.data.insights));
  const fraudDetection = await request('/ai/agent/fraud-detection', { token: tokenA });
  assert.equal(fraudDetection.response.status, 200);
  assert.equal(fraudDetection.data.currency, 'VND');
  assert.equal(fraudDetection.data.periodDays, 90);
  assert.ok(Array.isArray(fraudDetection.data.signals));
  assert.equal(typeof fraudDetection.data.summary.possibleDuplicates, 'number');
  const seededRiskAlert = await prisma.riskAlert.create({
    data: {
      userId: userAId, fingerprint: 'integration-risk-alert-' + suffix,
      type: 'possible_duplicate', severity: 'high',
      title: 'Cảnh báo giao dịch trùng kiểm thử',
      detail: 'Hai giao dịch giống nhau cần xác minh.',
      recommendation: 'Đối chiếu lịch sử ngân hàng.',
      confidence: 0.85, transactions: [{ id: transactionId, amount: 120000 }]
    }
  });
  const riskAlertCenter = await request('/ai/agent/fraud-alerts', { token: tokenA });
  assert.equal(riskAlertCenter.response.status, 200);
  assert.ok(riskAlertCenter.data.summary.pending >= 1);
  assert.ok(riskAlertCenter.data.alerts.some((item) => item.id === seededRiskAlert.id));
  const reviewedRiskAlert = await request('/ai/agent/fraud-alerts/' + seededRiskAlert.id + '/review', {
    token: tokenA, method: 'PATCH', body: { status: 'false_positive', note: 'Đã đối chiếu, hai khoản khác nhau.' }
  });
  assert.equal(reviewedRiskAlert.response.status, 200);
  assert.equal(reviewedRiskAlert.data.status, 'false_positive');
  const riskAlertSummaryAfterReview = await request('/ai/agent/fraud-alerts', { token: tokenA });
  assert.ok(riskAlertSummaryAfterReview.data.summary.falsePositive >= 1);
  const foreignRiskAlertReview = await request('/ai/agent/fraud-alerts/' + seededRiskAlert.id + '/review', {
    token: tokenB, method: 'PATCH', body: { status: 'safe' }
  });
  assert.equal(foreignRiskAlertReview.response.status, 404);
  const invalidRiskAlertReview = await request('/ai/agent/fraud-alerts/' + seededRiskAlert.id + '/review', {
    token: tokenA, method: 'PATCH', body: { status: 'delete' }
  });
  assert.equal(invalidRiskAlertReview.response.status, 400);
  const isolatedFraudDetection = await request('/ai/agent/fraud-detection', { token: tokenB });
  assert.equal(isolatedFraudDetection.response.status, 200);
  assert.equal(isolatedFraudDetection.data.summary.transactionsAnalyzed, 0);
  const invalidFraudWindow = await request('/ai/agent/fraud-detection?days=500', { token: tokenA });
  assert.equal(invalidFraudWindow.response.status, 400);
  const isolatedAgentInsights = await request('/ai/agent/insights', { token: tokenB });
  assert.equal(isolatedAgentInsights.response.status, 200);
  assert.equal(isolatedAgentInsights.data.currentBalanceVnd, 0);
  const scenario = await request('/ai/agent/simulate', {
    token: tokenA, method: 'POST',
    body: { incomeChangePercent: 10, expenseChangePercent: -5, months: 3 }
  });
  assert.equal(scenario.response.status, 200);
  assert.equal(scenario.data.projection.length, 3);
  assert.equal(scenario.data.assumptions.incomeChangePercent, 10);
  const invalidScenario = await request('/ai/agent/simulate', {
    token: tokenA, method: 'POST',
    body: { incomeChangePercent: 500, expenseChangePercent: 0, months: 3 }
  });
  assert.equal(invalidScenario.response.status, 400);

  const savingsAnalysis = await request('/ai/agent/savings-opportunities', { token: tokenA });
  assert.equal(savingsAnalysis.response.status, 200);
  assert.equal(savingsAnalysis.data.currency, 'VND');
  assert.ok(Array.isArray(savingsAnalysis.data.opportunities));
  assert.equal(typeof savingsAnalysis.data.summary.estimatedMonthlySavingsIfCut10Percent, 'number');
  const isolatedSavingsAnalysis = await request('/ai/agent/savings-opportunities', { token: tokenB });
  assert.equal(isolatedSavingsAnalysis.response.status, 200);
  assert.ok(Array.isArray(isolatedSavingsAnalysis.data.recommendations));

  const monthlyBudgetPlan = await request('/ai/agent/monthly-budget-plan', { token: tokenA });
  assert.equal(monthlyBudgetPlan.response.status, 200);
  assert.equal(monthlyBudgetPlan.data.currency, 'VND');
  assert.ok(Array.isArray(monthlyBudgetPlan.data.suggestions));
  const appliedMonthlyBudgets = await request('/ai/agent/monthly-budget-plan/apply', {
    token: tokenA, method: 'POST',
    body: { budgets: [{ categoryId: expenseCategory.id, amount: 250000 }] }
  });
  assert.equal(appliedMonthlyBudgets.response.status, 200);
  assert.equal(appliedMonthlyBudgets.data.applied, 1);
  const ownBudgetsAfterApply = await request('/budgets', { token: tokenA });
  assert.ok(ownBudgetsAfterApply.data.some((item) => item.categoryId === expenseCategory.id && Number(item.amount) === 250000));
  const foreignMonthlyBudget = await request('/ai/agent/monthly-budget-plan/apply', {
    token: tokenA, method: 'POST',
    body: { budgets: [{ categoryId: categoriesB.data[0].id, amount: 100000 }] }
  });
  assert.equal(foreignMonthlyBudget.response.status, 400);

  const optimizationPlan = await request('/ai/agent/financial-optimization', { token: tokenA });
  assert.equal(optimizationPlan.response.status, 200);
  assert.equal(optimizationPlan.data.currency, 'VND');
  assert.ok(Array.isArray(optimizationPlan.data.allocation));
  assert.ok(optimizationPlan.data.allocation.some((item) => item.key === 'emergency'));
  const isolatedOptimization = await request('/ai/agent/financial-optimization', { token: tokenB });
  assert.equal(isolatedOptimization.response.status, 200);
  assert.equal(isolatedOptimization.data.summary.openingBalance, 0);
  const optimizationScenario = await request('/ai/agent/financial-optimization/simulate', {
    token: tokenA, method: 'POST',
    body: { flexibleCutPercent: 15, essentialCutPercent: 0, extraDebtPayment: 50, months: 3 }
  });
  assert.equal(optimizationScenario.response.status, 200);
  assert.equal(optimizationScenario.data.projection.length, 3);
  const invalidOptimizationScenario = await request('/ai/agent/financial-optimization/simulate', {
    token: tokenA, method: 'POST',
    body: { flexibleCutPercent: 100, essentialCutPercent: 0, extraDebtPayment: 0, months: 3 }
  });
  assert.equal(invalidOptimizationScenario.response.status, 400);
  const appliedOptimization = await request('/ai/agent/financial-optimization/apply', {
    token: tokenA, method: 'POST',
    body: { budgets: [{ categoryId: expenseCategory.id, amount: 175000 }] }
  });
  assert.equal(appliedOptimization.response.status, 200);
  assert.equal(appliedOptimization.data.applied, 1);
  const foreignOptimization = await request('/ai/agent/financial-optimization/apply', {
    token: tokenA, method: 'POST',
    body: { budgets: [{ categoryId: categoriesB.data[0].id, amount: 100000 }] }
  });
  assert.equal(foreignOptimization.response.status, 400);

  const cashflowRisk = await request('/ai/agent/cashflow-risk', { token: tokenA });
  assert.equal(cashflowRisk.response.status, 200);
  assert.equal(cashflowRisk.data.currency, 'VND');
  assert.equal(cashflowRisk.data.horizonDays, 30);
  assert.ok(['critical', 'warning', 'stable'].includes(cashflowRisk.data.status));
  assert.equal(cashflowRisk.data.daily.length, 30);
  assert.equal(typeof cashflowRisk.data.summary.projectedEndingBalance, 'number');
  const isolatedCashflowRisk = await request('/ai/agent/cashflow-risk', { token: tokenB });
  assert.equal(isolatedCashflowRisk.response.status, 200);
  assert.equal(isolatedCashflowRisk.data.daily.length, 30);
  assert.equal(isolatedCashflowRisk.data.summary.openingBalance, 0);

  const weeklyPlan = await request('/ai/agent/weekly-plan', { token: tokenA });
  assert.equal(weeklyPlan.response.status, 200);
  assert.equal(weeklyPlan.data.currency, 'VND');
  assert.equal(weeklyPlan.data.days.length, 7);
  assert.equal(weeklyPlan.data.plan.dailySpendingLimit, null);
  const isolatedWeeklyPlan = await request('/ai/agent/weekly-plan', { token: tokenB });
  assert.equal(isolatedWeeklyPlan.response.status, 200);
  assert.equal(isolatedWeeklyPlan.data.days.length, 7);

  const savedReminderSettings = await request('/settings', {
    token: tokenB, method: 'PUT',
    body: { notificationPreferences: { daily: true, weekly: true } }
  });
  assert.equal(savedReminderSettings.response.status, 200);
  assert.equal(savedReminderSettings.data.notificationPreferences.daily, true);
  await runSmartFinanceReminders(new Date('2026-12-20T13:30:00.000Z'));
  const proactiveNotifications = await request('/notifications', { token: tokenB });
  assert.ok(proactiveNotifications.data.some((item) => item.kind === 'daily' && item.title === 'Bạn chưa ghi nhận chi tiêu hôm nay'));
  assert.ok(proactiveNotifications.data.some((item) => item.kind === 'weekly' && item.title === 'Tổng kết tài chính tuần'));

  const aiStatus = await request('/ai/status', { token: tokenA });
  assert.equal(aiStatus.response.status, 200);
  assert.equal(typeof aiStatus.data.available, 'boolean');
  assert.equal(typeof aiStatus.data.state, 'string');

  const unauthenticatedAiStatus = await request('/ai/status');
  assert.equal(unauthenticatedAiStatus.response.status, 401);
  const emptyAiChat = await request('/ai/chat', { token: tokenA, method: 'POST', body: { message: '   ' } });
  assert.equal(emptyAiChat.response.status, 400);
  const oversizedAiChat = await request('/ai/chat', {
    token: tokenA, method: 'POST', body: { message: 'x'.repeat(2001) }
  });
  assert.equal(oversizedAiChat.response.status, 400);

  const aiChatTestConversation = await request('/ai/conversations', {
    token: tokenA, method: 'POST', body: { title: 'AI chat integration' }
  });
  assert.equal(aiChatTestConversation.response.status, 201);
  const foreignChatAttempt = await request('/ai/chat', {
    token: tokenB, method: 'POST',
    body: { message: 'Không được truy cập hội thoại của người khác', conversationId: aiChatTestConversation.data.id }
  });
  assert.equal(foreignChatAttempt.response.status, 404);

  const chat = await request('/ai/chat', {
    token: tokenA, method: 'POST',
    body: { message: 'Tóm tắt chi tiêu', conversationId: aiChatTestConversation.data.id }
  });
  if (!aiStatus.data.available) {
    assert.ok([503, 504].includes(chat.response.status));
    assert.match(chat.data.code || '', /^OLLAMA_/);
    const persistedAfterUnavailable = await request(`/ai/conversations/${aiChatTestConversation.data.id}`, { token: tokenA });
    assert.equal(persistedAfterUnavailable.response.status, 200);
    assert.equal(persistedAfterUnavailable.data.messages.length, 0);
  } else {
    assert.equal(chat.response.status, 200);
    assert.equal(chat.data.source, 'ollama');
    assert.equal(typeof chat.data.reply, 'string');
    assert.ok(chat.data.reply.trim().length > 0);
    assert.equal(chat.data.conversationId, aiChatTestConversation.data.id);
    const persistedChat = await request(`/ai/conversations/${aiChatTestConversation.data.id}`, { token: tokenA });
    assert.equal(persistedChat.response.status, 200);
    assert.deepEqual(persistedChat.data.messages.map((item) => item.role), ['user', 'assistant']);
    assert.equal(persistedChat.data.messages[0].content, 'Tóm tắt chi tiêu');
  }

  // A failed first request must not create a dangling, empty conversation.
  const beforeFailedFirstChat = await prisma.aiConversation.count({ where: { userId: userAId } });
  const firstChat = await request('/ai/chat', {
    token: tokenA, method: 'POST', body: { message: 'Kiểm tra kết nối AI lần đầu' }
  });
  if (!aiStatus.data.available) {
    assert.ok([503, 504].includes(firstChat.response.status));
    const afterFailedFirstChat = await prisma.aiConversation.count({ where: { userId: userAId } });
    assert.equal(afterFailedFirstChat, beforeFailedFirstChat);
  } else {
    assert.equal(firstChat.response.status, 200);
    assert.ok(firstChat.data.conversationId);
  }

  const deletedAiConversation = await request(`/ai/conversations/${aiChatTestConversation.data.id}`, {
    token: tokenA, method: 'DELETE'
  });
  assert.equal(deletedAiConversation.response.status, 204);

  const transferWallet = await request('/wallets', {
    token: tokenA,
    method: 'POST',
    body: { name: 'Transfer destination', type: 'cash', balance: 100 }
  });
  assert.equal(transferWallet.response.status, 201);
  const transfer = await request('/wallets/transfers', {
    token: tokenA,
    method: 'POST',
    body: { fromWalletId: walletA.id, toWalletId: transferWallet.data.id, amount: 100, note: 'Integration transfer' }
  });
  assert.equal(transfer.response.status, 201);
  assert.equal(Number(transfer.data.amount), 100);
  const transferBalances = await request('/wallets', { token: tokenA });
  assert.equal(Number(transferBalances.data.find((wallet) => wallet.id === walletA.id).balance), 900);
  assert.equal(Number(transferBalances.data.find((wallet) => wallet.id === transferWallet.data.id).balance), 200);
  const transferHistory = await request('/wallets/transfers', { token: tokenA });
  assert.equal(transferHistory.response.status, 200);
  assert.ok(transferHistory.data.items.some((item) => item.id === transfer.data.id));
  const sameWalletTransfer = await request('/wallets/transfers', {
    token: tokenA, method: 'POST',
    body: { fromWalletId: walletA.id, toWalletId: walletA.id, amount: 10 }
  });
  assert.equal(sameWalletTransfer.response.status, 400);
  const foreignWalletTransfer = await request('/wallets/transfers', {
    token: tokenA, method: 'POST',
    body: { fromWalletId: walletA.id, toWalletId: walletB.id, amount: 10 }
  });
  assert.equal(foreignWalletTransfer.response.status, 404);
  const insufficientTransfer = await request('/wallets/transfers', {
    token: tokenA, method: 'POST',
    body: { fromWalletId: walletA.id, toWalletId: transferWallet.data.id, amount: 2000 }
  });
  assert.equal(insufficientTransfer.response.status, 409);
  const balancesAfterRejectedTransfers = await request('/wallets', { token: tokenA });
  assert.equal(Number(balancesAfterRejectedTransfers.data.find((wallet) => wallet.id === walletA.id).balance), 900);
  assert.equal(Number(balancesAfterRejectedTransfers.data.find((wallet) => wallet.id === transferWallet.data.id).balance), 200);
  const reversedTransfer = await request(`/wallets/transfers/${transfer.data.id}`, { token: tokenA, method: 'DELETE' });
  assert.equal(reversedTransfer.response.status, 200);
  const balancesAfterTransferReversal = await request('/wallets', { token: tokenA });
  assert.equal(Number(balancesAfterTransferReversal.data.find((wallet) => wallet.id === walletA.id).balance), 1000);
  assert.equal(Number(balancesAfterTransferReversal.data.find((wallet) => wallet.id === transferWallet.data.id).balance), 100);
  const doubleTransferReversal = await request(`/wallets/transfers/${transfer.data.id}`, { token: tokenA, method: 'DELETE' });
  assert.equal(doubleTransferReversal.response.status, 404);

  const paymentProvider = await request('/payments/provider', { token: tokenA });
  assert.equal(paymentProvider.response.status, 200);
  assert.equal(paymentProvider.data.available, false);

  const externalTransfer = await request('/wallets/external-transfers', {
    token: tokenA,
    method: 'POST',
    body: {
      fromWalletId: walletA.id,
      bankName: 'Vietcombank',
      bankBin: '970436',
      accountNumber: '0123456789',
      accountName: 'NGUYEN VAN A',
      amount: 1000,
      note: 'Legacy transfer must stay disabled'
    }
  });
  assert.equal(externalTransfer.response.status, 410);

  const invalidExternalAccount = await request('/wallets/external-transfers', {
    token: tokenA,
    method: 'POST',
    body: {
      fromWalletId: walletA.id,
      bankName: 'Vietcombank',
      bankBin: '970436',
      accountNumber: 'not-an-account',
      accountName: 'NGUYEN VAN A',
      amount: 10
    }
  });
  assert.equal(invalidExternalAccount.response.status, 410);

  const unavailableBanks = await request('/payments/banks', { token: tokenA });
  assert.equal(unavailableBanks.response.status, 503);
  const unavailableTransfer = await request('/payments/transfers', {
    token: tokenA,
    method: 'POST',
    headers: { 'Idempotency-Key': `test-${suffix}-disabled` },
    body: {
      fromWalletId: walletA.id,
      bankCode: 'NOT-CONFIGURED',
      accountNumber: '0123456789',
      recipientName: 'NGUYEN VAN A',
      amount: 1000
    }
  });
  assert.equal(unavailableTransfer.response.status, 503);
  const balanceAfterUnavailableTransfer = await request('/wallets', { token: tokenA });
  assert.equal(Number(balanceAfterUnavailableTransfer.data.find((wallet) => wallet.id === walletA.id).balance), 1000);

  const walletTopUp = await request(`/wallets/${walletA.id}/adjustments`, {
    token: tokenA,
    method: 'POST',
    body: { type: 'income', amount: 125, note: 'Nạp tiền vào ví' }
  });
  assert.equal(walletTopUp.response.status, 201);
  assert.equal(walletTopUp.data.type, 'income');
  const balanceAfterTopUp = await request('/wallets', { token: tokenA });
  assert.equal(Number(balanceAfterTopUp.data.find((wallet) => wallet.id === walletA.id).balance), 1125);

  const logout = await request('/auth/logout', { token: tokenA, method: 'POST' });
  assert.equal(logout.response.status, 204);
  const revokedAccess = await request('/dashboard', { token: tokenA });
  assert.equal(revokedAccess.response.status, 401);
});