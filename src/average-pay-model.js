import {documentBalance} from './payments-model.js';
import {customerKey} from './customer-center-model.js';
import {validAgingDate} from './ar-aging-model.js';
export function averageDaysToPay(store){
 const customers=new Map();
 for(const invoice of store.invoices){
  if(!validAgingDate(invoice.date))continue;
  const payments=(store.payments??[]).filter(p=>p.type==='customer'&&p.sourceId===invoice.id&&BigInt(p.amount)>0n&&validAgingDate(p.date)&&p.date>=invoice.date).sort((a,b)=>a.date.localeCompare(b.date));
  const writeOffs=(store.writeOffs??[]).filter(w=>w.type==='customer'&&w.sourceId===invoice.id&&BigInt(w.amount)>0n&&validAgingDate(w.date)&&w.date>=invoice.date);
  const applications=(store.creditApplications??[]).filter(a=>a.type==='customer'&&a.documentId===invoice.id);const dates=[...new Set([...payments,...writeOffs,...applications].map(event=>event.date))].sort();
  let paidDate=null,settlementKind=null;
  for(const date of dates){
   const snapshot={...store,creditApplications:applications.filter(a=>a.date<=date),payments:payments.filter(p=>p.date<=date),writeOffs:writeOffs.filter(w=>w.date<=date),credits:(store.credits??[]).filter(c=>c.date<=date)};
   const balance=documentBalance(snapshot,'customer',invoice.id);
   if(balance.remaining===0n&&balance.due>0n){paidDate=date;settlementKind=balance.writtenOff>0n?'writeoff':balance.creditNoteApplied>0n?'credit-note':'payment';break;}
  }
  if(!paidDate)continue;
  const days=Math.round((Date.parse(paidDate+'T00:00:00Z')-Date.parse(invoice.date+'T00:00:00Z'))/86400000),key=customerKey(invoice.customer);
  if(!customers.has(key))customers.set(key,{name:invoice.customer,totalDays:0,count:0,documents:[]});
  const row=customers.get(key);row.totalDays+=days;row.count++;row.documents.push({id:invoice.id,date:invoice.date,paidDate,days,settlementKind});
 }
 return [...customers.values()].map(row=>({...row,averageDays:row.totalDays/row.count})).sort((a,b)=>a.name.localeCompare(b.name,'id'));
}
