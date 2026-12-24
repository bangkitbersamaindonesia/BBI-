import test from 'node:test';
import assert from 'node:assert/strict';
import { demoStore } from './demo-store.js';
import { submitSalesWorkflow } from './workflow-model.js';
import { issueCustomerInvoice } from './customer-invoice-model.js';
function setup(letterhead='A'){const s=structuredClone(demoStore);const {order}=submitSalesWorkflow(s,{letterhead,customer:'Toko',salesperson:'Sales',address:'Kediri',deliveryDate:'2026-11-02',lines:[{sku:'OXF-BLK-XL',qty:10,unit:'pcs',price:125000}]},'sales');return {s,order};}
const input=(letterhead='A')=>({date:'2026-11-02',paymentAccountChoice:'DANNY',final:true,authorized:true,letterhead,discountPercent:'10',lines:[{sku:'OXF-BLK-XL',quantityPcs:8,price:125000}]});
test('Admin 2 issues discounted option A once, keeps SO and reduces physical stock',()=>{const {s,order}=setup();const r=issueCustomerInvoice(s,order.id,input('B'),'admin2');assert.equal(r.invoice.total,900000);assert.equal(r.invoice.ppn,99000);assert.equal(r.invoice.amountDue,999000);assert.equal(r.invoice.lines[0].price,112500);assert.equal(r.invoice.lines[0].grossPrice,125000);assert.equal(s.orders[0].lines[0].price,125000);assert.equal(s.balances[0].quantityPcs,136);assert.equal(s.lossSales[0].quantityPcs,2);assert.throws(()=>issueCustomerInvoice(s,order.id,input(),'admin2'));});
test('option B excludes PPN, supports added SKU and no-discount invoice',()=>{const {s,order}=setup('B');const r=issueCustomerInvoice(s,order.id,{...input('B'),discountPercent:'0',customerApproved:true,lines:[{sku:'TSH-WHT-M',quantityPcs:2,price:59000}]},'admin2');assert.equal(r.invoice.total,118000);assert.equal(r.invoice.ppn,0);assert.equal(r.invoice.amountDue,118000);assert.equal(s.balances.find(b=>b.sku==='TSH-WHT-M').quantityPcs,198);assert.equal(s.balances[0].quantityPcs,144);});
test('wrong role, insufficient stock, invalid discount and duplicate rows leave state intact',()=>{const {s,order}=setup();const before=structuredClone(s);for(const role of ['sales','admin1'])assert.throws(()=>issueCustomerInvoice(s,order.id,input(),role));assert.throws(()=>issueCustomerInvoice(s,order.id,{...input(),discountPercent:'101'},'admin2'));assert.throws(()=>issueCustomerInvoice(s,order.id,{...input(),lines:[{sku:'OXF-BLK-XL',quantityPcs:150,price:125000}]},'admin2'));assert.deepEqual(s,before);});

test('invoice maturity follows selected SO term from issue date, independently of SO date and current customer terms',()=>{
 for(const [paymentTerms,expected] of [['Cash','2026-12-24'],['Net 14','2027-01-07'],['Net 30','2027-01-23'],['Net 45','2027-02-07'],['Net 60','2027-02-22'],['Net 75','2027-03-09']]){
  const {s,order}=setup();order.paymentTerms=paymentTerms;order.date='2026-11-01';s.customers.push({name:order.customer,terms:'Net 60'});
  const {invoice}=issueCustomerInvoice(s,order.id,{...input(),date:'2026-12-24'},'admin2');
  assert.equal(invoice.date,'2026-12-24');assert.equal(invoice.paymentTerms,paymentTerms);assert.equal(invoice.dueDate,expected);
  s.customers.find(c=>c.name===order.customer).terms='Cash';assert.equal(invoice.dueDate,expected);
 }
});

test('option B requires an Admin 2 bank choice, snapshots Herry or Danny details, and option A keeps company bank',()=>{
 for(const choice of ['DANNY','HERRY']){const {s,order}=setup('B');const {invoice}=issueCustomerInvoice(s,order.id,{...input(),paymentAccountChoice:choice},'admin2');assert.equal(invoice.paymentAccountChoice,choice);assert.deepEqual(invoice.paymentBank,choice==='HERRY'?{bank:'BCA',number:'0334374170',name:'HERRY TJANDRA'}:{bank:'BCA - Cab. Tunjungan Plaza 5, Surabaya',number:'3637-222-999',name:'Danny'});}
 for(const choice of [undefined,'','OTHER','COMPANY']){const {s,order}=setup('B'),before=structuredClone(s);assert.throws(()=>issueCustomerInvoice(s,order.id,{...input(),paymentAccountChoice:choice},'admin2'));assert.deepEqual(s,before);}
 const {s,order}=setup('A');const {invoice}=issueCustomerInvoice(s,order.id,{...input(),paymentAccountChoice:'HERRY'},'admin2');assert.equal(invoice.paymentBank.name,'BANGKIT BERSAMA INDONESIA');
});
