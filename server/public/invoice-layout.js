import {paymentDueDate} from './payment-due-date.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>'Rp '+BigInt(v??0).toLocaleString('id-ID');
const info=(label,value)=>'<label>'+esc(label)+'<div class="invoice-value">'+esc(value||'—')+'</div></label>';
export function invoiceIdentity(customer,source,{date='',number='',letterhead='B',dueDate=''}={}){
 return '<div class="invoice-customer-band"><strong>Nama toko / customer</strong><span>'+esc(customer?.name??source.customer)+'</span><span>'+(letterhead==='A'?'BANGKIT BERSAMA INDONESIA':'BBI')+'</span></div><div class="invoice-document-head"><h2>Invoice</h2><div class="invoice-date-box">'+info('Tanggal invoice',date)+info('No. Invoice',number||'Otomatis saat disimpan')+'</div>'+info('Alamat tagihan',customer?.billingAddress??customer?.address)+info('Alamat kirim',customer?.shippingAddress??customer?.address)+'</div><div class="invoice-meta">'+info('Sumber Sales Order',source.orderId??source.id)+info('Term of payment',source.paymentTerms??customer?.terms)+info('Sales',source.salesperson??customer?.salesperson)+'<label>Jatuh tempo<div class="invoice-value invoice-due-date">'+esc(dueDate||'Dihitung dari tanggal invoice')+'</div></label>'+'</div>';
}
export function enhanceInvoiceDraft(editor,{order,customer,products,creditNotes=[]}){
 editor.classList.add('invoice-sheet');editor.querySelector(':scope > h2').remove();
 const form=editor.querySelector('form'),fields=form.querySelector('.fields');
 const identity=document.createElement('div');identity.innerHTML=invoiceIdentity(customer,order,{letterhead:order.letterhead});form.prepend(identity);
 const date=form.querySelector('[name=date]');date.closest('label').classList.add('invoice-date-input');identity.querySelector('.invoice-date-box').firstElementChild.replaceWith(date.closest('label'));
 const toolbar=document.createElement('div');toolbar.className='invoice-toolbar';form.prepend(toolbar);
 const save=form.querySelector('[type=submit]'),cancel=form.querySelector('.cancel');toolbar.append(save,cancel);cancel.textContent='Kembali ke daftar';form.querySelector('.actions').remove();
 fields.classList.add('invoice-options');
 const h3=form.querySelector('h3');h3.textContent='Rincian barang';
 const scroll=document.createElement('div');scroll.className='invoice-lines-scroll';const lines=form.querySelector('.lines');lines.before(scroll);scroll.append(lines);lines.classList.add('invoice-lines');
 lines.insertAdjacentHTML('beforebegin','<div class="invoice-line-head"><span>Quantity (pcs)</span><span>Kode SKU</span><span>Deskripsi barang</span><span>U/M</span><span>Harga / pcs</span><span>Sub total</span><span></span></div>');
 const summary=document.createElement('div');summary.className='invoice-totals';form.querySelector('.add-line').after(summary);
 function update(){
  identity.querySelector('.invoice-due-date').textContent=paymentDueDate(date.value,order.paymentTerms??customer?.terms)??'Pilih tanggal invoice';
  let subtotal=0n;let valid=true;const raw=form.querySelector('[name=discountPercent]').value;const m=/^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(raw);const rate=m?BigInt(m[1])*100n+BigInt((m[2]??'').padEnd(2,'0')):10001n;if(rate>10000n)valid=false;
  for(const row of lines.querySelectorAll('.line')){
   if(!row.querySelector('.invoice-description')){const description=document.createElement('span');description.className='invoice-description';const unit=document.createElement('span');unit.className='invoice-unit';unit.textContent='pcs';const amount=document.createElement('output');amount.className='invoice-line-amount';row.append(description,unit,amount);}
   const p=products.find(p=>p.sku===row.querySelector('select').value);row.querySelector('.invoice-description').textContent=p?.name??'';
   const inputs=row.querySelectorAll('input');let amount=null;if(valid&&/^\d+$/.test(inputs[0].value)&&/^\d+$/.test(inputs[1].value))amount=((BigInt(inputs[1].value)*(10000n-rate)+5000n)/10000n)*BigInt(inputs[0].value);else valid=false;
   row.querySelector('.invoice-line-amount').textContent=amount===null?'—':money(amount);subtotal+=amount??0n;
  }
  if(!valid){summary.textContent='Lengkapi qty, harga dan diskon yang valid untuk melihat total.';return;}
  const dpp=(subtotal*11n+6n)/12n,ppn=order.letterhead==='A'?(dpp*12n+50n)/100n:0n;
  const rows=[['Sub total barang',subtotal],...(rate>0n?[['Diskon diterapkan',raw+'%']]:[]),...(order.letterhead==='A'?[['DPP nilai lain2',dpp],['PPN 12%',ppn]]:[]),['Jumlah yang harus dibayar',subtotal+ppn]];
  const available=creditNotes.filter(n=>n.type==='customer'&&n.party===order.customer&&n.date<=date.value).reduce((s,n)=>s+BigInt(n.remaining),0n),used=available<subtotal+ppn?available:subtotal+ppn;rows.push(['Nota kredit tersedia',available],['Potongan nota kredit',-used],['Harus dibayar setelah nota kredit',subtotal+ppn-used]);
  summary.innerHTML=rows.map(([label,value])=>'<div><span>'+esc(label)+'</span><strong>'+esc(typeof value==='string'?value:money(value))+'</strong></div>').join('');
 }
 editor.addEventListener('input',update);editor.addEventListener('change',update);editor.addEventListener('click',()=>queueMicrotask(update));
 new MutationObserver(update).observe(lines,{childList:true});update();
 return update;
}
export function invoiceDetailHtml(doc,customer,products){
 const due=BigInt(doc.amountDueAfterReturns??doc.amountDue??doc.total),remaining=BigInt(doc.remaining??due),net=BigInt(doc.total)-BigInt(doc.returnTotal??0),tax=due-net;
 return invoiceIdentity(customer,doc,{date:doc.date,number:doc.id,letterhead:doc.letterhead,dueDate:doc.dueDate})+'<p class="invoice-status">'+esc(doc.status)+' · Diotorisasi: '+esc(doc.authorizedBy??doc.issuedBy)+' · Gudang Lebak</p><div class="scroll"><table class="invoice-item-table"><thead><tr><th>Quantity</th><th>Kode SKU</th><th>Deskripsi barang</th><th>U/M</th><th>Harga / pcs</th><th>Sub total</th></tr></thead><tbody>'+doc.lines.map(l=>'<tr><td>'+esc(l.quantityPcs)+'</td><td>'+esc(l.sku)+'</td><td>'+esc(l.name??products.find(p=>p.sku===l.sku)?.name)+'</td><td>pcs</td><td>'+money(l.price)+'</td><td>'+money(l.subtotal)+'</td></tr>').join('')+'</tbody></table></div><div class="invoice-totals">'+[['Sub total barang',doc.total],['Barang retur',-BigInt(doc.returnTotal??0)],['Sub total setelah retur',net],...(doc.letterhead==='A'?[['DPP nilai lain2',(net*11n+6n)/12n],['PPN 12%',tax]]:[]),['Jumlah yang harus dibayar',due],['Nota kredit terpakai',-BigInt(doc.creditNoteApplied??0)],['Pembayaran / penyelesaian',due-remaining-BigInt(doc.creditNoteApplied??0)],['Sisa tagihan',remaining]].map(([label,value])=>'<div><span>'+esc(label)+'</span><strong>'+money(value)+'</strong></div>').join('')+'</div>';
}
