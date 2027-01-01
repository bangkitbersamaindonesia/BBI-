import {averageDaysToPay} from '../src/average-pay-model.js';
import {documentBalance} from '../src/payments-model.js';
import {validAgingDate} from '../src/ar-aging-model.js';
import {customerKey} from '../src/customer-center-model.js';

export function averagePayDetail(state,asOf){
 if(!validAgingDate(asOf))throw Error('Tanggal laporan tidak valid.');
 const start=asOf.slice(0,4)+'-01-01';
 const snapshot={...state,creditApplications:(state.creditApplications??[]).filter(a=>a.date<=asOf),invoices:state.invoices.filter(i=>validAgingDate(i.date)&&i.date>=start&&i.date<=asOf),payments:(state.payments??[]).filter(p=>p.date<=asOf),credits:(state.credits??[]).filter(c=>c.date<=asOf),writeOffs:(state.writeOffs??[]).filter(w=>w.date<=asOf)};
 const paid=new Map(averageDaysToPay(snapshot).flatMap(c=>c.documents.map(d=>[d.id,d])));
 const groups=new Map();let totalAmount=0n,totalDays=0,paidCount=0;
 for(const invoice of snapshot.invoices){
  const key=customerKey(invoice.customer);if(!groups.has(key))groups.set(key,{name:invoice.customer,documents:[],totalAmount:0n,totalDays:0,paidCount:0,averageDays:null});
  const group=groups.get(key),balance=documentBalance(snapshot,'customer',invoice.id),payment=paid.get(invoice.id),order=(state.orders??[]).find(o=>o.id===invoice.orderId);
  group.documents.push({id:invoice.id,type:'Invoice',dueDate:invoice.dueDate??null,memo:invoice.memo??invoice.notes??order?.notes??'',account:'Accounts Receivable',amount:balance.total,date:invoice.date,paidDate:payment?.paidDate??null,days:payment?.days??null,settlementKind:payment?.settlementKind??null,status:balance.status});
  group.totalAmount+=balance.total;totalAmount+=balance.total;
  if(payment){group.totalDays+=payment.days;group.paidCount++;totalDays+=payment.days;paidCount++;}
 }
 const rows=[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'id'));
 for(const row of rows){row.documents.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));row.averageDays=row.paidCount?row.totalDays/row.paidCount:null;}
 return {kind:'average-pay',year:Number(asOf.slice(0,4)),start,asOf,rows,totalAmount,totalDays,paidCount,averageDays:paidCount?totalDays/paidCount:null};
}
