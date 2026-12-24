import test from 'node:test';
import assert from 'node:assert/strict';
import {newArrivalSkus} from './new-arrivals-model.js';
test('arrivals expire on calendar day 30, independent of month boundaries and manual choices',()=>{
 const products=[{sku:'JAN1',createdAt:'2026-01-01T00:00:00+07:00'},{sku:'JAN2',createdAt:'2026-01-02T23:59:00+07:00'},{sku:'FUTURE',createdAt:'2026-02-01T00:00:00+07:00'},{sku:'LEGACY'},{sku:'INVALID',createdAt:'bad'}];
 assert.deepEqual(newArrivalSkus(products,'2026-01-30T23:59:00+07:00'),['JAN1','JAN2']);
 assert.deepEqual(newArrivalSkus(products,'2026-01-31T00:00:00+07:00'),['JAN2']);
 assert.deepEqual(newArrivalSkus(products,'2026-02-01T00:00:00+07:00'),['FUTURE']);
});
