import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepare, snapshot, pending, enqueue, syncDrafts, forgetSnapshot } from '../src/services/offline.js';

function device(t) {
  const data = { safespend_web_session: 'one' };
  const store = Object.create({
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
      store[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
      delete store[key];
    }
  });
  for (const [name, value] of Object.entries({
    localStorage: store,
    window: new EventTarget(),
    navigator: { onLine: true }
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  return {
    get: async (path) => ({
      data: path === '/wallets' ? [{ id: 'w', name: 'Tiền mặt', currency: 'VND', balance: 987654 }] : []
    })
  };
}
const form = { walletId: 'w', note: 'Grab', amount: '10000' };

test('Offline capture omits balances, isolates accounts and keeps pending drafts after sign out', async (t) => {
  const api = device(t);
  await prepare('a', api, true);
  assert.equal(snapshot().wallets[0].balance, undefined);
  enqueue(snapshot(), form);
  navigator.onLine = false;
  await syncDrafts('a', () => assert.fail('offline'));
  assert.equal(pending('a').length, 1);
  navigator.onLine = true;
  localStorage.setItem('safespend_web_session', 'two');
  assert.equal(snapshot(), null);
  await prepare('b', api, true);
  await syncDrafts('b', () => assert.fail('wrong account'));
  assert.equal(pending('b').length, 0);
  forgetSnapshot();
  assert.equal(pending('a').length, 1);
});

test('A lost reply retries the same ID. Risk alerts require explicit confirmation', async (t) => {
  const api = device(t);
  await prepare('a', api, true);
  enqueue(snapshot(), form);
  const id = pending('a')[0].draft.draftId;
  const sent = [];
  await syncDrafts('a', async (data) => {
    sent.push(data);
    throw new Error('no network');
  });
  await syncDrafts('a', async (data) => {
    sent.push(data);
    throw { response: { data: { code: 'TRANSACTION_RISK_CONFIRMATION_REQUIRED', message: 'Kiểm tra' } } };
  });
  assert.equal(pending('a')[0].risk, true);
  await syncDrafts('a', async (data) => sent.push(data));
  assert.equal(sent.length, 2);
  await syncDrafts('a', async (data) => sent.push(data), id);
  assert.deepEqual(
    sent.map((d) => d.draftId),
    [id, id, id]
  );
  assert.deepEqual(
    sent.map((d) => d.riskAcknowledged),
    [false, false, true]
  );
  assert.equal(pending('a').length, 0);
});
