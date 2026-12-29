import assert from 'node:assert/strict';
import { test } from 'node:test';
import { vietnamMonth, previousMonth, monthWindow, projectPlan, walletAmount, vndAmount, labelsSchema, layoutSchema, defaultLayout, investmentMetrics } from '../src/services/finance-part-four.js';

test('Vietnam month starts at 17:00 UTC on the previous day, including leap years', () => {
  assert.equal(vietnamMonth(new Date('2028-02-29T16:59:59.999Z')), '2028-02');
  assert.equal(vietnamMonth(new Date('2028-02-29T17:00:00.000Z')), '2028-03');
  assert.equal(previousMonth(new Date('2028-01-01')), '2027-12');
  const window = monthWindow('2028-02');
  assert.equal(window.start.toISOString(), '2028-01-31T17:00:00.000Z');
  assert.equal(window.end.toISOString(), '2028-02-29T17:00:00.000Z');
  assert.throws(() => monthWindow('2028-13'));
});
test('Labels, layout and money are validated and canonicalized', () => {
  assert.deepEqual(labelsSchema.parse(['  ĂN   UỐNG ', 'ăn uống', 'Ｔest']), ['ăn uống', 'test']);
  assert.equal(labelsSchema.safeParse(['a,b']).success, false);
  assert.equal(labelsSchema.safeParse(Array(11).fill('x')).success, false);
  assert.equal(walletAmount.safeParse(-0.01).success, true);
  assert.equal(walletAmount.safeParse(0.001).success, false);
  assert.equal(vndAmount.safeParse(1.5).success, false);
  assert.equal(layoutSchema.safeParse(defaultLayout).success, true);
  assert.equal(layoutSchema.safeParse({...defaultLayout, widgets:['flow','flow']}).success, false);
  assert.equal(layoutSchema.safeParse({...defaultLayout, widgets:['unknown']}).success, false);
});
test('Investment gain and linear savings projection do not assume growth', () => {
  assert.equal(investmentMetrics({costBasis:100000,currentValue:80000}).gain.toString(), '-20000');
  assert.equal(investmentMetrics({costBasis:100000,currentValue:80000}).returnPercent, -20);
  assert.equal(investmentMetrics({costBasis:0,currentValue:100}).returnPercent, null);
  const now = new Date('2026-12-15T00:00Z');
  const plan = {targetAmount:1000000,savedAmount:100000,monthlyContribution:100000,targetMonth:'2027-03'};
  const result = projectPlan(plan, now);
  assert.equal(result.remainingMonths,3);
  assert.equal(result.projected,400000);
  assert.equal(result.gap,600000);
  assert.equal(result.requiredMonthly,300000);
  assert.equal(result.status,'shortfall');
  assert.equal(projectPlan({...plan,monthlyContribution:300000},now).status,'on_track');
  assert.equal(projectPlan({...plan,savedAmount:1000000},now).status,'completed');
  assert.equal(projectPlan({...plan,targetMonth:'2026-12'},now).requiredMonthly,null);
  assert.equal(projectPlan({...plan,targetMonth:'2026-12'},now).status,'overdue');
});
