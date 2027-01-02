const CACHE='bbi-catalog-shell-v10';
const SHELL=['/offline-catalog.html','/offline-catalog.css','/offline-catalog.js','/offline-store.js','/catalog-order.js','/offline-order.html','/offline-order.js','/offline-order-model.js','/so-sync.js','/sales-order-form.js','/app.css'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('bbi-catalog-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{const url=new URL(event.request.url);if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
 if(event.request.mode==='navigate'&&(url.pathname==='/'||url.pathname==='/offline-catalog.html'||url.pathname==='/offline-order.html')){event.respondWith(fetch(event.request).catch(()=>caches.match(url.pathname==='/offline-order.html'?'/offline-order.html':'/offline-catalog.html')));return;}
 if(SHELL.includes(url.pathname))event.respondWith(fetch(event.request).catch(()=>caches.match(url.pathname)));
});
