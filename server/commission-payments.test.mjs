import test from 'node:test';
import assert from 'node:assert/strict';
import {payCommission} from './commission-payments.mjs';
import {initialState,encode} from './database.mjs';
const user={name:'Super',role:'superadmin'};
function fixture(){const s=initialState(true);s.orders=[{id:'SO',salesperson:'Doni'}];s.invoices=[{id:'INV',orderId:'SO',customer:'Toko',date:'2026-01-01',letterhead:'B',total:'100000'}];s.payments=[{id:'PAY',type:'customer',sourceId:'INV',date:'2026-01-31',amount:'100000'}];s.checks=[];s.credits=[];s.writeOffs=[];return s;}
function input(s){return {month:'2026-01',salesperson:'Doni',date:'2026-02-01',amount:'1000',bankAccountId:s.accounts.find(a=>a.group==='cash_bank'&&a.active).id,reference:'COM-1'};}
test('invalid commission payments leave records untouched',()=>{for(const change of [{date:'2026-01-30'},{date:'9999-01-01'},{date:'2026-02-30'},{amount:'0'},{amount:'-1'},{amount:'1.2'},{amount:'2001'},{bankAccountId:'missing'},{reference:''},{salesperson:'Unknown'},{month:'2026-13'}]){const s=fixture(),before=encode(s);assert.throws(()=>payCommission(s,{...input(s),...change},user));assert.equal(encode(s),before);}});
test('partial payments carry period metadata and stop at remaining earned commission',()=>{const s=fixture(),i=input(s);const first=payCommission(s,i,user);assert.equal(first.purpose,'sales-commission');assert.equal(first.payee,'Doni');assert.equal(first.createdBy,'Super');assert.equal(s.accounts.find(a=>a.id===first.expenseAccountId).name,'Komisi sales');assert.throws(()=>payCommission(s,i,user));payCommission(s,{...i,reference:'COM-2'},user);assert.throws(()=>payCommission(s,{...i,amount:'1',reference:'COM-3'},user));assert.equal(s.checks.length,2);assert.throws(()=>payCommission(s,i,{role:'admin2'}));});
test('quarterly payout is separate, capped at 1%, and unavailable before quarter end',()=>{
 const s=fixture(),i={...input(s),month:'2026-03',frequency:'quarterly',date:'2026-03-31'};
 const before=encode(s);assert.throws(()=>payCommission(s,{...i,date:'2026-03-30'},user));assert.equal(encode(s),before);
 const monthly=payCommission(s,{...input(s),amount:'2000',reference:'MONTHLY'},user);assert.equal(monthly.commissionFrequency,'monthly');
 const q=payCommission(s,{...i,amount:'1000',reference:'QUARTERLY'},user);assert.equal(q.commissionFrequency,'quarterly');assert.equal(q.amount,'1000');
 assert.throws(()=>payCommission(s,{...i,amount:'1',reference:'EXCESS'},user));assert.throws(()=>payCommission(s,{...i,month:'2026-04',reference:'INVALID'},user));
});
