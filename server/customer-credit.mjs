import {documentBalance} from '../src/payments-model.js';
import {failure} from './security.mjs';

// Use the server's Jakarta date, never the editable new invoice date.
export function assertCustomerCreditClear(state,customer,asOf=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())){
 const invoices=state.invoices.filter(i=>i.customer===customer&&/^\d{4}-\d{2}-\d{2}$/.test(i.dueDate??'')&&i.dueDate<asOf)
  .map(i=>({id:i.id,dueDate:i.dueDate,remaining:documentBalance(state,'customer',i.id).remaining}))
  .filter(i=>i.remaining>0n).sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.id.localeCompare(b.id));
 if(!invoices.length)return;
 const money=n=>'Rp'+n.toString().replace(/\B(?=(\d{3})+(?!\d))/g,'.');
 const total=invoices.reduce((s,i)=>s+i.remaining,0n);
 const error=failure('Invoice baru untuk '+customer+' tidak dapat diterbitkan karena masih ada tagihan lewat jatuh tempo.\n\n'+invoices.map(i=>i.id+' · jatuh tempo '+i.dueDate+' · sisa '+money(i.remaining)).join('\n')+'\n\nTotal tunggakan: '+money(total)+'\nSelesaikan tunggakan terlebih dahulu, lalu coba simpan kembali.',409);
 error.code='CUSTOMER_OVERDUE';throw error;
}
