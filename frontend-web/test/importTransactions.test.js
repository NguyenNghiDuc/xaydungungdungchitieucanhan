import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voiceRows, readStatement, statementRows } from '../src/utils/importTransactions.js';

test('Vietnamese speech supports multiple editable purchases and income', () => {
  const categories = [{ name: 'Ăn uống', type: 'expense', id: 'food' }, { name: 'Di chuyển', type: 'expense', id: 'travel' }];
  const rows = voiceRows('Ăn sáng ba mươi nghìn đồng, đổ xăng 50 nghìn và lương 1,5 triệu', categories);
  assert.deepEqual(rows.map(r => [r.note, r.type, r.amount, r.categoryId]), [
    ['Ăn sáng', 'expense', 30000, 'food'], ['đổ xăng', 'expense', 50000, 'travel'], ['lương', 'income', 1500000, '']
  ]);
  assert.equal(voiceRows('uống cà phê 25k')[0].amount, 25000);
  assert.equal(voiceRows('ăn sáng 30 nghìn, đổ xăng 50 nghìn').length, 2);
  assert.equal(voiceRows('chưa đọc số tiền')[0].amount, '');
});

test('Statement preserves VND units, dates and credit/debit direction', () => {
  const rows = statementRows([['Ngày GD', 'Diễn giải', 'Ghi nợ', 'Ghi có'],
    ['27/12/2026', 'Cơm', '50.000,00', ''], [new Date('2026-12-01'), 'Lương', 0, 5000000],
    ['31/02/2026', 'Không hợp lệ', 10, 20]]);
  assert.deepEqual(rows.map(r => [r.date, r.type, r.amount]), [
    ['2026-12-27', 'expense', 50000], ['2026-12-01', 'income', 5000000], ['', '', '']
  ]);
  const signed = statementRows([['Date', 'Amount'], ['2026-12-01', '-50,000.00'], ['2026-12-02', '15000.00'], ['2026-12-02', '8.55']]);
  assert.equal(signed[0].amount, 50000);
  assert.equal(signed[0].type, 'expense');
  assert.equal(signed[1].amount, 15000);
  assert.equal(signed[2].amount, '');
  assert.throws(() => statementRows([['not a bank statement']]), /Thiếu cột/);
  assert.throws(() => statementRows([['Ngày', 'Số tiền'], ...Array(201).fill(['2026-01-01', 10])]), /200 dòng/);
});

test('CSV handles BOM, semicolons and quoted cells, rejects shifted columns', async () => {
  const file = text => new File([text], 'test.csv');
  const [row] = await readStatement(file('\uFEFFNgày;Nội dung;Số tiền\n01/02/2026;"Ăn; uống";-50000'));
  assert.equal(row.note, 'Ăn; uống');
  assert.equal(row.amount, 50000);
  await assert.rejects(readStatement(file('Ngày,Số tiền\n01/01/2026,30,000')), /CSV/);
});
