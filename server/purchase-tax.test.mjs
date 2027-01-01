import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState} from './database.mjs';
import {applyCommand,projectState} from './commands.mjs';
import {purchaseTax} from '../src/purchase-tax.js';
import {ppnSummary} from '../src/ppn-model.js';
import {financialReport} from '../src/financial-reports-model.js';
import {purchaseOrderHtml} from './purchase-order-print.mjs';
import {taxCashPayments,ppnPaymentPosition} from './ppn-payments.mjs';
const users={a1:{id:'a1',name:'Admin 1',role:'admin1'},a2:{id:'a2',name:'Admin 2',role:'admin2'},sales:{id:'d',name:'Doni',role:'sales'}};
function fresh(){const s=initialState(true);s.users=Object.values(users).map(u=>({...u,active:true}));return s;}
function run(s,user,action,input){const copy=structuredClone(s),result=applyCommand(copy,users[user],action,input);Object.assign(s,copy);return result;}
function po(s,taxOption){const p=run(s,'a1','po.create',{supplier:'Vendor Demo Sandang',warehouseId:'lebak',paymentTerms:'Net 30',discountPercent:'10',taxOption,lines:[{sku:'OXF-BLK-XL',quantityPcs:10,price:100000}]});run(s,'a1','po.approve',{id:p.id});return s.purchaseOrders.find(row=>row.id===p.id);}
test('PO A/B previews and prints tax without posting; actual bill quantities determine input VAT and B cannot carry VAT',()=>{
 for(const option of ['A','B']){const s=fresh(),p=po(s,option);assert.equal(p.total,900000);assert.equal(p.ppnAmount,option==='A'?'99000':'0');assert.equal(p.amountDue,option==='A'?'999000':'900000');assert.equal(ppnSummary(s).input,0n);const html=purchaseOrderHtml(s,p);if(option==='A'){assert.match(html,/DPP nilai lain2/);assert.match(html,/99\.000/);}else{assert.match(html,/>NP</);assert.doesNotMatch(html,/PPN 12%/);}assert.equal(projectState(s,users.a2).billDrafts[0].taxOption,option);
 const {bill}=run(s,'a2','bill.finalize',{id:p.id,responseDate:'2026-12-01',billReference:'ACTUAL-'+option,final:true,authorized:true,ppnAmount:option==='A'?'0':'999999',lines:[{sku:'OXF-BLK-XL',quantityPcs:4,price:90000}]});assert.equal(bill.total,360000);assert.equal(bill.ppnAmount,option==='A'?'39600':'0');assert.equal(bill.taxOption,option);assert.equal(ppnSummary(s).input,option==='A'?39600n:0n);assert.equal(financialReport(s,'2026-12-01','2026-12-01').difference,0n);}
 assert.throws(()=>purchaseTax(100,'C'));assert.throws(()=>purchaseTax(-1,'A'));
});
test('PPN tax cash outflow settles VAT and bank without double expense and is separately reportable',()=>{
 const s=fresh(),p=po(s,'A');run(s,'a2','bill.finalize',{id:p.id,responseDate:'2026-12-01',billReference:'VAT-IN',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:4,price:90000}]});
 const {order}=run(s,'sales','so.create',{customer:'Toko Demo Lebak',date:'2026-12-01',deliveryDate:'2026-12-01',paymentTerms:'Net 75',letterhead:'A',lines:[{sku:'OXF-BLK-XL',qty:1,unit:'pcs'}]});run(s,'a2','invoice.issue',{id:order.id,date:'2026-12-01',priceLevel:'R',final:true,authorized:true,discountPercent:'0',lines:[{sku:'OXF-BLK-XL',quantityPcs:1,price:5000000}]});
 assert.equal(ppnSummary(s).payable,510400n);const before=financialReport(s,'2026-12-01','2026-12-01');const bank=s.accounts.find(a=>a.group==='cash_bank'&&a.active).id;const check=run(s,'a2','ppn.pay',{date:'2026-12-01',amount:'510400',bankAccountId:bank,reference:'VAT-SETTLE-1'});assert.equal(check.cashCategory,'Pengeluaran Pajak');assert.equal(check.cashSubcategory,'Setoran PPN');const after=financialReport(s,'2026-12-01','2026-12-01');assert.equal(after.netProfit,before.netProfit);assert.equal(after.expenses,before.expenses);assert.equal(after.bank,before.bank-510400n);assert.equal(after.ppnLiability,0n);assert.equal(after.difference,0n);assert.equal(taxCashPayments(s,'2026-12-01','2026-12-01').total,510400n);assert.equal(taxCashPayments(s,'2026-12-02','2026-12-02').total,0n);
 s.creditNotes.push({id:'FUTURE',type:'customer',date:'2027-01-01',total:'1000000',amount:'1110000',ppnAmount:'110000',costTotal:'0'});assert.equal(ppnPaymentPosition(s,'2026-12-01').net,0n);
});

test('legacy PO bill draft can choose A/B without amending authorized PO; saved bill carries PO discount snapshot',()=>{
 for(const option of ['A','B']){const s=fresh(),p=po(s,undefined);assert.equal(p.taxOption,undefined);const {bill}=run(s,'a2','bill.finalize',{id:p.id,responseDate:'2026-12-01',billReference:'LEGACY-'+option,taxOption:option,ppnAmount:'999999',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:4,price:90000}]});assert.equal(bill.total,360000);assert.equal(bill.discountPercent,'10');assert.equal(bill.taxOption,option);assert.equal(bill.ppnAmount,option==='A'?'39600':'0');assert.equal(s.purchaseOrders[0].taxOption,undefined);}
});
