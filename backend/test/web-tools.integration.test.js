import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { OAuth2Client } from 'google-auth-library';
import nodemailer from 'nodemailer';
import { prisma } from '../src/config/prisma.js';

const origin = 'http://localhost:5173';

test('Web tools use verified sessions, ownership, invitations and staff roles', async t => {
  process.env.CORS_ORIGIN = origin;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = randomUUID();
  process.env.MAIL_HOST = 'mock.example.test';
  process.env.GOOGLE_CLIENT_ID = randomUUID();
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async () => {} }));
  const { default: app } = await import('../src/app.js');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const emails = ['owner', 'member', 'staff'].map(role => role + randomUUID() + '@gmail.com');
  t.after(async () => {
    server.close();
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });
  const api = async (token, method, path, body, status = 200, cookie = '') => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method, headers: { Origin: origin, 'X-SafeSpend-Client': 'web', 'Content-Type': 'application/json',
        ...(token && { Authorization: 'Bearer ' + token }), ...(cookie && { Cookie: cookie }) },
      body: body && JSON.stringify(body)
    });
    assert.equal(response.status, status, method + ' ' + path);
    if (status === 204) return;
    const result = await response.json();
    if (path === '/auth/google/nonce') return { ...result, cookie: response.headers.get('set-cookie').split(';')[0] };
    return result;
  };

  let identity;
  t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async ({ audience, idToken }) => {
    assert.equal(audience, process.env.GOOGLE_CLIENT_ID);
    assert.equal(idToken, 'mock-id-token');
    return { getPayload: () => identity };
  });
  const google = async (claims, status, token) => {
    const { nonce, cookie } = await api(null, 'POST', '/auth/google/nonce', {});
    identity = { nonce, email_verified: true, ...claims };
    return api(token, 'POST', token ? '/auth/google/link' : '/auth/google', { credential: 'mock-id-token' }, status, cookie);
  };
  const claims = { name: 'Owner', sub: randomUUID(), email: emails[0] };
  await google({ ...claims, nonce: 'mismatch' }, 401);
  await google({ ...claims, email_verified: false }, 401);
  const login = await google(claims, 200);
  assert.equal(login.refreshToken, undefined);
  assert.equal(login.user.googleLinked, true);
  assert.ok(login.user.emailVerifiedAt);
  const owner = login.accessToken;
  const register = async email => {
    const session = await api(null, 'POST', '/auth/register', { name: 'Tester', email, password: randomUUID() }, 201);
    await prisma.user.update({ where: { email }, data: { emailVerifiedAt: new Date() } });
    return session.accessToken;
  };
  const member = await register(emails[1]);
  const staff = await register(emails[2]);
  const existing = { sub: randomUUID(), email: emails[1] };
  await google(existing, 409);
  await google(existing, 200, member);
  await prisma.user.update({ where: { email: emails[1] }, data: { twoFactorEnabled: true } });
  const challenged = await google(existing, 200);
  assert.ok(challenged.requiresTwoFactor);
  assert.equal(challenged.accessToken, undefined);

  const [wallet] = await api(owner, 'GET', '/wallets');
  const balance = async () => Number((await prisma.wallet.findUnique({ where: { id: wallet.id } })).balance);
  const transaction = (type, amount) => api(owner, 'POST', '/transactions', { walletId: wallet.id, type, amount, note: 'Test', riskAcknowledged: true }, 201);
  const income = await transaction('income', 90000);
  const expense = await transaction('expense', 30000);
  await api(owner, 'DELETE', '/transactions/' + expense.id, null, 204);
  assert.equal(await balance(), 90000);
  assert.equal((await api(member, 'GET', '/trash')).length, 0);
  const restore = '/trash/' + expense.id + '/restore';
  await api(member, 'POST', restore, {}, 404);
  await api(owner, 'DELETE', '/transactions/' + income.id, null, 204);
  await api(owner, 'POST', restore, {}, 409);
  assert.equal(await balance(), 0);
  await api(owner, 'POST', '/trash/' + income.id + '/restore', {});
  await api(owner, 'POST', restore, {});
  await api(owner, 'POST', restore, {}, 404);
  assert.equal(await balance(), 60000);
  await api(owner, 'DELETE', '/transactions/' + expense.id, null, 204);
  await prisma.deletedTransaction.update({ where: { id: expense.id }, data: { expiresAt: new Date(0) } });
  await api(owner, 'POST', restore, {}, 404);

  const group = await api(owner, 'POST', '/expense-groups', { name: 'Nhà', members: ['Đức', 'An'] }, 201);
  const url = '/expense-groups/' + group.id;
  const seat = group.members.find(m => m.name === 'An');
  const invite = url + '/members/' + seat.id;
  await api(owner, 'PUT', invite, { email: emails[1] }, 204);
  assert.equal((await api(member, 'GET', '/expense-groups')).length, 0);
  const payment = { type: 'income', amount: 25000, note: 'Góp' };
  await api(member, 'POST', url + '/entries', payment, 404);
  await api(member, 'PATCH', '/expense-groups/invitations/' + seat.id, { accepted: true }, 204);
  await api(member, 'POST', url + '/entries', payment, 201);
  await api(owner, 'POST', url + '/entries', { ...payment, type: 'expense', amount: 30000 }, 409);
  await api(owner, 'POST', url + '/entries', { ...payment, type: 'expense', amount: 20000 }, 201);
  assert.equal((await api(member, 'GET', '/expense-groups'))[0].balance, 5000);
  assert.equal(await balance(), 90000);
  await api(owner, 'PUT', invite, { email: null }, 204);
  await api(member, 'POST', url + '/entries', payment, 404);

  const bill = { title: 'Ăn trưa', paidById: seat.id, amount: 30000,
    shares: group.members.map(m => ({ memberId: m.id, amount: 15000 })) };
  await api(owner, 'POST', url + '/expenses', bill, 201);
  await api(member, 'DELETE', url, null, 404);
  assert.equal((await api(owner, 'GET', '/expense-groups'))[0].expenses.length, 1);
  await api(owner, 'DELETE', url, null, 204);

  const ticket = await api(owner, 'POST', '/tickets', { subject: 'Cần hỗ trợ', text: 'Test' }, 201);
  const thread = '/tickets/' + ticket.id;
  await api(member, 'GET', thread, null, 404);
  await api(member, 'GET', '/tickets?inbox=team', null, 403);
  const changeRole = role => prisma.user.update({ where: { email: emails[2] }, data: { role } });
  await changeRole('support');
  await api(staff, 'GET', '/tickets?inbox=team');
  await api(staff, 'PATCH', thread, { text: 'Phản hồi' });
  const replies = await api(owner, 'GET', thread);
  assert.equal(replies.messages.at(-1).fromStaff, true);
  assert.equal(replies.status, 'replied');
  await api(owner, 'PATCH', thread, { closed: true });
  await api(staff, 'PATCH', thread, { text: 'Đã đóng' }, 409);
  await api(owner, 'PATCH', thread, { closed: false });
  await api(staff, 'GET', '/admin/reports', null, 403);
  await changeRole('operator');
  await api(staff, 'GET', '/admin/reports');
  await api(staff, 'GET', '/admin/reports/export.csv', null, 403);
  await api(staff, 'GET', '/admin/users', null, 403);
  await changeRole('admin');
  await api(staff, 'PATCH', '/admin/users/' + login.user.id + '/role', { role: 'operator' });
  await api(owner, 'GET', '/admin/reports');
  await api(staff, 'PATCH', '/admin/users/' + login.user.id + '/role', { role: 'support' });
  await api(owner, 'GET', '/admin/reports', null, 403);
});
