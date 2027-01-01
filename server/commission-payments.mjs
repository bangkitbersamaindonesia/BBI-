import {commissionReport} from '../src/commission-report.js';
import {createCheck} from '../src/checks-model.js';
import {validAgingDate} from '../src/ar-aging-model.js';
import {jakartaToday} from './ppn-payments.mjs';
export function payCommission(state,input,user){
 if(user.role!=='superadmin')throw Error('Pembayaran komisi hanya untuk Superadmin.');
 if(!validAgingDate(input.date)||input.date>jakartaToday())throw Error('Tanggal pembayaran harus valid dan tidak melewati hari ini.');
 const row=commissionReport(state,input.month,input.date).rows.find(r=>r.salesperson===input.salesperson);
 if(!row)throw Error('Sales tidak ditemukan pada periode komisi.');
 const paid=(state.checks??[]).filter(c=>c.purpose==='sales-commission'&&c.commissionMonth===input.month&&c.salesperson===input.salesperson).reduce((s,c)=>s+BigInt(c.amount),0n);
 if(!/^\d+$/.test(String(input.amount??''))||BigInt(input.amount)<=0n||BigInt(input.amount)>row.commission-paid)throw Error('Pembayaran harus positif dan tidak melebihi sisa komisi yang sudah diperoleh pada tanggal pembayaran.');
 const expense=state.accounts.find(a=>a.group==='expense'&&a.name==='Komisi sales'&&a.active&&!a.nonPosting);if(!expense)throw Error('Akun beban Komisi sales aktif tidak ditemukan.');
 const check=createCheck(state,{date:input.date,amount:input.amount,bankAccountId:input.bankAccountId,reference:input.reference,notes:input.notes,payee:row.salesperson,expenseAccountId:expense.id},'admin3');
 Object.assign(check,{purpose:'sales-commission',commissionMonth:input.month,salesperson:row.salesperson,createdBy:user.name});return check;
}
