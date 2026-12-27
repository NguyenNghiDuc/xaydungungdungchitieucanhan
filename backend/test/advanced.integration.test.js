import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { runAdvancedJobs, challengeStats, challengeDeadline } from '../src/services/advanced.js';
import { Prisma } from '@prisma/client';
import { runDueRecurringTransactions } from '../src/services/recurring.service.js';

test('Vietnamese challenge days include today and count distinct dates', () => {
  const start = new Date('2028-02-01T16:59:00Z');
  assert.equal(challengeDeadline(30, start).toISOString(), '2028-03-01T16:59:59.999Z');
  const result = challengeStats(
    {
      deadline: challengeDeadline(7, start),
      savedAmount: new Prisma.Decimal(500),
      targetAmount: 1000,
      contributions: [start, start, new Date('2028-02-01T17:00:00Z'), new Date('2028-02-03T00:00:00Z')].map(
        (createdAt) => ({ createdAt })
      )
    },
    start
  );
  assert.equal(result.daysLeft, 7);
  assert.equal(result.longest, 3);
  assert.equal(result.activeDays, 3);
  assert.ok(result.badges.includes('Nửa chặng đường'));
});

test('Rules, offline replay, rollover, family roles, subscriptions and challenges', async (t) => {
  const emails = [randomUUID() + '@example.test', randomUUID() + '@example.test'];
  t.after(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });
  const url = process.env.TEST_API_URL || 'http://localhost:4000/api';
  const client =
    (token) =>
    async (method, path, body, status = 200) => {
      const response = await fetch(url + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
        body: body ? JSON.stringify(body) : undefined
      });
      const data = response.status === 204 ? null : await response.json();
      assert.equal(response.status, status, method + ' ' + path + ' ' + (data?.message || ''));
      if (path.startsWith('/transactions?') && status === 200) assert.ok(response.headers.has('X-Total-Count'));
      return data;
    };
  const register = async (email) => {
    const data = await client()('POST', '/auth/register', { name: 'Tester', email, password: randomUUID() }, 201);
    await prisma.user.update({ where: { email }, data: { emailVerifiedAt: new Date() } });
    return client(data.accessToken);
  };
  const api = await register(emails[0]);
  const other = await register(emails[1]);
  const [wallet] = await api('GET', '/wallets');
  const walletId = wallet.id;
  const balance = async () => Number((await prisma.wallet.findUnique({ where: { id: walletId } })).balance);
  await prisma.wallet.update({ where: { id: walletId }, data: { balance: 1000000 } });
  const categories = (await api('GET', '/categories')).filter((c) => c.type === 'expense');
  const [a, b] = categories.map((c) => c.id);
  const foreign = (await other('GET', '/categories')).find((c) => c.type === 'expense').id;
  const parts = [
    { categoryId: a, amount: 35000 },
    { categoryId: b, amount: 15000 }
  ];
  const userId = wallet.userId || (await prisma.user.findUnique({ where: { email: emails[0] } })).id;
  const rules = '/advanced/rules';
  await api('POST', rules, { keyword: 'Grab', categoryId: a }, 201);
  const rule = await api('POST', rules, { keyword: 'Grab đồ ăn', categoryId: b }, 201);
  await api('POST', rules, { keyword: 'foreign', categoryId: foreign }, 400);
  await other('PATCH', rules + '/' + rule.id, { active: false }, 404);
  const payload = {
    walletId,
    type: 'expense',
    amount: 50000,
    merchant: 'Grab DO AN',
    date: '2023-01-20',
    riskAcknowledged: true
  };
  const draft = { ...payload, draftId: randomUUID(), offlineOwner: userId };
  await other('POST', '/transactions', draft, 403);
  const tx = await api('POST', '/transactions', draft, 201);
  assert.equal(tx.categoryId, b);
  assert.equal((await api('POST', '/transactions', draft)).id, tx.id);
  await api('POST', '/transactions', { ...draft, amount: 1000 }, 409);
  assert.equal(await balance(), 950000);
  assert.equal((await api('POST', '/transactions', { ...payload, categoryId: a }, 201)).categoryId, a);
  await api('POST', '/transactions', { ...payload, parts }, 201);
  const source = await api('POST', '/budgets', { categoryId: a, startDate: '2023-01-02', amount: 100000 }, 201);
  const destination = await api(
    'POST',
    '/budgets',
    { categoryId: a, startDate: '2023-02-01', amount: 200000 },
    201
  );
  const roll = '/advanced/budgets/' + source.id + '/rollover';
  await other('POST', roll, {}, 404);
  const result = await api('POST', roll, {});
  assert.equal(result.carry, 15000);
  assert.equal(result.destination.id, destination.id);
  assert.equal(result.destination.amount, 215000);
  await api('POST', roll, {}, 409);
  await api('PUT', '/budgets/' + source.id, { amount: 42 }, 409);
  await api('DELETE', '/budgets/' + destination.id, null, 409);
  const next = await api('POST', '/advanced/budgets/' + destination.id + '/rollover', {});
  assert.equal(next.destination.amount, 415000);
  await api(
    'POST',
    '/budgets',
    { categoryId: b, startDate: '2023-01-02', amount: 50000, period: 'weekly', rolloverEnabled: true },
    400
  );

  const group = await api('POST', '/expense-groups', { name: 'Gia đình', members: ['An'], isFamily: true }, 201);
  const root = '/expense-groups/' + group.id,
    member = root + '/members/' + group.members[0].id;
  await api('PUT', member, { email: emails[1] }, 204);
  const [invite] = await other('GET', '/expense-groups/invitations');
  assert.equal(invite.role, 'viewer');
  await other('PATCH', '/expense-groups/invitations/' + invite.id, { accepted: true }, 204);
  const income = { type: 'income', amount: 20000, note: 'Góp' };
  await other('POST', root + '/entries', income, 403);
  await other('PATCH', member + '/role', { role: 'editor' }, 404);
  await api('PATCH', member + '/role', { role: 'contributor' }, 204);
  await other('POST', root + '/entries', income, 201);
  await other('POST', root + '/entries', { ...income, type: 'expense' }, 403);
  await api('PATCH', member + '/role', { role: 'editor' }, 204);
  await other('POST', root + '/entries', { ...income, type: 'expense' }, 201);
  assert.equal((await other('GET', '/expense-groups?family=true'))[0].month.income, 20000);
  await api('PUT', member, { email: null }, 204);
  await other('POST', root + '/entries', income, 404);

  const challenge = await api(
    'POST',
    '/advanced/challenges',
    { name: 'Quỹ', challengeDays: 30, targetAmount: 100000 },
    201
  );
  const path = '/goals/' + challenge.id;
  await api('PUT', path, { targetAmount: 1000 }, 409);
  const { contribution } = await api('POST', path + '/contributions', { walletId, amount: 100000 }, 201);
  const stats = async () => (await api('GET', '/advanced/challenges'))[0];
  assert.ok((await stats()).badges.includes('Về đích'));
  await api('DELETE', path + '/contributions/' + contribution.id, null, 200);
  assert.deepEqual((await stats()).badges, []);
  const startAt = new Date(Date.now() + 3600000);
  const plan = {
    type: 'expense',
    walletId,
    amount: 10000,
    merchant: 'Spotify',
    isSubscription: true,
    startAt,
    frequency: 'monthly'
  };
  await api('POST', '/recurring', { ...plan, frequency: 'weekly' }, 400);
  const sub = await api('POST', '/recurring', plan, 201);
  const auto = await api(
    'POST',
    '/budgets',
    { categoryId: b, startDate: '2023-02-01', amount: 100000, rolloverEnabled: true },
    201
  );
  await runAdvancedJobs();
  assert.equal(Number((await prisma.budget.findUnique({ where: { id: auto.id } })).carriedOut), 100000);
  await prisma.budget.updateMany({ where: { userId }, data: { rolloverEnabled: false } });
  await runAdvancedJobs();
  assert.equal(
    await prisma.notification.count({ where: { userId, dedupeKey: { startsWith: 'renewal:' + sub.id } } }),
    1
  );
  const before = await balance();
  await runDueRecurringTransactions(startAt);
  await runDueRecurringTransactions(startAt);
  assert.equal(await balance(), before - 10000);
});
