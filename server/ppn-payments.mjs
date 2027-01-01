import {ppnSummary} from '../src/ppn-model.js';
import {createCheck} from '../src/checks-model.js';
import {financialReport} from '../src/financial-reports-model.js';
import {validAgingDate} from '../src/ar-aging-model.js';
export const jakartaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function ppnPaymentPosition(state,asOf=jakartaToday()){
 const snapshot={...state,creditNotes:(state.creditNotes??[]).filter(n=>n.date<=asOf),bills:state.bills.filter(b=>b.date<=asOf),invoices:state.invoices.filter(i=>i.date<=asOf),credits:state.credits.filter(c=>c.date<=asOf),checks:(state.checks??[]).filter(c=>c.date<=asOf)};
 const summary=ppnSummary(snapshot),balances=financialReport(state,'0001-01-01',asOf).balances;
 return {asOf,input:summary.input,output:summary.outputBeforePayments,paid:summary.paid,net:summary.net,payable:summary.payable,overpaid:summary.overpaid,
 banks:state.accounts.filter(a=>a.group==='cash_bank'&&a.active).map(a=>({id:a.id,name:a.name,balance:balances['bank:'+a.id]??0n})),
 history:snapshot.checks.filter(c=>c.expenseAccountId==='PPN-OUT').sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id))};
}
export function payPpn(state,input,user){
 if(!['admin2','superadmin'].includes(user.role))throw Error('Pembayaran PPN hanya untuk Admin 2 dan Admin Super.');
 if(!validAgingDate(input.date)||input.date>jakartaToday())throw Error('Tanggal setoran PPN harus valid dan tidak melewati hari ini.');
 const result=createCheck(state,{...input,expenseAccountId:'PPN-OUT',payee:'Setoran PPN'},'admin3');
 result.createdBy=user.name;result.purpose='ppn-payment';result.cashCategory='Pengeluaran Pajak';result.cashSubcategory='Setoran PPN';return result;
}

export function taxCashPayments(state,start,end){
 const rows=(state.checks??[]).filter(c=>c.expenseAccountId==='PPN-OUT'&&c.date>=start&&c.date<=end).map(c=>({id:c.id,date:c.date,reference:c.reference,bank:state.accounts.find(a=>a.id===c.bankAccountId)?.name??c.bankAccountId,category:'Pengeluaran Pajak',subcategory:'Setoran PPN',amount:c.amount,recordedBy:c.createdBy})).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 return {kind:'tax-payments',start,end,rows,total:rows.reduce((s,r)=>s+BigInt(r.amount),0n)};
}
