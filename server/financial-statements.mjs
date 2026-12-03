import {financialReport,reportPeriod} from '../src/financial-reports-model.js';

export function financialStatement(state,kind,preset,asOf,custom){
 if(!['balance-sheet','profit-loss'].includes(kind))throw Error('Jenis laporan keuangan tidak valid.');
 const period=reportPeriod(preset,asOf,custom);
 const current=financialReport(state,period.start,period.end),previous=financialReport(state,period.previousStart,period.previousEnd);
 const rows=[];
 const row=(label,read,style='detail')=>rows.push({label,style,current:read(current),previous:read(previous)});
 const section=label=>rows.push({label,style:'section'});
 const value=(r,key)=>r.balances[key]??0n;
 const accounts=(prefix,source)=>{
  const keys=[...new Set([...Object.keys(current[source]),...Object.keys(previous[source])])].filter(k=>k.startsWith(prefix)).sort();
  for(const key of keys){const id=key.slice(prefix.length),account=state.accounts.find(a=>a.id===id);row(account?.name??id,r=>r[source][key]??0n);}
 };
 if(kind==='balance-sheet'){
  section('ASET');section('Aset Lancar');accounts('bank:','balances');row('Total Kas dan Bank',r=>r.bank,'subtotal');
  row('Piutang Usaha',r=>value(r,'ar'));row('Persediaan Barang',r=>value(r,'inventory'));row('Lebih Bayar PPN',r=>r.ppnAsset);
  row('Total Aset Lancar',r=>r.assets,'subtotal');row('TOTAL ASET',r=>r.assets,'total');
  section('LIABILITAS DAN EKUITAS');section('Liabilitas Jangka Pendek');
  row('Utang Usaha',r=>value(r,'ap'));row('Utang PPN',r=>r.ppnLiability);row('Total Liabilitas',r=>r.liabilities,'subtotal');
  section('Ekuitas');row('Modal / Saldo Awal Ekuitas',r=>value(r,'openingEquity'));row('Akumulasi Laba / (Rugi)',r=>r.accumulatedProfit);row('Total Ekuitas',r=>r.equity,'subtotal');
  row('TOTAL LIABILITAS DAN EKUITAS',r=>r.liabilities+r.equity,'total');
  row('Selisih Neraca',r=>r.difference,'check');
 }else{
  section('PENDAPATAN');row('Penjualan Bersih',r=>r.revenue);row('Total Pendapatan',r=>r.revenue,'subtotal');
  section('HARGA POKOK PENJUALAN');row('Harga Pokok Penjualan',r=>r.cogs);row('LABA KOTOR',r=>r.grossProfit,'total');
  section('BEBAN OPERASIONAL');accounts('expense:','period');row('Total Beban Operasional',r=>r.expenses,'subtotal');row('LABA / (RUGI) OPERASIONAL',r=>r.grossProfit-r.expenses,'subtotal');
  section('PENDAPATAN LAIN-LAIN');accounts('income:','period');row('Pendapatan Lainnya',r=>r.period.otherIncome??0n);row('Total Pendapatan Lain-lain',r=>r.otherIncome,'subtotal');
  row('LABA / (RUGI) BERSIH',r=>r.netProfit,'total');
 }
 return {kind,title:kind==='balance-sheet'?'Balance Sheet':'Profit & Loss',company:'PT Bangkit Bersama Indonesia',currency:'IDR',period,rows};
}
