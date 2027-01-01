import test from 'node:test';
import assert from 'node:assert/strict';
import {billPreviewAmounts} from '../src/bill-preview.js';
test('bill A summary computes VAT on actual net PO prices without applying PO discount twice',()=>{
 const result=billPreviewAmounts([{quantityPcs:4,price:90000}],'A','50000');assert.deepEqual(result,{total:'360000',dpp:'330000',ppnAmount:'39600',amountDue:'399600',availableCredit:'50000',creditUsed:'50000',afterCredit:'349600'});
});
test('bill B omits VAT and caps credit at bill total; preview never consumes credit',()=>{
 const lines=[{quantityPcs:4,price:90000}],before=structuredClone(lines);const result=billPreviewAmounts(lines,'B','500000');assert.equal(result.ppnAmount,'0');assert.equal(result.dpp,'0');assert.equal(result.amountDue,'360000');assert.equal(result.creditUsed,'360000');assert.equal(result.afterCredit,'0');assert.deepEqual(lines,before);assert.deepEqual(billPreviewAmounts(lines,'B','500000'),result);
});
test('bill preview rejects invalid option, quantity, price and credit; recalculates on edited lines',()=>{
 for(const line of [{quantityPcs:0,price:1},{quantityPcs:'1.5',price:1},{quantityPcs:1,price:-1},{quantityPcs:'9007199254740992',price:0}])assert.throws(()=>billPreviewAmounts([line],'A'));
 assert.throws(()=>billPreviewAmounts([{quantityPcs:1,price:1}],'C'));assert.throws(()=>billPreviewAmounts([{quantityPcs:1,price:1}],'B','-1'));
 assert.equal(billPreviewAmounts([{quantityPcs:2,price:100000}],'A').ppnAmount,'22000');assert.equal(billPreviewAmounts([{quantityPcs:1,price:100000}],'A').ppnAmount,'11000');
});
