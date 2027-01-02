import {startOrderSync} from './so-sync.js';
import {catalogueDraftLines} from './catalog-order.js';
import {saveCatalogOrderDraft,catalogOrderDraft,offlineManifest,offlineProduct,updateOfflineCatalog,lockOfflineSales,setPendingOfflineLogout} from './offline-store.js';
const $=id=>document.getElementById(id);
let manifest,page=0,urls=[],serial=0;const selected=new Map();
async function render(){const ticket=++serial;urls.forEach(URL.revokeObjectURL);urls=[];$('catalog').replaceChildren();manifest=await offlineManifest();$('identity').textContent=manifest?'Katalog '+manifest.owner.name+' · Diperbarui '+new Date(manifest.updatedAt).toLocaleString('id-ID'):'';
 if(!manifest){$('status').textContent='Belum ada katalog tersimpan. Saat online, login sebagai sales lalu klik Update SKU Local di SKU Center.';$('count').textContent='';$('previous').disabled=$('next').disabled=true;return;}
 const query=$('search').value.trim().toLowerCase(),products=manifest.products.filter(p=>[p.sku,p.name,p.size,p.color].join(' ').toLowerCase().includes(query));page=Math.min(page,Math.max(0,Math.ceil(products.length/12)-1));$('count').textContent=products.length+' SKU · Halaman '+(page+1);$('previous').disabled=page===0;$('next').disabled=(page+1)*12>=products.length;
 for(const p of products.slice(page*12,page*12+12)){
  const product=await offlineProduct(manifest.generation,p.sku);if(ticket!==serial)return;
  const card=document.createElement('article');card.className='card';const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.className='sku-check';checkbox.setAttribute('aria-label','Pilih '+p.sku);checkbox.checked=selected.has(p.sku);checkbox.onchange=()=>{if(checkbox.checked)selected.set(p.sku,{sku:p.sku,qty:qty.value,unit:unit.value});else selected.delete(p.sku);controls.hidden=!checkbox.checked;$('draft-so').textContent='Buat Draft SO · '+selected.size+' SKU';$('append-so').disabled=selected.size===0;};card.append(checkbox);
  const photoButton=document.createElement('button');photoButton.className='sku-photo-icon';photoButton.setAttribute('aria-label','Lihat foto '+p.sku);
  const photos=product?.photos??[];
  if(photos.length){const img=document.createElement('img'),src=URL.createObjectURL(photos[0].blob);urls.push(src);img.src=src;img.alt=p.name;photoButton.append(img);}else{photoButton.textContent='🖼';}
  photoButton.onclick=()=>showPhotos(p,photos);
  const details=document.createElement('div'),sku=document.createElement('strong'),name=document.createElement('p');sku.textContent=p.sku;name.textContent=p.name;details.append(sku,name);const controls=document.createElement('div');controls.className='sku-quantity-controls';controls.hidden=!selected.has(p.sku);const qtyLabel=document.createElement('label'),unitLabel=document.createElement('label'),qty=document.createElement('input'),unit=document.createElement('select');qtyLabel.textContent='Qty';unitLabel.textContent='Satuan';qty.type='number';qty.min='1';qty.step='1';qty.value=selected.get(p.sku)?.qty??1;qty.setAttribute('aria-label','Qty '+p.sku);unit.setAttribute('aria-label','Satuan '+p.sku);for(const value of ['pcs','lusin','kodi','gros']){const option=document.createElement('option');option.value=value;option.textContent=value;unit.append(option);}unit.value=selected.get(p.sku)?.unit??'pcs';const sync=()=>{if(selected.has(p.sku))selected.set(p.sku,{sku:p.sku,qty:qty.value,unit:unit.value});};qty.oninput=sync;unit.onchange=sync;qtyLabel.append(qty);unitLabel.append(unit);controls.append(qtyLabel,unitLabel);details.append(controls);card.append(photoButton,details);$('catalog').append(card);
 }

}

function showPhotos(product,photos){
 const dialog=document.createElement('dialog');dialog.className='sku-photo-dialog';const title=document.createElement('h2'),close=document.createElement('button'),images=document.createElement('div');title.textContent=product.sku+' · '+product.name;close.textContent='Tutup';close.onclick=()=>dialog.close();dialog.append(title,close,images);const sources=[];
 for(const photo of photos){const image=document.createElement('img'),url=URL.createObjectURL(photo.blob);sources.push(url);image.src=url;image.alt=product.name+' foto '+photo.slot;images.append(image);}
 if(!photos.length){const message=document.createElement('p');message.textContent='Belum ada foto produk.';images.append(message);}
 dialog.addEventListener('close',()=>{sources.forEach(URL.revokeObjectURL);dialog.remove();},{once:true});document.body.append(dialog);dialog.showModal();
}
$('draft-so').onclick=async()=>{try{const lines=catalogueDraftLines([...selected.values()],manifest?.products??[]);await saveCatalogOrderDraft(lines);$('open-draft').hidden=false;$('status').textContent='Draft SO berisi '+lines.length+' SKU tersimpan di gadget. Buka Draft SO Offline untuk mengisi customer, tempo, opsi invoice dan diskon, lalu Simpan Draft.';}catch(error){$('status').textContent=error.message;}};
catalogOrderDraft().then(draft=>{if(draft)$('open-draft').hidden=false;}).catch(()=>{});
$('search').oninput=()=>{page=0;render().catch(error=>$('status').textContent=error.message);};$('previous').onclick=()=>{page--;render();};$('next').onclick=()=>{page++;render();};
$('update').onclick=async()=>{const button=$('update');button.disabled=true;try{$('status').textContent='Mengunduh SKU dan foto…';await updateOfflineCatalog((n,total)=>$('status').textContent='Mengunduh '+n+' / '+total+' SKU…');$('status').textContent='Update SKU Local selesai. Katalog dan foto siap dibuka tanpa internet.';await render();}catch(error){$('status').textContent=(error instanceof TypeError?'Tidak terhubung ke server. Sambungkan internet lalu coba Update SKU Local lagi.':error.message)+' Katalog sebelumnya tetap tersedia.';}finally{button.disabled=false;}};
$('append-so').onclick=async()=>{try{if(!navigator.onLine)throw Error('Tambahkan SKU ke SO memerlukan internet dan login untuk memeriksa otorisasi Admin 1. Pilihan SKU tetap tersedia.');const lines=catalogueDraftLines([...selected.values()],manifest.products);await saveCatalogOrderDraft(lines);location.href='/?catalog-append';}catch(error){$('status').textContent=error.message;}};
$('logout').onclick=async()=>{const button=$('logout');button.disabled=true;try{await lockOfflineSales();await setPendingOfflineLogout(true);try{const response=await fetch('/api/me',{cache:'no-store'});if(response.ok){const session=await response.json();const logout=await fetch('/api/logout',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':session.csrf},body:'{}'});if(logout.ok)await setPendingOfflineLogout(false);}}catch{}location.href='/';}catch(error){$('status').textContent=error.message;button.disabled=false;}};
render().catch(error=>$('status').textContent='Penyimpanan lokal tidak tersedia: '+error.message);

if('BroadcastChannel' in globalThis){const changes=new BroadcastChannel('bbi-catalog');changes.onmessage=()=>render().catch(error=>$('status').textContent=error.message);}

startOrderSync(result=>{if(result.sent)$("status").textContent=result.message;});
