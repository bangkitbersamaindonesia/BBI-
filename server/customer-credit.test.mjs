import test from 'node:test';
import assert from 'node:assert/strict';
import {assertCustomerCreditClear} from './customer-credit.mjs';
const invoice=(id,customer,dueDate,total=100000)=>({id,customer,dueDate,total,letterhead:'B'});
const state=invoices=>({invoices,credits:[],payments:[],writeOffs:[]});
test('credit hold groups only positive overdue balances for the exact customer',()=>{
 const s=state([invoice('OLD-1','Toko A','2026-11-01'),invoice('OLD-2','Toko A','2026-12-01'),invoice('TODAY','Toko A','2026-12-03'),invoice('FUTURE','Toko A','2026-12-04'),invoice('OTHER','Toko B','2026-01-01'),invoice('NO-DUE','Toko A',undefined)]);
 s.payments.push({type:'customer',sourceId:'OLD-1',amount:'40000'});
 assert.throws(()=>assertCustomerCreditClear(s,'Toko A','2026-12-03'),e=>e.status===409&&e.code==='CUSTOMER_OVERDUE'&&/Rp160.000/.test(e.message)&&/OLD-1.*Rp60.000/.test(e.message)&&!e.message.includes('TODAY')&&!e.message.includes('OTHER'));
 assert.doesNotThrow(()=>assertCustomerCreditClear(s,'Toko C','2026-12-03'));
});
test('settled, approved returns, tax corrections and write-offs release the credit hold',()=>{
 const s=state([invoice('TAX','Toko A','2026-12-01')]);s.invoices[0].letterhead='A';
 s.credits.push({type:'customer',sourceId:'TAX',total:50000});
 s.payments.push({type:'customer',sourceId:'TAX',amount:50000});
 assert.throws(()=>assertCustomerCreditClear(s,'Toko A','2026-12-03'),/Rp5.500/);
 s.writeOffs.push({type:'customer',sourceId:'TAX',amount:5500});
 assert.doesNotThrow(()=>assertCustomerCreditClear(s,'Toko A','2026-12-03'));
});
