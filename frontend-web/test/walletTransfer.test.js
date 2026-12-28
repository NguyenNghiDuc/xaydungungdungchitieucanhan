import test from 'node:test';
import assert from 'node:assert/strict';
import { compatibleWallets, selectWalletPair, validateTransfer, formatWalletMoney, localDate } from '../src/utils/walletTransfer.js';

const wallets = [
  { id: 'usd', balance: '250', currency: 'USD' },
  { id: 'cash', balance: '100000.10', currency: 'VND' },
  { id: 'bank', balance: '0', currency: 'VND' },
  { id: 'extra', balance: '1', currency: 'VND' }
];
test('defaults to a compatible pair and excludes source and other currencies', () => {
  assert.deepEqual(selectWalletPair(wallets), { fromWalletId: 'cash', toWalletId: 'bank' });
  assert.deepEqual(compatibleWallets(wallets, 'cash').map(w => w.id), ['bank', 'extra']);
});
test('changing source fixes an invalid recipient and handles missing wallets', () => {
  assert.deepEqual(selectWalletPair(wallets, { fromWalletId: 'bank', toWalletId: 'bank' }), { fromWalletId: 'bank', toWalletId: 'cash' });
  assert.deepEqual(selectWalletPair(wallets, { fromWalletId: 'usd', toWalletId: 'cash' }), { fromWalletId: 'usd', toWalletId: '' });
  assert.deepEqual(selectWalletPair([]), { fromWalletId: '', toWalletId: '' });
  assert.deepEqual(selectWalletPair([wallets[0]]), { fromWalletId: 'usd', toWalletId: '' });
});
test('validates balances, cents, wallet ownership in supplied list, and currency', () => {
  const valid = { fromWalletId: 'cash', toWalletId: 'bank', amount: '100000.10' };
  assert.equal(validateTransfer(wallets, valid), '');
  for (const amount of ['0', '-1', '', 'NaN', '1e5', '1.001', '100000.11', '10000000000000']) {
    assert.notEqual(validateTransfer(wallets, { ...valid, amount }), '', amount);
  }
  for (const toWalletId of ['cash', 'usd', 'unknown', '']) {
    assert.notEqual(validateTransfer(wallets, { ...valid, toWalletId }), '', toWalletId);
  }
  assert.notEqual(validateTransfer(wallets, { ...valid, fromWalletId: 'unknown' }), '');
});
test('formats actual wallet currency and local date', () => {
  assert.match(formatWalletMoney(12.5, 'USD'), /US\$|USD|\$/);
  assert.match(formatWalletMoney(500, 'VND'), /₫/);
  assert.match(formatWalletMoney(500, '123'), /123/);
  assert.equal(localDate(new Date(2026, 11, 29, 0, 1)), '2026-12-29');
});
