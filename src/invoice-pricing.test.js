import test from 'node:test';
import assert from 'node:assert/strict';
import {invoicePriceReference,invoicePriceQuote} from './invoice-pricing.js';
test('pricing prioritizes linked SO bills, then latest saved SKU bill, with date-safe master fallback',()=>{
 const s={products:[{sku:'A',purchasePrice:50000}],bills:[{id:'B1',orderId:'SO1',date:'2026-11-01',lines:[{sku:'A',price:60000}]},{id:'B2',orderId:'SO2',date:'2026-11-02',lines:[{sku:'A',price:70000}]},{id:'B3',orderId:'SO1',date:'2026-12-01',lines:[{sku:'A',price:80000}]}]};
 assert.equal(invoicePriceReference(s,'SO1','A','2026-11-10').billId,'B1');assert.equal(invoicePriceReference(s,'SO3','A','2026-11-10').billId,'B2');assert.equal(invoicePriceReference(s,'SO1','A','2026-12-01').billId,'B3');assert.equal(invoicePriceReference(s,'SO1','A','2026-10-01').purchasePrice,50000);assert.equal(invoicePriceQuote(s,'SO1','A','R','2026-12-01').price,104000);assert.throws(()=>invoicePriceQuote(s,'SO1','A','BAD'));assert.throws(()=>invoicePriceQuote(s,'SO1','missing','R'));
});
