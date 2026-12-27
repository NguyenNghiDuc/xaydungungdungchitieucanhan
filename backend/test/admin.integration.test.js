import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const api = process.env.TEST_API_URL || 'http://localhost:4000/api';
const suffix = `admin-${Date.now()}-${Math.random().toString(16).slice(2)}`;
const emails = ['a', 'b', 'user'].map((label) => `safespend-${label}-${suffix}@example.test`);
const password = 'admin-integration-strong-password';

async function request(path, { token, method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = response.status === 204 ? null : await response.json();
  return { response, data };
}

after(async () => {
  // Broadcast notifications are global, so remove this test's records before
  // another integration file checks per-user notification isolation.
  await prisma.notification.deleteMany({ where: { title: 'Admin integration broadcast' } });
  await prisma.defaultCategory.deleteMany({ where: { name: { startsWith: `Admin test ${suffix}` } } });
  await prisma.user.deleteMany({ where: { email: { in: emails } } });
  await prisma.$disconnect();
});

test('Admin API permissions, audit consistency and concurrent admin protection', async () => {
  const created = [];
  for (let i = 0; i < emails.length; i += 1) {
    const result = await request('/auth/register', { method: 'POST', body: { name: `Admin integration ${i}`, email: emails[i], password } });
    assert.equal(result.response.status, 201);
    created.push(result.data);
  }
  const [adminA, adminB, normalUser] = created.map((item) => item.user.id);
  await prisma.user.updateMany({ where: { id: { in: [adminA, adminB] } }, data: { role: 'admin' } });
  await prisma.user.updateMany({ where: { id: { in: [adminA, adminB, normalUser] } }, data: { emailVerifiedAt: new Date() } });
  const [tokenA, tokenB, userToken] = created.map((item) => item.token);

  assert.equal((await request('/admin/dashboard')).response.status, 401);
  assert.equal((await request('/admin/dashboard', { token: userToken })).response.status, 403);
  const dashboard = await request('/admin/dashboard', { token: tokenA });
  assert.equal(dashboard.response.status, 200);
  assert.ok(dashboard.response.headers.has('ratelimit'), 'Admin API should expose rate-limit headers');
  assert.ok(Array.isArray(dashboard.data.recentUsers));
  assert.ok(Array.isArray(dashboard.data.recentActivity));
  assert.ok(dashboard.data.admins >= 2);

  assert.equal((await request('/admin/backups', { token: userToken })).response.status, 403);
  const backups = await request('/admin/backups', { token: tokenA });
  assert.equal(backups.response.status, 200);
  assert.ok(Array.isArray(backups.data.items));
  assert.ok(backups.data.items.every((item) => typeof item.name === 'string' && Number.isInteger(item.sizeBytes) && item.sizeBytes >= 0));
  assert.equal((await request('/admin/backups/safespend-20261222T120000Z-ab12cd34.sql/restore', { token: userToken, method: 'POST', body: { confirmation: 'RESTORE safespend-20261222T120000Z-ab12cd34.sql' } })).response.status, 403);
  assert.equal((await request('/admin/backups/not-a-backup.sql/restore', { token: tokenA, method: 'POST', body: { confirmation: 'RESTORE not-a-backup.sql' } })).response.status, 400);
  assert.equal((await request('/admin/backups/safespend-20261222T120000Z-ab12cd34.sql/restore', { token: tokenA, method: 'POST', body: { confirmation: 'wrong confirmation' } })).response.status, 400);

  assert.equal((await request('/admin/roles', { token: userToken })).response.status, 403);
  const roleOverview = await request('/admin/roles', { token: tokenA });
  assert.equal(roleOverview.response.status, 200);
  assert.equal(roleOverview.data.permissionModel, 'role-based');
  assert.equal(roleOverview.data.customRolesSupported, false);
  assert.equal(roleOverview.data.activeAdmins, 2);
  assert.deepEqual(roleOverview.data.roles.map((role) => role.key), ['user', 'admin', 'operator', 'support']);
  assert.ok(roleOverview.data.roles.every((role) => Number.isInteger(role.count) && role.count >= 0 && typeof role.description === 'string'));
  assert.equal((await request('/admin/users/' + normalUser + '/role', { token: tokenA, method: 'PATCH', body: { role: 'owner' } })).response.status, 400);
  assert.equal((await request('/admin/users/' + normalUser + '/role', { token: tokenA, method: 'PATCH', body: { role: 'admin', extra: true } })).response.status, 400);

  const list = await request('/admin/users?search=Admin%20integration&limit=10', { token: tokenA });
  assert.equal(list.response.status, 200);
  assert.equal(list.data.total, 3);
  const firstPage = await request('/admin/users?search=Admin%20integration&limit=2&page=1', { token: tokenA });
  const secondPage = await request('/admin/users?search=Admin%20integration&limit=2&page=2', { token: tokenA });
  assert.equal(firstPage.response.status, 200);
  assert.equal(firstPage.data.items.length, 2);
  assert.equal(firstPage.data.totalPages, 2);
  assert.equal(secondPage.response.status, 200);
  assert.equal(secondPage.data.items.length, 1);
  assert.equal(secondPage.data.total, 3);
  const activeUsers = await request('/admin/users?search=' + encodeURIComponent(emails[2]) + '&status=active&role=user', { token: tokenA });
  assert.equal(activeUsers.response.status, 200);
  assert.equal(activeUsers.data.total, 1);
  assert.equal(activeUsers.data.items[0].id, normalUser);
  const adminUsers = await request('/admin/users?role=admin&limit=10', { token: tokenA });
  assert.equal(adminUsers.response.status, 200);
  assert.ok(adminUsers.data.items.some((item) => item.id === adminA));
  assert.ok(adminUsers.data.items.some((item) => item.id === adminB));
  assert.equal((await request('/admin/users?page=0', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/users?status=unknown', { token: tokenA })).response.status, 400);
  const detail = await request(`/admin/users/${normalUser}`, { token: tokenA });
  assert.equal(detail.response.status, 200);
  assert.equal(detail.data.email, emails[2]);

  assert.equal((await request(`/admin/users/${adminA}/status`, { token: tokenA, method: 'PATCH', body: { status: 'locked' } })).response.status, 400);
  assert.equal((await request(`/admin/users/${adminA}/role`, { token: tokenA, method: 'PATCH', body: { role: 'user' } })).response.status, 400);

  const locked = await request(`/admin/users/${normalUser}/status`, { token: tokenA, method: 'PATCH', body: { status: 'locked' } });
  assert.equal(locked.response.status, 200);
  assert.equal(locked.data.status, 'locked');
  const lockedFilter = await request('/admin/users?search=' + encodeURIComponent(emails[2]) + '&status=locked&role=user', { token: tokenA });
  assert.equal(lockedFilter.response.status, 200);
  assert.equal(lockedFilter.data.total, 1);
  assert.equal(lockedFilter.data.items[0].status, 'locked');
  assert.equal(await prisma.authSession.count({ where: { userId: normalUser, revokedAt: null } }), 0);
  assert.equal((await request('/dashboard', { token: userToken })).response.status, 401);
  const unlocked = await request(`/admin/users/${normalUser}/status`, { token: tokenA, method: 'PATCH', body: { status: 'active' } });
  assert.equal(unlocked.response.status, 200);

  const relogin = await request('/auth/login', { method: 'POST', body: { email: emails[2], password } });
  assert.equal(relogin.response.status, 200);
  const sessionsBeforeRevoke = await request('/admin/sessions?search=' + encodeURIComponent(emails[2]), { token: tokenA });
  const activeSession = sessionsBeforeRevoke.data.items.find((item) => !item.revokedAt && new Date(item.expiresAt) > new Date());
  assert.ok(activeSession, 'Expected a live session to revoke');
  const revokedSession = await request('/admin/sessions/' + activeSession.id + '/revoke', { token: tokenA, method: 'POST' });
  assert.equal(revokedSession.response.status, 200);
  assert.equal(revokedSession.data.revoked, true);
  assert.ok(await prisma.authSession.findFirst({ where: { id: activeSession.id, revokedAt: { not: null } } }));
  const revokedFilter = await request('/admin/sessions?search=' + encodeURIComponent(emails[2]) + '&status=revoked', { token: tokenA });
  assert.equal(revokedFilter.response.status, 200);
  assert.ok(revokedFilter.data.items.some((item) => item.id === activeSession.id && item.revokedAt));
  const activeFilter = await request('/admin/sessions?search=' + encodeURIComponent(emails[2]) + '&status=active', { token: tokenA });
  assert.equal(activeFilter.response.status, 200);
  assert.ok(activeFilter.data.items.every((item) => !item.revokedAt && new Date(item.expiresAt) > new Date() && item.user.status === 'active'));
  const revokeAgain = await request('/admin/sessions/' + activeSession.id + '/revoke', { token: tokenA, method: 'POST' });
  assert.equal(revokeAgain.response.status, 200);
  assert.equal(revokeAgain.data.revoked, false);
  const missingSession = await request('/admin/sessions/non-existent-session-id/revoke', { token: tokenA, method: 'POST' });
  assert.equal(missingSession.response.status, 404);

  // The earlier session-revocation checks revoke the relogin token; use a fresh
  // session here so this assertion tests role demotion rather than revocation.
  const roleCheckLogin = await request('/auth/login', { method: 'POST', body: { email: emails[2], password } });
  assert.equal(roleCheckLogin.response.status, 200);
  assert.equal((await request(`/admin/users/${normalUser}/role`, { token: tokenA, method: 'PATCH', body: { role: 'admin' } })).response.status, 200);
  const promotedFilter = await request('/admin/users?search=' + encodeURIComponent(emails[2]) + '&role=admin&status=active', { token: tokenA });
  assert.equal(promotedFilter.response.status, 200);
  assert.equal(promotedFilter.data.total, 1);
  assert.equal(promotedFilter.data.items[0].id, normalUser);
  assert.equal((await request(`/admin/users/${normalUser}/role`, { token: tokenA, method: 'PATCH', body: { role: 'user' } })).response.status, 200);
  // Authorization must use the current database role, not a stale JWT claim or frontend state.
  assert.equal((await request('/admin/dashboard', { token: roleCheckLogin.data.token })).response.status, 403);
  assert.equal((await request('/dashboard', { token: roleCheckLogin.data.token })).response.status, 200);

  const categoryName = `Admin test ${suffix}`;
  const category = await request('/admin/default-categories', { token: tokenA, method: 'POST', body: { name: categoryName, type: 'expense', icon: 'test', color: '#123456' } });
  assert.equal(category.response.status, 201);
  const changed = await request(`/admin/default-categories/${category.data.id}`, { token: tokenA, method: 'PUT', body: { name: `${categoryName} updated`, isActive: false } });
  assert.equal(changed.response.status, 200);
  assert.equal(changed.data.isActive, false);
  assert.equal((await request(`/admin/default-categories/${category.data.id}`, { token: tokenA, method: 'DELETE' })).response.status, 204);

  const settings = await request('/admin/settings', { token: tokenA });
  assert.equal(settings.response.status, 200);
  assert.ok(['environment', 'database', 'unconfigured'].includes(settings.data.aiModelSource));
  assert.equal(typeof settings.data.aiModelEditable, 'boolean');
  assert.equal(typeof settings.data.aiUrl, 'string');
  assert.equal((await request('/admin/settings', { token: tokenA, method: 'PUT', body: { aiModel: '   ' } })).response.status, 400);
  assert.equal((await request('/admin/settings', { token: tokenA, method: 'PUT', body: { aiModel: 'x'.repeat(101) } })).response.status, 400);
  assert.equal((await request('/admin/settings', { token: tokenA, method: 'PUT', body: { aiModel: 'valid-model', unexpected: true } })).response.status, 400);
  if (settings.data.aiModelEditable) {
    const saved = await request('/admin/settings', { token: tokenA, method: 'PUT', body: { aiModel: 'admin-integration-model' } });
    assert.equal(saved.response.status, 200);
    assert.equal(saved.data.aiModel, 'admin-integration-model');
  } else {
    const rejected = await request('/admin/settings', { token: tokenA, method: 'PUT', body: { aiModel: 'admin-integration-model' } });
    assert.equal(rejected.response.status, 409);
    assert.equal(rejected.data.code, 'OLLAMA_MODEL_ENV_MANAGED');
  }

  const settingsHistory = await request('/admin/settings/history?limit=100', { token: tokenA });
  assert.equal(settingsHistory.response.status, 200);
  assert.ok(Array.isArray(settingsHistory.data.items));
  assert.ok(settingsHistory.data.items.some((item) => item.targetType === 'DefaultCategory' && item.action === 'category.default.create'));
  if (settings.data.aiModelEditable) {
    assert.ok(settingsHistory.data.items.some((item) => item.targetType === 'SystemSetting' && item.action === 'system.ai-model.update'));
  }
  const searchedSettingsHistory = await request('/admin/settings/history?search=' + encodeURIComponent(emails[0]), { token: tokenA });
  assert.equal(searchedSettingsHistory.response.status, 200);
  assert.ok(searchedSettingsHistory.data.items.length > 0);
  assert.ok(searchedSettingsHistory.data.items.every((item) => item.actor?.email === emails[0]));
  const settingsHistoryPage = await request('/admin/settings/history?page=1&limit=2', { token: tokenA });
  assert.equal(settingsHistoryPage.response.status, 200);
  assert.equal(settingsHistoryPage.data.page, 1);
  assert.equal(settingsHistoryPage.data.limit, 2);
  assert.ok(settingsHistoryPage.data.items.length <= 2);
  assert.ok(settingsHistoryPage.data.total >= settingsHistoryPage.data.items.length);
  assert.equal((await request('/admin/settings/history?page=0', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/settings/history?limit=101', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/settings/history?search=' + 'x'.repeat(101), { token: tokenA })).response.status, 400);

  const broadcast = await request('/admin/notifications', { token: tokenA, method: 'POST', body: { title: 'Admin integration broadcast', body: 'Broadcast test message' } });
  assert.equal(broadcast.response.status, 201);
  assert.ok(broadcast.data.recipients >= 3);
  assert.ok(await prisma.notification.findFirst({ where: { userId: normalUser, title: 'Admin integration broadcast' } }));
  await prisma.notification.updateMany({
    where: { userId: normalUser, kind: 'system', title: 'Admin integration broadcast', body: 'Broadcast test message' },
    data: { readAt: new Date() }
  });
  assert.equal((await request('/admin/notifications', { token: tokenA, method: 'POST', body: { title: '   ', body: 'Invalid title' } })).response.status, 400);
  assert.equal((await request('/admin/notifications', { token: tokenA, method: 'POST', body: { title: 'Invalid extra field', body: 'Test', unexpected: true } })).response.status, 400);
  const notificationHistory = await request('/admin/notifications?search=Admin%20integration%20broadcast', { token: tokenA });
  assert.equal(notificationHistory.response.status, 200);
  const broadcastHistory = notificationHistory.data.items.find((item) => item.title === 'Admin integration broadcast');
  assert.ok(broadcastHistory);
  assert.equal(broadcastHistory.recipients, broadcast.data.recipients);
  assert.equal(broadcastHistory.read, 1);
  assert.equal(broadcastHistory.unread, broadcast.data.recipients - 1);
  assert.equal(broadcastHistory.read + broadcastHistory.unread, broadcastHistory.recipients);
  const noMatchNotifications = await request('/admin/notifications?search=' + encodeURIComponent('no-match-' + suffix), { token: tokenA });
  assert.equal(noMatchNotifications.response.status, 200);
  assert.equal(noMatchNotifications.data.total, 0);
  assert.deepEqual(noMatchNotifications.data.items, []);
  const notificationPage = await request('/admin/notifications?page=1&limit=1', { token: tokenA });
  assert.equal(notificationPage.response.status, 200);
  assert.equal(notificationPage.data.page, 1);
  assert.equal(notificationPage.data.limit, 1);
  assert.ok(notificationPage.data.items.length <= 1);
  assert.ok(notificationPage.data.total >= 1);
  assert.equal((await request('/admin/notifications?page=0', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/notifications?limit=101', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/notifications?search=' + 'x'.repeat(101), { token: tokenA })).response.status, 400);
  const adminSessions = await request('/admin/sessions?search=' + encodeURIComponent(emails[2]), { token: tokenA });
  assert.equal(adminSessions.response.status, 200);
  assert.ok(adminSessions.data.items.length >= 1);
  assert.ok(adminSessions.data.items.every((item) => item.user.email === emails[2]));
  const adminTransactions = await request('/admin/transactions?limit=2&page=1', { token: tokenA });
  assert.equal(adminTransactions.response.status, 200);
  assert.ok(Array.isArray(adminTransactions.data.items));
  assert.equal(adminTransactions.data.page, 1);
  assert.equal(adminTransactions.data.limit, 2);
  assert.equal(typeof adminTransactions.data.total, 'number');
  assert.equal(typeof adminTransactions.data.totalPages, 'number');
  assert.ok(adminTransactions.data.items.length <= 2);
  const searchedTransactions = await request('/admin/transactions?search=' + encodeURIComponent('no-match-' + suffix), { token: tokenA });
  assert.equal(searchedTransactions.response.status, 200);
  assert.equal(searchedTransactions.data.total, 0);
  assert.deepEqual(searchedTransactions.data.items, []);
  assert.equal((await request('/admin/transactions?page=0', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/transactions?limit=101', { token: tokenA })).response.status, 400);
  const walletSearch = await request('/admin/wallets?search=' + encodeURIComponent(emails[2]), { token: tokenA });
  assert.equal(walletSearch.response.status, 200);
  assert.equal(walletSearch.data.total, 1);
  assert.equal(walletSearch.data.items.length, 1);
  assert.equal(walletSearch.data.items[0].user.email, emails[2]);
  assert.equal(walletSearch.data.items[0].name, 'Ví chính');
  assert.equal(Number(walletSearch.data.items[0].balance), 0);
  const walletPage = await request('/admin/wallets?search=' + encodeURIComponent(emails[2]) + '&page=1&limit=1', { token: tokenA });
  assert.equal(walletPage.response.status, 200);
  assert.equal(walletPage.data.page, 1);
  assert.equal(walletPage.data.limit, 1);
  assert.equal(walletPage.data.totalPages, 1);
  assert.equal((await request('/admin/wallets?page=0', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/wallets?limit=101', { token: tokenA })).response.status, 400);
  const walletNoMatch = await request('/admin/wallets?search=' + encodeURIComponent('no-match-' + suffix), { token: tokenA });
  assert.equal(walletNoMatch.response.status, 200);
  assert.equal(walletNoMatch.data.total, 0);
  assert.deepEqual(walletNoMatch.data.items, []);
  const budgetList = await request('/admin/budgets?limit=2&page=1', { token: tokenA });
  assert.equal(budgetList.response.status, 200);
  assert.ok(Array.isArray(budgetList.data.items));
  assert.equal(budgetList.data.page, 1);
  assert.equal(budgetList.data.limit, 2);
  assert.equal(typeof budgetList.data.total, 'number');
  assert.equal(typeof budgetList.data.totalPages, 'number');
  assert.ok(budgetList.data.items.length <= 2);
  for (const budget of budgetList.data.items) {
    assert.ok(budget.user?.email);
    assert.ok(budget.category?.name);
    assert.ok(Number.isFinite(Number(budget.amount)));
  }
  assert.equal((await request('/admin/budgets?page=0', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/budgets?limit=101', { token: tokenA })).response.status, 400);
  const budgetNoMatch = await request('/admin/budgets?search=' + encodeURIComponent('no-match-' + suffix), { token: tokenA });
  assert.equal(budgetNoMatch.response.status, 200);
  assert.equal(budgetNoMatch.data.total, 0);
  assert.deepEqual(budgetNoMatch.data.items, []);
  const adminReports = await request('/admin/reports', { token: tokenA });
  assert.equal(adminReports.response.status, 200);
  for (const field of ['users', 'transactions', 'wallets', 'budgets']) {
    assert.equal(typeof adminReports.data[field], 'number');
    assert.ok(Number.isFinite(adminReports.data[field]));
  }
  for (const field of ['income', 'expense']) {
    assert.ok(Number.isFinite(adminReports.data[field].amount));
    assert.equal(typeof adminReports.data[field].count, 'number');
  }
  assert.equal(adminReports.data.net, adminReports.data.income.amount - adminReports.data.expense.amount);
  assert.equal((await request('/admin/reports?from=invalid-date', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/reports?from=2026-12-20&to=2026-12-19', { token: tokenA })).response.status, 400);
  const futureReport = await request('/admin/reports?from=2099-01-01&to=2099-01-31', { token: tokenA });
  assert.equal(futureReport.response.status, 200);
  assert.equal(futureReport.data.transactions, 0);
  assert.equal(futureReport.data.income.amount, 0);
  assert.equal(futureReport.data.expense.amount, 0);
  const endOfDayWallet = await prisma.wallet.create({ data: { userId: adminA, name: 'Admin date filter test wallet', type: 'cash', balance: 0, currency: 'VND' } });
  await prisma.transaction.create({ data: { userId: adminA, walletId: endOfDayWallet.id, type: 'expense', amount: 77, date: new Date('2025-05-20T18:30:00.000Z'), note: 'End-of-day date filter regression' } });
  const inclusiveEndDate = await request('/admin/reports?from=2025-05-20&to=2025-05-20', { token: tokenA });
  assert.equal(inclusiveEndDate.response.status, 200);
  assert.ok(inclusiveEndDate.data.transactions >= 1, 'Date-only end filter should include transactions later on the selected day');
  assert.ok(inclusiveEndDate.data.expense.amount >= 77, 'Date-only end filter should include end-of-day expense amounts');
  const dashboardSeries = await request('/admin/dashboard/timeseries?days=7', { token: tokenA });
  assert.equal(dashboardSeries.response.status, 200);
  assert.equal(dashboardSeries.data.items.length, 7);
  assert.ok(dashboardSeries.data.items.every((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.date)));
  for (const item of dashboardSeries.data.items) {
    for (const field of ['newUsers', 'transactions', 'income', 'expense']) {
      assert.equal(typeof item[field], 'number', `Dashboard timeseries ${field} must be numeric`);
      assert.ok(Number.isFinite(item[field]), `Dashboard timeseries ${field} must be finite`);
    }
  }
  assert.equal((await request('/admin/dashboard/timeseries?days=6', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/dashboard/timeseries?days=366', { token: tokenA })).response.status, 400);
  const dashboardLongSeries = await request('/admin/dashboard/timeseries?days=365', { token: tokenA });
  assert.equal(dashboardLongSeries.response.status, 200);
  assert.equal(dashboardLongSeries.data.items.length, 365);
  const monitoring = await request('/admin/monitoring', { token: tokenA });
  assert.equal(monitoring.response.status, 200);
  assert.ok(['healthy', 'degraded'].includes(monitoring.data.services.api.status));
  assert.ok(['healthy', 'unavailable'].includes(monitoring.data.services.database.status));
  assert.ok(['healthy', 'degraded', 'unavailable'].includes(monitoring.data.services.ollama.status));
  assert.ok(Number.isFinite(Date.parse(monitoring.data.generatedAt)));
  assert.ok(Number.isFinite(monitoring.data.runtime.uptimeSeconds) && monitoring.data.runtime.uptimeSeconds >= 0);
  assert.ok(Number.isFinite(monitoring.data.runtime.memory.processRssBytes) && monitoring.data.runtime.memory.processRssBytes > 0);
  assert.ok(Number.isFinite(monitoring.data.runtime.memory.systemUsedPercent));
  assert.ok(Array.isArray(monitoring.data.runtime.cpu.loadAverage));
  assert.ok(Number.isFinite(monitoring.data.runtime.api.requests) && monitoring.data.runtime.api.requests >= 0);
  assert.ok(Number.isFinite(monitoring.data.runtime.api.errors5xx) && monitoring.data.runtime.api.errors5xx >= 0);
  assert.ok(Number.isFinite(monitoring.data.runtime.api.errorRatePercent) && monitoring.data.runtime.api.errorRatePercent >= 0 && monitoring.data.runtime.api.errorRatePercent <= 100);
  assert.ok(monitoring.data.runtime.api.averageLatencyMs === null || Number.isFinite(monitoring.data.runtime.api.averageLatencyMs));
  assert.ok(monitoring.data.runtime.api.p95LatencyMs === null || Number.isFinite(monitoring.data.runtime.api.p95LatencyMs));
  for (const key of ['users', 'activeUsers', 'lockedUsers', 'activeSessions', 'expiredSessions', 'transactions', 'wallets', 'openDebts', 'pendingRiskAlerts']) {
    assert.ok(Number.isInteger(monitoring.data[key]) && monitoring.data[key] >= 0, `Invalid monitoring count: ${key}`);
  }
  assert.ok(Array.isArray(monitoring.data.latestActivity));
  assert.ok(Array.isArray(monitoring.data.alerts));
  assert.ok(monitoring.data.alerts.every((alert) => ['warning', 'critical'].includes(alert.severity) && typeof alert.code === 'string' && typeof alert.message === 'string'));
  assert.equal(new Set(monitoring.data.alerts.map((alert) => alert.code)).size, monitoring.data.alerts.length);
  const csvWallet = await prisma.wallet.create({ data: { userId: adminA, name: 'CSV security test wallet', type: 'cash', balance: 0, currency: 'VND' } });
  await prisma.transaction.create({ data: { userId: adminA, walletId: csvWallet.id, type: 'expense', amount: 12, note: '=1+1', merchant: '@SUM(1,1)' } });
  const csvResponse = await fetch(api + '/admin/reports/export.csv', { headers: { Authorization: 'Bearer ' + tokenA } });
  assert.equal(csvResponse.status, 200);
  assert.ok((csvResponse.headers.get('content-type') || '').includes('text/csv'));
  const csvText = await csvResponse.text();
  assert.match(csvText, /Date,User,Email,Type,Amount/);
  assert.ok(csvText.includes("'=1+1"), 'CSV should neutralize formula-like notes');
  assert.ok(csvText.includes("'@SUM(1,1)"), 'CSV should neutralize formula-like merchant values');


  const audit = await request('/admin/audit-logs?limit=100', { token: tokenA });
  assert.equal(audit.response.status, 200);
  const actions = audit.data.items.map((item) => item.action);
  for (const action of ['user.lock', 'user.unlock', 'user.role.promote', 'user.role.demote', 'category.default.create', 'category.default.update', 'category.default.deactivate', 'notification.broadcast']) {
    assert.ok(actions.includes(action), `Missing audit event: ${action}`);
  }
  if (settings.data.aiModelEditable) assert.ok(actions.includes('system.ai-model.update'));

  const auditPage = await request('/admin/audit-logs?page=1&limit=2', { token: tokenA });
  assert.equal(auditPage.response.status, 200);
  assert.equal(auditPage.data.page, 1);
  assert.equal(auditPage.data.limit, 2);
  assert.ok(auditPage.data.items.length <= 2);
  assert.ok(auditPage.data.total >= auditPage.data.items.length);
  const actionFiltered = await request('/admin/audit-logs?action=user.lock', { token: tokenA });
  assert.equal(actionFiltered.response.status, 200);
  assert.ok(actionFiltered.data.items.length > 0);
  assert.ok(actionFiltered.data.items.every((item) => item.action.includes('user.lock')));
  assert.equal((await request('/admin/audit-logs?page=0', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/audit-logs?limit=101', { token: tokenA })).response.status, 400);
  assert.equal((await request('/admin/audit-logs?action=' + 'x'.repeat(121), { token: tokenA })).response.status, 400);

  const actorFiltered = await request(`/admin/audit-logs?limit=100&actor=${encodeURIComponent(emails[0])}`, { token: tokenA });
  assert.equal(actorFiltered.response.status, 200);
  assert.ok(actorFiltered.data.items.length > 0);
  assert.ok(actorFiltered.data.items.every((item) => item.actor?.email === emails[0]));
  const targetFiltered = await request(`/admin/audit-logs?limit=100&targetType=User&targetId=${normalUser}`, { token: tokenA });
  assert.equal(targetFiltered.response.status, 200);
  assert.ok(targetFiltered.data.items.length >= 2);
  assert.ok(targetFiltered.data.items.every((item) => item.targetType === 'User' && item.targetId === normalUser));
  const invalidRange = await request('/admin/audit-logs?from=2026-12-22T12:00:00.000Z&to=2026-12-21T12:00:00.000Z', { token: tokenA });
  assert.equal(invalidRange.response.status, 400);

  const concurrent = await Promise.all([
    request(`/admin/users/${adminB}/status`, { token: tokenA, method: 'PATCH', body: { status: 'locked' } }),
    request(`/admin/users/${adminA}/status`, { token: tokenB, method: 'PATCH', body: { status: 'locked' } })
  ]);
  assert.ok(concurrent.every((item) => [200, 409].includes(item.response.status)));
  assert.ok(concurrent.some((item) => item.response.status === 200));
  const remaining = await prisma.user.count({ where: { role: 'admin', status: 'active', id: { in: [adminA, adminB] } } });
  assert.equal(remaining, 1);
});
