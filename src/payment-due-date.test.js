import test from 'node:test';
import assert from 'node:assert/strict';
import {paymentDueDate} from './payment-due-date.js';
test('Net 45 and Net 75 add calendar days across weekends, months and leap years',()=>{
 assert.equal(paymentDueDate('2026-12-24','Net 45'),'2027-02-07');
 assert.equal(paymentDueDate('2026-12-24','Net 75'),'2027-03-09');
 assert.equal(paymentDueDate('2028-01-31','Net 45'),'2028-03-16');
 assert.equal(paymentDueDate('2028-01-31','Net 75'),'2028-04-15');
});
