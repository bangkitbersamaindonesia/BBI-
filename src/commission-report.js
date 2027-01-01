import {documentBalance} from './payments-model.js';
import {validAgingDate} from './ar-aging-model.js';
const min=(a,b)=>a<b?a:b;
const round=(n,d)=>(n+d/2n)/d;
export function commissionMonth(month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month??'')||month.startsWith('0000'))throw Error('Pilih bulan komisi yang valid.');
 const start=month+'-01',date=new Date(start+'T00:00:00Z');date.setUTCMonth(date.getUTCMonth()+1);date.setUTCDate(0);return {month,start,end:date.toISOString().slice(0,10)};
}
export function commissionPeriod(month,frequency='monthly'){
 if(!['monthly','quarterly'].includes(frequency))throw Error('Jenis komisi tidak valid.');
 const period=commissionMonth(month);if(frequency==='quarterly'){
 const endMonth=Number(month.slice(5));if(endMonth%3!==0)throw Error('Pilih akhir kuartal: Maret, Juni, September atau Desember.');
 period.start=month.slice(0,5)+String(endMonth-2).padStart(2,'0')+'-01';
 }
 return {...period,frequency,ratePercent:frequency==='quarterly'?1:2};
}
export function commissionReport(state,month,asOf,frequency='monthly'){
 const period=commissionPeriod(month,frequency);asOf??=period.end;if(!validAgingDate(asOf))throw Error('Tanggal laporan tidak valid.');const through=asOf<period.end?asOf:period.end;
 const records=[];
 for(const invoice of state.invoices){
  if(!validAgingDate(invoice.date)||invoice.date>through)continue;
  const payments=(state.payments??[]).filter(p=>p.type==='customer'&&p.sourceId===invoice.id&&BigInt(p.amount)>0n&&validAgingDate(p.date)&&p.date>=invoice.date&&p.date<=through);
  if(!payments.length)continue;
  const credits=(state.credits??[]).filter(c=>c.type==='customer'&&c.sourceId===invoice.id&&validAgingDate(c.date)&&c.date>=invoice.date&&c.date<=through);
  const writeOffs=(state.writeOffs??[]).filter(w=>w.type==='customer'&&w.sourceId===invoice.id&&validAgingDate(w.date)&&w.date>=invoice.date&&w.date<=through);
  const applications=(state.creditApplications??[]).filter(a=>a.type==='customer'&&a.documentId===invoice.id&&validAgingDate(a.date)&&a.date<=through);
  const dates=[...new Set([...payments,...credits,...writeOffs,...applications].map(p=>p.date))].sort();
  let settled;
  for(const date of dates){
   const snapshot={...state,payments:payments.filter(p=>p.date<=date),credits:credits.filter(c=>c.date<=date),writeOffs:writeOffs.filter(w=>w.date<=date),creditApplications:applications.filter(a=>a.date<=date)};
   const balance=documentBalance(snapshot,'customer',invoice.id);
   if(balance.remaining!==0n)continue;
   const netGoods=BigInt(invoice.total)-snapshot.credits.reduce((s,c)=>s+BigInt(c.total),0n),eligibleCash=min(balance.paid,balance.due);
   if(date>=period.start&&date<=through&&balance.due>0n&&eligibleCash>0n){
    const order=state.orders.find(o=>o.id===invoice.orderId),salesperson=invoice.salesperson??order?.salesperson??'Tanpa sales';
    settled={invoiceId:invoice.id,orderId:invoice.orderId,customer:invoice.customer,salesperson,invoiceDate:invoice.date,paidDate:date,invoiceAmount:balance.total.toString(),cashPaid:balance.paid.toString(),writeOff:balance.writtenOff.toString(),creditApplied:balance.creditNoteApplied.toString(),basis:round(eligibleCash*netGoods,balance.due).toString()};
   }
   // Count once per commission stream in the period of first settlement.
   break;
  }
  if(settled)records.push(settled);
 }
 const groups=new Map((state.users??[]).filter(u=>u.role==='sales').map(u=>[u.name,{salesperson:u.name,invoiceCount:0,cashPaid:0n,basis:0n,commission:0n}]));
 for(const r of records){const row=groups.get(r.salesperson)??{salesperson:r.salesperson,invoiceCount:0,cashPaid:0n,basis:0n,commission:0n};row.invoiceCount++;row.cashPaid+=BigInt(r.cashPaid);row.basis+=BigInt(r.basis);groups.set(r.salesperson,row);}
 const rows=[...groups.values()].sort((a,b)=>a.salesperson.localeCompare(b.salesperson,'id'));for(const row of rows)row.commission=round(row.basis*BigInt(period.ratePercent),100n);
 const history=(state.checks??[]).filter(c=>c.purpose==='sales-commission'&&c.commissionMonth===month&&(c.commissionFrequency??'monthly')===frequency);
 for(const row of rows){row.paid=history.filter(c=>c.salesperson===row.salesperson).reduce((s,c)=>s+BigInt(c.amount),0n);row.remaining=row.commission-row.paid;}
 return {history,totalPaid:rows.reduce((s,r)=>s+r.paid,0n),kind:'commission',...period,asOf:through,rows,records:records.sort((a,b)=>a.salesperson.localeCompare(b.salesperson,'id')||a.paidDate.localeCompare(b.paidDate)||a.invoiceId.localeCompare(b.invoiceId)),invoiceCount:records.length,totalCash:rows.reduce((s,r)=>s+r.cashPaid,0n),totalBasis:rows.reduce((s,r)=>s+r.basis,0n),totalCommission:rows.reduce((s,r)=>s+r.commission,0n)};
}
