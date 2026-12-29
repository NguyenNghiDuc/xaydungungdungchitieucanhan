import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentMonth, shiftedMonth, normalizeLabels, moveWidget, walletDifference } from '../src/utils/financePartFour.js';

test('Vietnam month selector handles year rollover', () => {
  const now = new Date('2027-12-31T17:00:00Z');
  assert.equal(currentMonth(now),'2028-01');
  assert.equal(shiftedMonth(-1, now),'2027-12');
});
test('Label normalization and widget ordering are deterministic', () => {
  assert.deepEqual(normalizeLabels(' ĂN  UỐNG, ăn uống, ,Ｔest'),['ăn uống','test']);
  const order = ['category','flow','recent'];
  assert.deepEqual(moveWidget(order,'recent',-1),['category','recent','flow']);
  assert.deepEqual(order,['category','flow','recent']);
  assert.deepEqual(moveWidget(order,'category',-1),order);
});
test('Wallet comparison uses cents rather than floating point subtraction', () => {
  assert.equal(walletDifference(10.1,10.2),-0.1);
  assert.equal(walletDifference(100,100),0);
  assert.equal(walletDifference(-0.01,0.01),-0.02);
});
