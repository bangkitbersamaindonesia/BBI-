const DB='bbi-sales-catalog-v1';
function open(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB,2);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('meta'))r.result.createObjectStore('meta');if(!r.result.objectStoreNames.contains('products'))r.result.createObjectStore('products');if(!r.result.objectStoreNames.contains('orders'))r.result.createObjectStore('orders');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function transaction(store,mode,action){const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(store,mode);let result;const request=action(tx.objectStore(store));if(request)request.onsuccess=()=>result=request.result;tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error??Error('Penyimpanan dibatalkan.'));});}finally{db.close();}}
export const offlineManifest=()=>transaction('meta','readonly',s=>s.get('active'));
export const offlineProduct=(generation,sku)=>transaction('products','readonly',s=>s.get(generation+':'+sku));
async function removeGeneration(generation){await transaction('products','readwrite',store=>{const r=store.openCursor();r.onsuccess=()=>{const cursor=r.result;if(cursor){if(String(cursor.key).startsWith(generation+':'))cursor.delete();cursor.continue();}};});}
function announce(){if('BroadcastChannel' in globalThis){const channel=new BroadcastChannel('bbi-catalog');channel.postMessage('changed');channel.close();}}
async function json(path){const response=await fetch(path,{cache:'no-store'});if(!response.ok){const error=Error(response.status===401?'Sesi berakhir. Login kembali untuk Update SKU Local.':'Update SKU Local gagal ('+response.status+').');error.status=response.status;throw error;}return response.json();}
async function update(progress=()=>{}){
 if(!isSecureContext||!('serviceWorker' in navigator)||!('indexedDB' in globalThis))throw Error('Katalog offline memerlukan HTTPS atau localhost dan browser yang mendukung penyimpanan lokal.');
 if(await pendingOfflineLogout()){const session=await json('/api/me').catch(()=>null);if(session){const response=await fetch('/api/logout',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':session.csrf},body:'{}'});if(!response.ok)throw Error('Silakan buka ERP dan login kembali sebelum Update SKU Local.');}await setPendingOfflineLogout(false);throw Object.assign(Error('Silakan login sebagai sales sebelum Update SKU Local.'),{status:401});}
 await navigator.serviceWorker.register('/catalog-sw.js');let timer;try{await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Persiapan offline gagal. Pastikan koneksi aktif lalu coba lagi.')),20000);})]);}finally{clearTimeout(timer);}
 const data=await json('/api/offline-catalog');const previous=await offlineManifest();
 const generation=crypto.randomUUID();let count=0;
 try{
  for(const product of data.products){const photos=[];for(const photo of product.photos){const response=await fetch('/api/attachments/'+encodeURIComponent(photo.id),{cache:'no-store'});if(!response.ok||!response.headers.get('content-type')?.startsWith('image/'))throw Error('Foto '+product.sku+' gagal diunduh. Coba Update SKU Local lagi.');photos.push({slot:photo.slot,blob:await response.blob()});}await transaction('products','readwrite',s=>s.put({...product,photos},generation+':'+product.sku));progress(++count,data.products.length);}
  const session=await json('/api/me');if(session.user.role!=='sales'||session.user.id!==data.owner.id)throw Error('Akun berubah. Login kembali sebelum Update SKU Local.');
  const manifest={...data,generation,products:data.products.map(({photos,...p})=>p)};
  await transaction('meta','readwrite',s=>{s.put(manifest,'active');});
  if(previous)await removeGeneration(previous.generation);await cacheOfflineSalesContext().catch(()=>{});announce();navigator.storage?.persist?.().catch(()=>{});return manifest;
 }catch(error){await removeGeneration(generation).catch(()=>{});throw error;}
}

const exclusive=action=>navigator.locks?navigator.locks.request("bbi-catalog-update",action):action();
export const updateOfflineCatalog=progress=>exclusive(()=>update(progress));
export const pendingOfflineLogout=()=>transaction('meta','readonly',s=>s.get('pendingLogout'));
export const setPendingOfflineLogout=value=>transaction('meta','readwrite',s=>value?s.put(true,'pendingLogout'):s.delete('pendingLogout'));
export const catalogOrderDraft=()=>transaction('meta','readonly',s=>s.get('salesOrderDraft'));
export const saveCatalogOrderDraft=lines=>{const draft={id:crypto.randomUUID(),createdAt:new Date().toISOString(),lines:lines.map(({sku,qty,unit})=>({sku,qty,unit}))};return transaction('meta','readwrite',s=>s.put(draft,'salesOrderDraft')).then(()=>draft);};
export async function clearCatalogOrderDraft(id){await transaction('meta','readwrite',store=>{const r=store.get('salesOrderDraft');r.onsuccess=()=>{if(r.result?.id===id)store.delete('salesOrderDraft');};});}
export async function cacheOfflineSalesContext(){const context=await json('/api/offline-sales-context');await transaction('meta','readwrite',s=>{s.put(context,'salesContext:'+context.owner.id);s.put(context.owner.id,'salesUnlocked');});return context;}
export async function offlineSalesContext(){const id=await transaction('meta','readonly',s=>s.get('salesUnlocked'));return id?transaction('meta','readonly',s=>s.get('salesContext:'+id)):null;}
export const lockOfflineSales=async()=>{await transaction('meta','readwrite',s=>s.delete('salesUnlocked'));announce();};
export const queuedSalesOrders=ownerId=>transaction('orders','readonly',s=>s.getAll()).then(rows=>rows.filter(row=>row.ownerId===ownerId).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)));
export const putQueuedSalesOrder=order=>transaction('orders','readwrite',s=>s.put(order,order.id));
export async function queueSalesOrder(owner,payload){const id=crypto.randomUUID();const order={id,requestId:'offline-so-'+id,ownerId:owner.id,ownerName:owner.name,payload:structuredClone(payload),status:'pending',createdAt:new Date().toISOString()};await putQueuedSalesOrder(order);announce();return order;}
