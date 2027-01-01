import {costPool,roundRatio,COST_SCALE,commitCostPools} from './margin-model.js';
import {availablePcs} from './sales-model.js';
import {invoiceTaxAmounts} from './invoice-preview-model.js';
import {validDate} from './supplier-model.js';
const key=v=>String(v??'').trim().toLocaleLowerCase('id-ID');
const integer=(v,label)=>{if(!/^\d+$/.test(String(v??''))||!Number.isSafeInteger(Number(v)))throw Error(label+' harus rupiah/pcs bulat tidak negatif.');return Number(v);};
export function creditNoteRemaining(store,note,asOf='9999-12-31'){
 return BigInt(note.amount)- (store.creditApplications??[]).filter(a=>a.noteId===note.id&&a.date<=asOf).reduce((s,a)=>s+BigInt(a.amount),0n);
}
export function creditNoteBalance(store,type,party,asOf='9999-12-31'){
 return (store.creditNotes??[]).filter(n=>n.type===type&&key(n.party)===key(party)&&n.date<=asOf).reduce((s,n)=>s+creditNoteRemaining(store,n,asOf),0n);
}
export function creditApplied(store,type,id,asOf='9999-12-31'){
 return (store.creditApplications??[]).filter(a=>a.type===type&&a.documentId===id&&a.date<=asOf).reduce((s,a)=>s+BigInt(a.amount),0n);
}
export function applyCreditNotes(store,type,doc){
 if((store.creditApplications??[]).some(a=>a.type===type&&a.documentId===doc.id))throw Error('Nota kredit dokumen sudah dialokasikan.');
 const party=doc[type==='customer'?'customer':'supplier'];let remaining=BigInt(doc.amountDue??doc.total);const applications=[];
 const notes=(store.creditNotes??[]).filter(n=>n.type===type&&key(n.party)===key(party)&&n.date<=doc.date).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 for(const note of notes){const balance=creditNoteRemaining(store,note);if(balance<0n)throw Error('Saldo nota kredit tidak valid.');const amount=balance<remaining?balance:remaining;if(amount>0n){applications.push({id:'CA-'+type+'-'+doc.id+'-'+note.id,noteId:note.id,type,party,documentId:doc.id,date:doc.date,amount:amount.toString()});remaining-=amount;}if(!remaining)break;}
 store.creditApplications??=[];store.creditApplications.push(...applications);doc.creditNoteApplied=applications.reduce((s,a)=>s+BigInt(a.amount),0n).toString();if(remaining===0n)doc.status='LUNAS';return applications;
}
export function requestCreditReturn(store,type,input,actor){
 const required=type==='customer'?'admin3':type==='supplier'?'admin1':null;if(!required||![required,'superadmin'].includes(actor.role))throw Error('Peran tidak dapat membuat retur ini.');
 const party=(type==='customer'?store.customers:store.vendors).find(p=>key(p.name)===key(input.party)&&p.active!==false);if(!party)throw Error('Pilih toko / supplier aktif.');
 if(!validDate(input.date))throw Error('Tanggal retur tidak valid.');const reason=String(input.reason??'').trim();if(!reason||reason.length>500)throw Error('Isi keterangan retur maksimal 500 karakter.');
 if(type==='customer'&&!['A','B'].includes(input.letterhead))throw Error('Pilih retur toko A (PPN) atau B (tanpa PPN).');
 if(!input.lines?.length)throw Error('Pilih minimal satu SKU.');const seen=new Set();let total=0n;
 const lines=input.lines.map(l=>{const p=store.products.find(p=>p.sku===l.sku);if(!p||seen.has(l.sku)||l.selected!==true)throw Error('Centang SKU valid tanpa duplikat.');seen.add(l.sku);const quantityPcs=integer(l.quantityPcs,'Qty');if(quantityPcs<=0)throw Error('Qty retur harus positif.');const price=integer(type==='customer'?p.sellingPrice:p.purchasePrice,'Harga master');const subtotal=BigInt(quantityPcs)*BigInt(price);total+=subtotal;return {sku:p.sku,name:p.name,size:p.size,color:p.color,quantityPcs,price,subtotal:subtotal.toString()};});
 if(total>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Nilai retur melebihi batas aman.');
 const tax=type==='customer'?(input.letterhead==='A'?invoiceTaxAmounts(total).ppn:0n):BigInt(integer(input.ppnAmount,'PPN supplier'));
 if(total+tax>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Nilai nota kredit melebihi batas aman.');
 const record={id:'RET-NK-'+String(store.returns.length+1).padStart(6,'0'),creditNoteReturn:true,type,sourceId:null,party:party.name,date:input.date,reason,requestedBy:actor.name,letterhead:type==='customer'?input.letterhead:null,warehouseId:'lebak',lines,total:total.toString(),ppnAmount:tax.toString(),amount:(total+tax).toString(),status:'Menunggu Admin 1',history:[{action:'Retur tanpa dokumen asal diajukan',by:actor.name,at:new Date().toISOString()}]};
 store.returns.push(record);return record;
}
export function decideCreditReturn(store,id,input,actor){
 if(!['admin1','superadmin'].includes(actor.role))throw Error('Otorisasi retur hanya Admin 1.');const record=store.returns.find(r=>r.id===id&&r.creditNoteReturn);if(!record||record.status!=='Menunggu Admin 1')throw Error('Retur tidak ditemukan atau sudah diputuskan.');
 const note=String(input.note??'').trim();if(!note||note.length>500)throw Error('Isi catatan keputusan maksimal 500 karakter.');if(!['approve','reject'].includes(input.decision))throw Error('Keputusan tidak valid.');
 if(input.decision==='reject'){record.status='Ditolak';record.history.push({action:'Ditolak: '+note,by:actor.name,at:new Date().toISOString()});return record;}
 if(input.physicalConfirmed!==true)throw Error('Konfirmasikan barang fisik dan nilai nota kredit.');
 const pools={};let cost=0n;const lines=record.lines.map(l=>{const pool=costPool(store,l.sku),qty=l.quantityPcs;let micros;
  if(record.type==='supplier'){if(availablePcs(store,l.sku,'lebak')<qty||pool.quantityPcs<qty)throw Error('Stok bebas '+l.sku+' di Gudang Lebak tidak cukup.');micros=roundRatio(BigInt(pool.valueMicros)*BigInt(qty),BigInt(pool.quantityPcs));}
  else micros=pool.quantityPcs?roundRatio(BigInt(pool.valueMicros)*BigInt(qty),BigInt(pool.quantityPcs)):BigInt(qty)*BigInt(store.products.find(p=>p.sku===l.sku).purchasePrice)*COST_SCALE;
  const quantityPcs=pool.quantityPcs+(record.type==='customer'?qty:-qty);if(!Number.isSafeInteger(quantityPcs))throw Error('Stok melebihi batas aman.');pools[l.sku]={quantityPcs,valueMicros:(BigInt(pool.valueMicros)+(record.type==='customer'?micros:-micros)).toString()};const costTotal=roundRatio(micros,COST_SCALE);cost+=costTotal;return {...l,costMicros:micros.toString(),costTotal:costTotal.toString()};});
 if(cost>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Nilai persediaan retur melebihi batas aman.');
 const at=new Date().toISOString(),credit={id:'NK-'+(record.type==='customer'?'C':'S')+'-'+String((store.creditNotes??[]).length+1).padStart(6,'0'),returnId:id,type:record.type,party:record.party,date:record.date,letterhead:record.letterhead,warehouseId:'lebak',lines,total:record.total,ppnAmount:record.ppnAmount,amount:record.amount,costTotal:cost.toString(),approvedBy:actor.name,reason:record.reason,at};
 for(const l of lines){let balance=store.balances.find(b=>b.sku===l.sku&&b.warehouseId==='lebak');if(!balance){balance={sku:l.sku,warehouseId:'lebak',quantityPcs:0};store.balances.push(balance);}const delta=record.type==='customer'?l.quantityPcs:-l.quantityPcs;balance.quantityPcs+=delta;store.movements.push({sourceId:id,creditId:credit.id,kind:record.type==='customer'?'customer_return':'supplier_return',sku:l.sku,warehouseId:'lebak',quantityDelta:delta,at});}
 commitCostPools(store,pools);store.creditNotes??=[];store.creditNotes.push(credit);record.status='Disetujui';record.creditId=credit.id;record.approvedBy=actor.name;record.history.push({action:'Disetujui; nota kredit '+credit.id+' diterbitkan: '+note,by:actor.name,at});return record;
}
