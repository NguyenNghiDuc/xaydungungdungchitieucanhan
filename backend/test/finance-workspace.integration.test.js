import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { prisma } from '../src/config/prisma.js';
import { schedule, statement } from '../src/services/credit.js';

test('Month-end schedules keep principal, interest and original due day', () => {
  const rows = schedule({ principal: 100001, totalInterest: 1000, months: 3, firstDue: '2028-01-31' });
  assert.deepEqual(
    rows.map((r) => r.dueAt.toISOString().slice(0, 10)),
    ['2028-01-31', '2028-02-29', '2028-03-31']
  );
  assert.equal(
    rows.reduce((n, p) => n + p.principal, 0),
    100001
  );
  assert.equal(
    rows.reduce((n, p) => n + p.interest, 0),
    1000
  );
  const result = statement(
    {
      statementDay: 31,
      dueDay: 5,
      entries: [
        { createdAt: new Date('2028-02-28'), kind: 'charge', amount: 300 },
        { createdAt: new Date('2028-03-01'), kind: 'payment', amount: 100 },
        { createdAt: new Date('2028-03-01'), kind: 'charge', amount: 500 }
      ]
    },
    new Date('2028-03-02')
  );
  assert.equal(result.due.toISOString().slice(0, 10), '2028-03-05');
  assert.equal(result.next.toISOString().slice(0, 10), '2028-03-31');
  assert.equal(result.remaining, 200);
});

test('Filtered ledger, splits, history, templates, cards, installments and rates', async (t) => {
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
  const payload = {
    walletId,
    type: 'expense',
    amount: 50000,
    merchant: 'Test store',
    date: '2026-01-10T03:00:00.000Z',
    parts,
    riskAcknowledged: true
  };
  await api('POST', '/transactions', { ...payload, amount: 70000 }, 400);
  await api(
    'POST',
    '/transactions',
    { ...payload, parts: [parts[0], { categoryId: foreign, amount: 15000 }] },
    400
  );
  assert.equal(await balance(), 1000000);
  const tx = await api('POST', '/transactions', payload, 201);
  assert.equal(tx.parts.length, 2);
  assert.equal(await balance(), 950000);
  const budget = await api('POST', '/budgets', { categoryId: a, amount: 100000, startDate: payload.date }, 201);
  assert.equal(budget.spent, 35000);
  const report = await api('GET', '/reports/summary');
  assert.equal(report.expense, 50000);
  assert.deepEqual(
    report.byCategory.map((c) => c.amount),
    [35000, 15000]
  );
  const found = await api(
    'GET',
    '/transactions?type=expense&walletId=' +
      walletId +
      '&categoryId=' +
      b +
      '&minAmount=40000&maxAmount=51000&search=store'
  );
  assert.equal(found[0].id, tx.id);
  await api('GET', '/transactions?from=2026-02-01T00:00:00.000Z&to=2026-01-01T00:00:00.000Z', null, 400);
  const txUrl = '/transactions/' + tx.id;
  await api('PUT', txUrl, { amount: 1 }, 400);
  await api('PUT', txUrl, {
    note: 'Revised',
    parts: [
      { categoryId: a, amount: 30000 },
      { categoryId: b, amount: 20000 }
    ]
  });
  assert.equal((await api('GET', '/budgets'))[0].spent, 30000);
  const history = '/money' + txUrl + '/history';
  const edit = (await api('GET', history)).edits[0];
  assert.equal(edit.before.note, null);
  assert.equal(edit.after.note, 'Revised');
  await other('GET', history, null, 404);
  const tpl = await api('POST', '/money/templates', { name: 'Daily', transactionId: tx.id }, 201);
  assert.equal(tpl.draft.parts.length, 2);
  assert.equal((await other('GET', '/money/templates')).length, 0);
  await other('DELETE', '/money/templates/' + tpl.id, null, 404);
  await api('DELETE', '/money/templates/' + tpl.id, null, 204);
  await api('DELETE', txUrl, null, 204);
  assert.equal(await balance(), 1000000);
  await api('POST', '/trash/' + tx.id + '/restore', {});
  assert.equal((await api('GET', history)).edits.length, 1);
  assert.equal((await api('GET', txUrl)).parts.length, 2);
  assert.equal(await balance(), 950000);

  const plan = await api(
    'POST',
    '/money/installments',
    { name: 'Laptop', principal: 200000, totalInterest: 0, months: 2, firstDue: '2027-01-31' },
    201
  );
  assert.equal((await api('GET', '/assets')).credit.installmentPrincipal, 200000);
  const pay = '/money/periods/' + plan.periods[0].id + '/pay';
  await other('POST', pay, { walletId }, 404);
  const paid = await api('POST', pay, { walletId });
  assert.equal(await balance(), 850000);
  assert.equal((await api('GET', '/reports/summary')).totalLiabilities, 100000);
  await api('POST', pay, { walletId }, 409);
  await api('DELETE', '/transactions/' + paid.transactionId, null, 409);
  await api('PUT', '/transactions/' + paid.transactionId, { amount: 1 }, 409);
  await api('DELETE', pay, null, 204);
  assert.equal(await balance(), 950000);
  await api('DELETE', '/money/installments/' + plan.id, null, 204);

  const card = await api(
    'POST',
    '/money/cards',
    { name: 'Personal', creditLimit: 2000000, statementDay: 31, dueDay: 5, opening: 1000000 },
    201
  );
  const entries = '/money/cards/' + card.id + '/entries';
  await other('POST', entries, { kind: 'charge', amount: 5000 }, 404);
  await api('POST', entries, { kind: 'charge', amount: 1000001 }, 409);
  await api('POST', entries, { kind: 'payment', amount: 1000001 }, 409);
  await api('POST', entries, { kind: 'payment', amount: 1000000, walletId }, 409);
  assert.equal((await api('GET', '/money/cards'))[0].outstanding, 1000000);
  const payment = await api('POST', entries, { kind: 'payment', amount: 5000, walletId }, 201);
  assert.equal(await balance(), 945000);
  assert.equal((await api('GET', '/reports/summary')).totalLiabilities, 995000);
  assert.equal((await api('GET', '/money/cards'))[0].outstanding, 995000);
  await api('DELETE', entries + '/' + payment.id, null, 204);
  assert.equal(await balance(), 950000);
  await api('PUT', '/money/rates/USD', { vndPerUnit: 25000 });
  await api('PUT', '/money/rates/EUR', { vndPerUnit: 27000 });
  await api('PUT', '/money/rates/USD', { vndPerUnit: 0 }, 400);
  assert.equal((await other('GET', '/money/rates')).length, 0);
  assert.equal((await api('GET', '/money/rates')).length, 2);

  const userId = wallet.userId;
  await prisma.transaction.createMany({
    data: Array.from({ length: 105 }, (_, i) => ({
      userId,
      walletId,
      amount: 1000,
      type: 'expense',
      note: 'Page ' + i,
      date: new Date(payload.date)
    }))
  });
  const page1 = await api('GET', '/transactions?limit=100&page=1');
  const page2 = await api('GET', '/transactions?limit=100&page=2');
  assert.equal(page1.length, 100);
  assert.equal(page2.length, 6);
  assert.equal(new Set([...page1, ...page2].map((row) => row.id)).size, 106);
  assert.equal((await api('GET', '/transactions?search=Page%20104')).length, 1);
});
