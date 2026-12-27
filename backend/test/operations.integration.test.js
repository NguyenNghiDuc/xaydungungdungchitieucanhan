import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { dayInVietnam } from '../src/services/site.js';

test('Daily activity rolls over at midnight in Vietnam', () => {
  assert.equal(dayInVietnam(new Date('2028-02-29T16:59:59.999Z')).toISOString().slice(0, 10), '2028-02-29');
  assert.equal(dayInVietnam(new Date('2028-02-29T17:00:00.000Z')).toISOString().slice(0, 10), '2028-03-01');
});

test('Admin operations, assignment scope, audience, unique activity and maintenance recovery', async (t) => {
  const url = process.env.TEST_API_URL || 'http://localhost:4000/api';
  const key = 'site.controls';
  const original = await prisma.systemSetting.findUnique({ where: { key } });
  const emails = [];
  const title = 'Test ' + randomUUID();
  let adminId;
  t.after(async () => {
    if (original) await prisma.systemSetting.update({ where: { key }, data: { value: original.value } });
    else await prisma.systemSetting.deleteMany({ where: { key } });
    if (adminId) await prisma.auditLog.deleteMany({ where: { actorUserId: adminId } });
    await prisma.notification.deleteMany({ where: { title } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });
  const request =
    (token) =>
    async (method, path, body, status = 200) => {
      const res = await fetch(url + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
        body: body && JSON.stringify(body)
      });
      const data = await res.json();
      assert.equal(res.status, status, method + ' ' + path + ' ' + (data?.message || ''));
      return data;
    };
  const guest = request(null);
  async function register(role, status = 'active') {
    const email = randomUUID() + '@example.test';
    emails.push(email);
    const data = await guest(
      'POST',
      '/auth/register',
      { name: 'Test ' + role, email, password: randomUUID() },
      201
    );
    const user = await prisma.user.update({
      where: { email },
      data: { role, status, emailVerifiedAt: new Date() }
    });
    return { id: user.id, api: request(data.accessToken) };
  }
  const admin = await register('admin');
  adminId = admin.id;
  const owner = await register('user');
  const agent = await register('support');
  const colleague = await register('operator');
  const locked = await register('support', 'locked');
  const api = admin.api;
  await owner.api('GET', '/admin/controls', null, 403);
  await agent.api('GET', '/admin/activity', null, 403);
  await colleague.api('GET', '/admin/support-team', null, 403);
  await api('GET', '/admin/activity?days=3', null, 400);
  const before = await api('GET', '/admin/activity?days=7');
  await Promise.all([owner.api('GET', '/dashboard'), owner.api('GET', '/wallets')]);
  const after = await api('GET', '/admin/activity?days=7');
  assert.equal(after.series.length, 7);
  assert.equal(after.series.at(-1).users, before.series.at(-1).users);
  assert.equal(after.unique, before.unique);
  assert.equal(await prisma.userActivityDay.count({ where: { userId: owner.id } }), 1);
  const ticket = await owner.api('POST', '/tickets', { subject: 'Kiểm tra phân công', text: 'Nội dung' }, 201);
  const thread = '/tickets/' + ticket.id;
  const assignment = '/admin' + thread + '/assignment';
  const assign = (assigneeId, expectedAssigneeId = null, status = 200) =>
    api('PATCH', assignment, { assigneeId, expectedAssigneeId }, status);
  await agent.api('PATCH', assignment, { assigneeId: agent.id, expectedAssigneeId: null }, 403);
  await assign(locked.id, null, 400);
  await assign(owner.id, null, 400);
  await assign(agent.id);
  await assign(colleague.id, null, 409);
  const team = await api('GET', '/admin/support-team');
  assert.equal(team.staff.find((s) => s.id === agent.id).workload, 1);
  assert.ok(!team.staff.some((s) => s.id === locked.id));
  assert.equal((await agent.api('GET', '/tickets?inbox=assigned')).items[0].id, ticket.id);
  await colleague.api('GET', thread, null, 404);
  await colleague.api('PATCH', thread, { text: 'abc' }, 404);
  assert.equal((await owner.api('GET', thread)).assigneeId, undefined);
  await agent.api('PATCH', thread, { text: 'Đã tiếp nhận' });
  await assign(colleague.id, agent.id);
  await agent.api('GET', thread, null, 404);
  await api('PATCH', '/admin/users/' + colleague.id + '/role', { role: 'user' });
  assert.equal((await api('GET', thread)).assigneeId, null);
  await assign(agent.id);
  const preview = await api('GET', '/admin/notifications/preview?audience=support');
  const message = { title, body: 'Thông báo nhóm', audience: 'support', expectedCount: preview.recipients };
  await api('POST', '/admin/notifications', { ...message, expectedCount: preview.recipients + 1 }, 409);
  await api('POST', '/admin/notifications', { ...message, audience: 'invalid' }, 400);
  const dispatched = await api('POST', '/admin/notifications', message, 201);
  assert.equal(dispatched.recipients, preview.recipients);
  const notifications = await prisma.notification.findMany({ where: { broadcastId: dispatched.broadcastId } });
  assert.ok(notifications.some((n) => n.userId === agent.id));
  assert.ok(!notifications.some((n) => [owner.id, locked.id, admin.id].includes(n.userId)));
  const history = await api('GET', '/admin/notifications?search=' + encodeURIComponent(title));
  assert.equal(history.items[0].audience, 'support');
  await api('PATCH', '/admin/users/' + agent.id + '/status', { status: 'locked' });
  assert.equal((await api('GET', thread)).assigneeId, null);
  const { settings } = await api('GET', '/admin/controls');
  const save = (changes, status) => api('PUT', '/admin/controls', { ...settings, ...changes }, status);
  await save({ disabled: ['unknown'] }, 400);
  await save({ maintenance: true, until: '2001-01-01T00:00:00Z' }, 400);
  const off = await save({
    disabled: ['ai', 'goals', 'offline', 'cards', 'support', 'wallets', 'categories', 'transfers']
  });
  await save({ disabled: [] }, 409);
  assert.ok((await guest('GET', '/site')).disabledPages.includes('/challenges'));
  for (const path of ['/goals', '/advanced/challenges', '/AI/status', '/money/cards', '/tickets']) {
    assert.equal((await owner.api('GET', path, null, 403)).code, 'FEATURE_DISABLED');
  }
  await owner.api('POST', '/transactions', { draftId: randomUUID() }, 403);
  await owner.api('GET', '/wallets');
  await owner.api('GET', '/categories');
  await owner.api('POST', '/wallets', { name: 'Ví tạm' }, 403);
  await owner.api('POST', '/categories', { name: 'Mục tạm' }, 403);
  await owner.api('GET', '/wallets/transfers', null, 403);
  const maintenance = await save({ revision: off.settings.revision, maintenance: true, message: 'Đang cập nhật' });
  assert.equal((await guest('GET', '/site')).message, 'Đang cập nhật');
  assert.equal((await owner.api('GET', '/dashboard', null, 503)).code, 'MAINTENANCE');
  await owner.api('POST', '/wallets', { name: 'Test' }, 503);
  await guest('GET', '/health');
  await api('GET', '/admin/controls');
  await api('GET', '/admin/dashboard');
  await save({ revision: maintenance.settings.revision, maintenance: false, disabled: [] });
  await owner.api('GET', '/dashboard');
  await owner.api('GET', '/goals');
  assert.ok(
    (await prisma.auditLog.count({ where: { actorUserId: admin.id, action: 'site.controls.update' } })) >= 3
  );
});
