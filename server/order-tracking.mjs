import {shippingHiddenAfter} from './shipping-confirmations.mjs';
// Read-only, whitelisted operational projection. Never expose PO/bill prices or supplier details.
export function orderTracking(state,user,asOf=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())){
 if(!['sales','superadmin'].includes(user.role))return [];
 return state.orders.filter(o=>user.role==='superadmin'||o.salesperson===user.name).map(order=>{
  const pos=state.purchaseOrders.filter(p=>p.orderId===order.id),ids=new Set(pos.map(p=>p.id));
  const bills=state.bills.filter(b=>ids.has(b.poId)&&b.authorizedAt),receipts=state.receipts.filter(r=>ids.has(r.poId));
  const invoices=state.invoices.filter(i=>i.orderId===order.id&&i.authorizedAt);
  const delivery=(state.deliveryConfirmations??[]).find(d=>d.orderId===order.id);
  const shipping=delivery?{date:delivery.date,expedition:delivery.expedition,trackingNumber:delivery.trackingNumber,recordedBy:delivery.recordedBy,at:delivery.at,hideOn:shippingHiddenAfter(delivery.date)}:null;
  const noPurchase=!pos.length&&Array.isArray(order.review)&&!order.review.some(r=>r.shortage>0);
  const approved=pos.filter(p=>p.authorizedBy&&p.authorizedAt),printed=pos.filter(p=>p.printedAt);
  const answered=pos.filter(p=>p.response?.authorizedAt);
  const received=pos.filter(p=>bills.some(b=>b.poId===p.id)&&receipts.some(r=>r.poId===p.id));
  const unavailable=answered.filter(p=>!p.response.lines.some(l=>l.quantityPcs>0));
  const at=rows=>rows.map(r=>r.at??r.authorizedAt??r.printedAt).filter(Boolean).sort().at(-1)??null;
  const stage=(key,label,done,total,detail,date,documents=[])=>({key,label,status:noPurchase&&['po','authorize','print','receive'].includes(key)?'not_required':total>0&&done===total?'done':done>0?'partial':'waiting',detail,at:date,documents});
  const steps=[
   {key:'so',label:'Sales Order tersimpan',status:'done',at:order.history?.[0]?.at??null,detail:'Sales Order diterima sistem; kebutuhan stok diperiksa otomatis.',documents:[order.id]},
   stage('po','Draft PO otomatis',pos.length,Math.max(pos.length,1),noPurchase?'Stok Lebak tersedia; pembelian supplier tidak diperlukan.':pos.length?'Draft dibuat untuk kekurangan stok.':'Menunggu pemeriksaan kebutuhan pembelian.',at(pos.map(p=>({at:p.history?.[0]?.at}))),pos.map(p=>p.id)),
   stage('authorize','PO disimpan & diotorisasi Admin 1',approved.length,pos.length,noPurchase?'Tidak perlu PO.':approved.length+'/'+pos.length+' PO diotorisasi. Cetak hanya tersedia setelah simpan dan otorisasi.',at(approved),approved.map(p=>p.id)),
   stage('print','PO Print / PDF',printed.length,pos.length,noPurchase?'Tidak perlu PO.':printed.length+'/'+pos.length+' PO telah diklik Print / Simpan PDF; belum menjadi bukti supplier menerima pesanan.',at(printed.map(p=>({at:p.printedAt}))),printed.map(p=>p.id)),
   stage('receive','Bills diotorisasi · stok masuk Lebak',received.length,pos.length,noPurchase?'Menggunakan stok yang sudah tersedia di Lebak.':received.length+'/'+pos.length+' PO memiliki bills diotorisasi dan penerimaan barang di Lebak.'+(unavailable.length?' '+unavailable.length+' respons supplier tanpa barang; tidak ada stok masuk.':''),at(receipts),bills.map(b=>b.id)),
   {key:'invoice',label:'Printed Invoice',status:invoices.length?'done':'waiting',at:at(invoices),detail:invoices.length?'Invoice disimpan Admin 2 dan stok Lebak dikurangi. Barang siap kirim. Status Printed Invoice mengikuti otorisasi invoice; pengiriman dikonfirmasi terpisah oleh Admin 3.':'Menunggu Admin 2 memeriksa dan mengotorisasi invoice serta kesiapan stok Lebak.',documents:invoices.map(i=>i.id)}
  ];
  steps.push({key:'shipped',label:'Sudah terkirim',status:shipping?'done':'waiting',at:shipping?.at??null,detail:shipping?'Tanggal kirim '+shipping.date+' · '+shipping.expedition+' · Resi '+shipping.trackingNumber:'Menunggu Admin 3 mengisi tanggal pengiriman, ekspedisi dan nomor resi.',documents:[]});
  const shortagePcs=(state.lossSales??[]).filter(l=>ids.has(l.poId)&&l.supplier!=='BBI / gagal kirim').reduce((s,l)=>s+l.quantityPcs,0);
  const unfulfilledPcs=invoices.reduce((s,i)=>s+(i.customerLossSales??[]).reduce((n,l)=>n+l.quantityPcs,0),0);
  let current,owner;
  if(shipping){current='Sudah terkirim';owner='Ekspedisi';}
  else if(invoices.length){current='Printed Invoice';owner='Admin 3 · catat pengiriman';}
  else if(noPurchase){current='Proses Packing';owner='Admin 2';}
  else if(!pos.length){current='Draft PO';owner='Admin 1';}
  else if(approved.length<pos.length){current='Draft PO';owner='Admin 1';}
  else if(answered.length===pos.length&&(received.length+unavailable.length)===pos.length){current=unavailable.length===pos.length?'Printed PO':'Proses Packing';owner='Admin 2';}
  else if(printed.length<pos.length){current='Draft PO';owner='Admin 1 / Admin 2';}
  else{current='Printed PO';owner='Admin 2';}
  return {orderId:order.id,customer:order.customer,salesperson:order.salesperson,date:order.date,current,owner,shipping,hiddenFromDashboard:Boolean(shipping&&asOf>=shipping.hideOn),steps,shortagePcs,unfulfilledPcs,invoiceIssued:invoices.length>0,needsPurchase:!noPurchase,awaitingInvoice:!invoices.length&&(noPurchase||(answered.length===pos.length&&pos.length>0&&received.length+unavailable.length===pos.length)),lastUpdated:steps.map(s=>s.at).filter(Boolean).sort().at(-1)??null};
 }).sort((a,b)=>b.date.localeCompare(a.date)||b.orderId.localeCompare(a.orderId));
}
