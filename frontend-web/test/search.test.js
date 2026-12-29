import assert from 'node:assert/strict';
import {test} from 'node:test';
import {normalizeSearch} from '../src/utils/search.js';
test('Vietnamese feature search matches accents, spaces and đ',()=>{
  assert.equal(normalizeSearch(' ĐỐI SOÁT VÍ '),'doi soat vi');
  assert.ok(normalizeSearch('Kế hoạch dài hạn').includes(normalizeSearch('ke hoach')));
});
