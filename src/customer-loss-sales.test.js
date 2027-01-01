import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceLossLines,customerLossSalesReport} from './customer-loss-sales.js';
test('deleted and reduced SO SKU retain original quantities and price; extra SKU does not offset loss',()=>{
 const order={id:'SO1',salesperson:'Doni',lines:[{sku:'A',name:'Atasan',quantityPcs:10,price:10000},{sku:'B',name:'Blouse',quantityPcs:6,price:20000},{sku:'D',quantityPcs:1,price:1}]};
 const invoice={id:'INV1',orderId:'SO1',customer:'Toko',date:'2027-01-01',lines:[{sku:'A',quantityPcs:4,price:99999},{sku:'C',quantityPcs:20,price:1},{sku:'D',quantityPcs:2,price:1}]};
 invoice.customerLossSales=invoiceLossLines(order,invoice);assert.deepEqual(invoice.customerLossSales.map(l=>[l.sku,l.quantityPcs,l.potentialRevenue]),[['A',6,'60000'],['B',6,'120000']]);
 order.lines[0].price=1;const report=customerLossSalesReport({orders:[order],invoices:[invoice],lossSales:[{quantityPcs:6,potentialRevenue:120000}]},'2027-01-01','2027-01-01');assert.equal(report.quantityPcs,12n);assert.equal(report.potentialRevenue,180000n);assert.equal(report.groups[0].sku,'B');assert.equal(report.records[0].invoiceId,'INV1');assert.equal(customerLossSalesReport({orders:[order],invoices:[invoice]},'2027-01-02','2027-01-02').records.length,0);
});
