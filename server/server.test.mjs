import {exportSkuFile} from './sku-transfer.mjs';
import {financialReport} from '../src/financial-reports-model.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPairSync,sign} from 'node:crypto';
import {openDatabase,initialState,readState,encode,verifyAudit,backupDatabase} from './database.mjs';
import {createApp,saveUser} from './app.mjs';
import {configuration,cloudflareValidator,passwordHash,passwordMatches} from './security.mjs';
import {syncLedger} from './ledger.mjs';
const config={production:false,origin:'http://127.0.0.1:5181',issuer:'',audience:''};
const password='Testing-only-long-password-2026';let sequence=0;
async function request(app,path,{method='GET',input,headers={}}={}){
 const req=Readable.from(input===undefined?[]:[Buffer.from(JSON.stringify(input))]);Object.assign(req,{method,url:path,headers:{...(method==='POST'?{'content-type':'application/json',origin:config.origin}:{}),...headers}});
 return new Promise(resolve=>{const responseHeaders={};const res={headersSent:false,setHeader(k,v){responseHeaders[k.toLowerCase()]=v;},writeHead(status,h={}){this.status=status;this.headersSent=true;for(const[k,v]of Object.entries(h))responseHeaders[k.toLowerCase()]=v;},end(bytes){let body;try{body=JSON.parse(bytes?.toString()??'null');}catch{body=bytes;}resolve({status:this.status,headers:responseHeaders,body});}};app.emit('request',req,res);});
}
async function fixture(file=':memory:'){
 const db=openDatabase(file);db.prepare('UPDATE state SET body=? WHERE id=1').run(encode(initialState(true)));syncLedger(db,readState(db).state);
 for(const [username,name,role]of [['doni','Doni','sales'],['lutfi','Lutfi','sales'],['admin1','Admin 1','admin1'],['admin2','Admin 2','admin2'],['admin3','Admin 3','admin3'],['super','Admin Super','superadmin']])await saveUser(db,{username,name,role,password,email:username+'@example.com'},'test');
 const app=createApp(db,config);
 const login=async username=>{const r=await request(app,'/api/login',{method:'POST',input:{username,password}});assert.equal(r.status,200,encode(r.body));return {cookie:r.headers['set-cookie'].split(';')[0],'x-csrf-token':r.body.csrf};};
 const command=async(headers,action,input,extra={})=>request(app,'/api/command',{method:'POST',headers,input:{revision:readState(db).revision,requestId:'request-'+String(++sequence).padStart(16,'0'),action,input:action==='invoice.issue'?{paymentAccountChoice:'DANNY',...input}:input,...extra}});
 return {db,app,login,command};
}
test('password hashing and production configuration fail closed',async()=>{
 const h=await passwordHash(password);assert(!h.includes(password));assert(await passwordMatches(password,h));assert(!await passwordMatches('incorrect',h));assert(await passwordMatches('short',await passwordHash('short')));await assert.rejects(passwordHash(''));await assert.rejects(passwordHash('x'.repeat(257)));
 assert.throws(()=>configuration({NODE_ENV:'production'}));assert.throws(()=>configuration({APP_ORIGIN:'http://example.com'}));assert.throws(()=>configuration({NODE_ENV:'production',APP_ORIGIN:'https://erp.example.com',CF_ACCESS_ISSUER:'https://attacker.example',CF_ACCESS_AUD:'aud'}));
});
test('login, CSRF, private origin, logout and revoked sessions',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const h=await f.login('doni');assert.match(h.cookie,/bbi_session=/);assert.equal((await request(f.app,'/api/state')).status,401);
 assert.equal((await f.command({...h,origin:'https://bad.example'},'so.create',{})).status,403);assert.equal((await f.command({...h,'x-csrf-token':'forged'},'so.create',{})).status,403);
 assert.equal((await request(f.app,'/api/logout',{method:'POST',headers:h,input:{}})).status,200);assert.equal((await request(f.app,'/api/state',{headers:h})).status,401);
});
test('sales projection hides other customers, orders, costs, suppliers and financial reports',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const doni=await f.login('doni'),lutfi=await f.login('lutfi');
 assert.equal((await f.command(doni,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-11-26',letterhead:'A',lines:[{sku:'OXF-BLK-XL',qty:1}]})).status,200);
 const r=await request(f.app,'/api/state',{headers:lutfi});assert.equal(r.body.state.orders.length,0);assert.equal(r.body.state.customers.length,1);assert.equal(r.body.state.customers[0].salesperson,'Lutfi');for(const key of ['accounts','vendors','costPools','bills','users'])assert.equal(r.body.state[key],undefined);assert.equal(r.body.state.products[0].purchasePrice,undefined);
 assert.equal((await f.command(lutfi,'so.create',{customer:'Toko Demo Lebak',salesOwner:'Doni',salesperson:'Doni',deliveryDate:'2026-11-26',lines:[{sku:'OXF-BLK-XL',qty:1}]})).status,403);
 for(const path of ['/api/users','/api/audit','/api/journals','/api/report?kind=financial'])assert.notEqual((await request(f.app,path,{headers:lutfi})).status,200);assert.equal((await f.command(doni,'product.save',{})).status,403);
 const order=readState(f.db).state.orders[0];assert.notEqual((await f.command(lutfi,'so.delete',{id:order.id})).status,200);
});
test('idempotency and stale revision protection prevent duplicate writes; errors roll back',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const h=await f.login('doni'),revision=readState(f.db).revision;const input={customer:'Toko Demo Lebak',deliveryDate:'2026-11-26',lines:[{sku:'OXF-BLK-XL',qty:100}]},extra={revision,requestId:'same-request-1234567890'};
 assert.equal((await f.command(h,'so.create',input,extra)).status,200);assert.equal((await f.command(h,'so.create',input,extra)).status,200);assert.equal(readState(f.db).state.orders.length,1);
 assert.equal((await f.command(h,'so.create',{...input,letterhead:'A'},extra)).status,409);assert.equal((await f.command(h,'so.create',input,{revision})).status,409);
 const before=encode(readState(f.db));assert.notEqual((await f.command(h,'so.create',{...input,lines:[{sku:'bad',qty:1}]})).status,200);assert.equal(encode(readState(f.db)),before);
});
test('SO → shortage PO → approval → partial bills → invoice → payment → return posts balanced immutable journals',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni'),a1=await f.login('admin1'),a2=await f.login('admin2');
 const run=async(h,a,i)=>{const r=await f.command(h,a,i);assert.equal(r.status,200,encode(r.body));};
 await run(sales,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-11-26',letterhead:'A',lines:[{sku:'OXF-BLK-XL',qty:200}]});let s=readState(f.db).state;const order=s.orders[0],po=s.purchaseOrders[0];assert.equal(po.lines[0].quantityPcs,56);
 await run(a1,'po.edit',{id:po.id,supplier:'Vendor Demo Sandang',warehouseId:'lebak',discountPercent:'0',paymentTerms:'Net 30',lines:po.lines});await run(a1,'po.approve',{id:po.id});
 const input={id:po.id,billReference:'BILL-VENDOR-1',responseDate:'2026-11-26',ppnAmount:'374000',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:40,price:85000}]};await run(a2,'bill.finalize',input);s=readState(f.db).state;assert.equal(s.lossSales[0].quantityPcs,16);assert.equal(s.balances.find(b=>b.sku==='OXF-BLK-XL'&&b.warehouseId==='lebak').quantityPcs,184);
 const before=encode(readState(f.db));assert.notEqual((await f.command(a2,'bill.finalize',input)).status,200);assert.equal(encode(readState(f.db)),before);
 await run(a2,'invoice.issue',{id:order.id,date:'2026-11-26',priceLevel:'R',discountPercent:'0',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:160}]});s=readState(f.db).state;const invoice=s.invoices[0];assert(s.balances.every(b=>b.quantityPcs>=0));assert.equal(s.reservations.length,0);
 await run(a2,'payment.record',{type:'customer',id:invoice.id,date:'2026-11-26',amount:String(invoice.amountDue),accountId:s.accounts.find(a=>a.group==='cash_bank').id,reference:'PAYMENT-1'});
 await run(await f.login('admin3'),'return.request',{type:'customer',id:invoice.id,party:invoice.customer,date:'2026-11-26',reason:'Ukuran tidak sesuai',lines:[{lineIndex:0,quantityPcs:1,selected:true}]});s=readState(f.db).state;await run(a1,'return.decide',{id:s.returns[0].id,decision:'approve',physicalConfirmed:true,warehouseId:'lebak',note:'Barang diterima'});
 const journals=f.db.prepare('SELECT * FROM journals').all();assert(journals.length>=6);for(const j of journals)assert.equal(JSON.parse(j.body).reduce((v,l)=>v+BigInt(l.debit)-BigInt(l.credit),0n),0n);assert.throws(()=>f.db.exec("UPDATE journals SET date='2000-01-01'"));assert.throws(()=>f.db.exec('DELETE FROM audit'));verifyAudit(f.db);
});
test('database and sessions survive restart, backups include private attachments and restore',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'bbi-server-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const file=join(dir,'live.sqlite'),copy=join(dir,'backup.sqlite');const f=await fixture(file);const h=await f.login('doni');await f.command(h,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-11-26',lines:[{sku:'OXF-BLK-XL',qty:1}]});
 const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
 assert.equal((await request(f.app,'/api/attachments',{method:'POST',headers:h,input:{type:'customer',owner:'Toko Demo Lebak',slot:'ktp',base64:png}})).status,200);
 const photo=f.db.prepare('SELECT id FROM attachments').get().id;const lutfi=await f.login('lutfi');assert.equal((await request(f.app,'/api/attachments/'+photo,{headers:lutfi})).status,404);await backupDatabase(f.db,copy);const revision=readState(f.db).revision;f.db.close();
 const restored=openDatabase(copy);assert.equal(readState(restored).revision,revision);assert.equal(restored.prepare('SELECT count(*) n FROM attachments').get().n,1);verifyAudit(restored);restored.close();const reopened=openDatabase(file),app=createApp(reopened,config);assert.equal((await request(app,'/api/state',{headers:h})).body.state.orders.length,1);reopened.close();
});
test('Cloudflare validates signature, issuer, audience, expiry; invalid assertions fail closed',async()=>{
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048}),jwk={...publicKey.export({format:'jwk'}),kid:'test-key'};let calls=0;const cfg={issuer:'https://bbi.cloudflareaccess.com',audience:'bbi-aud'},validate=cloudflareValidator(cfg,async()=>{calls++;return {ok:true,json:async()=>({keys:[jwk]})};});
 const token=(patch={})=>{const h=Buffer.from(JSON.stringify({alg:'RS256',kid:'test-key'})).toString('base64url'),p=Buffer.from(JSON.stringify({iss:cfg.issuer,aud:[cfg.audience],email:'Doni@example.com',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+100,...patch})).toString('base64url');return h+'.'+p+'.'+sign('RSA-SHA256',Buffer.from(h+'.'+p),privateKey).toString('base64url');};
 assert.equal((await validate(token())).email,'doni@example.com');assert.equal(calls,1);for(const patch of [{iss:'https://attacker.example'},{aud:['wrong']},{exp:0},{nbf:Date.now()},{email:undefined}])await assert.rejects(validate(token(patch)));await assert.rejects(validate(token().slice(0,-8)+'aaaaaaaa'));await assert.rejects(validate(undefined));
});
test('roles cannot be forged, reset revokes sessions, last superadmin cannot be disabled',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const h=await f.login('admin3');assert.equal((await f.command(h,'invoice.issue',{role:'admin2'})).status,403);const s=(await request(f.app,'/api/state',{headers:h})).body.state;assert.equal(s.bills,undefined);assert.equal(s.orders,undefined);await saveUser(f.db,{username:'admin3',name:'Admin 3',role:'admin3',password:password+'changed'},'test');assert.equal((await request(f.app,'/api/state',{headers:h})).status,401);await assert.rejects(saveUser(f.db,{username:'super',name:'Admin Super',role:'superadmin',active:false},'test'));
});
test('bad passwords are rate limited, cookies are HttpOnly and direct static assets use strict CSP',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const good=await request(f.app,'/api/login',{method:'POST',input:{username:'doni',password}});assert.match(good.headers['set-cookie'],/HttpOnly; SameSite=Strict/);
 for(let i=0;i<5;i++)assert.equal((await request(f.app,'/api/login',{method:'POST',input:{username:'doni',password:'incorrect'}})).status,401);
 assert.equal((await request(f.app,'/api/login',{method:'POST',input:{username:'doni',password}})).status,429);
 const page=await request(f.app,'/');assert.equal(page.status,200);assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);assert.equal((await request(f.app,'/server/database.mjs')).status,401);
});
test('unit conversion stays canonical, cannot override catalogue price, invoice access is role-bound',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni');
 const r=await f.command(sales,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-11-27',letterhead:'B',lines:[{sku:'OXF-BLK-XL',qty:2,unit:'lusin',price:1}]});assert.equal(r.status,200,encode(r.body));const order=readState(f.db).state.orders[0];assert.equal(order.lines[0].quantityPcs,24);assert.equal(order.total,24*125000);
 const report=await request(f.app,'/api/report?kind=sales&start=2026-01-01&end=2026-12-31',{headers:sales});assert.equal(report.status,403,encode(report.body));
});
test('Admin 1 sees shortage PO without Sales Order access, edits SKU and qty, must save then authorize before PDF printing',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni'),admin=await f.login('admin1'),admin2=await f.login('admin2');
 const create=await f.command(sales,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-12-01',letterhead:'B',lines:[{sku:'OXF-BLK-XL',qty:150,unit:'pcs'},{sku:'TSH-WHT-M',qty:1,unit:'pcs'}]});assert.equal(create.status,200,encode(create.body));
 let view=await request(f.app,'/api/state',{headers:admin});const po=view.body.state.purchaseOrders[0];assert.equal(view.body.state.orders,undefined);assert.deepEqual(po.lines.map(l=>[l.sku,l.quantityPcs]),[['OXF-BLK-XL',6]]);
 const path='/api/purchase-orders/'+po.id+'/print';assert.equal((await request(f.app,path,{headers:admin})).status,409);assert.equal((await f.command(admin,'po.approve',{id:po.id})).status,409);assert.equal((await request(f.app,path,{headers:sales})).status,403);assert.equal((await request(f.app,path,{headers:admin2})).status,409);
 const input={id:po.id,supplier:'Vendor Demo Sandang',warehouseId:'lebak',discountPercent:'10',paymentTerms:'Net 30',lines:[{sku:'DRS-NVY-L',quantityPcs:7,price:120000},{sku:'TSH-WHT-M',quantityPcs:2,price:35000}]};
 const before=encode(readState(f.db));assert.notEqual((await f.command(admin,'po.edit',{...input,lines:[input.lines[0],input.lines[0]]})).status,200);assert.equal(encode(readState(f.db)),before);
 assert.equal((await f.command(admin,'po.edit',input)).status,200);view=await request(f.app,'/api/state',{headers:admin});const saved=view.body.state.purchaseOrders[0];assert(saved.savedAt);assert.equal(saved.total,819000);assert.deepEqual(saved.lines.map(l=>[l.sku,l.quantityPcs]),[['DRS-NVY-L',7],['TSH-WHT-M',2]]);
 assert.equal((await request(f.app,path,{headers:admin})).status,409);assert.equal((await f.command(admin,'po.approve',{id:po.id})).status,200);
 const balances=encode(readState(f.db).state.balances);assert.equal((await f.command(sales,'po.print',{id:po.id})).status,403);assert.equal((await f.command(admin2,'po.print',{id:po.id})).status,200);assert.equal(readState(f.db).state.purchaseOrders[0].status,'Printed');const historyLength=readState(f.db).state.purchaseOrders[0].history.length;assert.equal((await f.command(admin,'po.print',{id:po.id})).status,200);assert.equal(readState(f.db).state.purchaseOrders[0].history.length,historyLength);const printed=await request(f.app,path,{headers:admin});assert.equal(printed.status,200);const html=printed.body.toString();assert.match(html,/text|Purchase Order/);assert.match(html,/DRS-NVY-L/);assert.match(html,/>7<\/td>/);assert.match(html,/819\.000/);assert.doesNotMatch(html,/OXF-BLK-XL|A\/C Number|Jumlah yang harus dibayar/);assert.equal(encode(readState(f.db).state.balances),balances);
 assert.notEqual((await f.command(admin,'po.edit',input)).status,200);verifyAudit(f.db);
});
test('Admin 2 authorizes edited bills once into AP and Lebak; invoice quotes use saved bill costs rather than master costs',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni'),a1=await f.login('admin1'),a2=await f.login('admin2');
 const run=async(h,a,i,extra={})=>{const r=await f.command(h,a,i,extra);assert.equal(r.status,200,encode(r.body));return r;};
 await run(sales,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-12-01',letterhead:'B',lines:[{sku:'OXF-BLK-XL',qty:150},{sku:'TSH-WHT-M',qty:1},{sku:'CLN-GRY-L',qty:2}]});
 let s=readState(f.db).state;const order=s.orders[0],po=s.purchaseOrders[0];await run(a1,'po.edit',{id:po.id,supplier:'Vendor Demo Sandang',warehouseId:'lebak',discountPercent:'0',paymentTerms:'Net 30',lines:po.lines});await run(a1,'po.approve',{id:po.id});
 await run(a1,'po.print',{id:po.id});assert.equal(readState(f.db).state.purchaseOrders[0].status,'Printed');
 const draft=(await request(f.app,'/api/state',{headers:a2})).body.state.billDrafts[0];assert.equal(draft.poId,po.id);assert.equal(draft.warehouseId,'lebak');assert.deepEqual(draft.lines.map(l=>[l.sku,l.quantityPcs]),[['OXF-BLK-XL',6],['CLN-GRY-L',2]]);assert.equal((await request(f.app,'/api/state',{headers:a1})).body.state.billDrafts,undefined);
 const initial=encode(readState(f.db)),journalCount=f.db.prepare('SELECT count(*) n FROM journals').get().n;
 const input={id:po.id,billReference:'EDITED-ADMIN2-1',responseDate:'2026-12-01',ppnAmount:'82500',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:4,price:90000},{sku:'DRS-NVY-L',quantityPcs:3,price:130000}]};
 assert.equal((await f.command(a1,'bill.finalize',input)).status,403);assert.notEqual((await f.command(a2,'bill.finalize',{...input,authorized:false})).status,200);assert.notEqual((await f.command(a2,'bill.finalize',{...input,authorized:'true'})).status,200);assert.notEqual((await f.command(a2,'bill.finalize',{...input,lines:[{...input.lines[0],price:'-1'}]})).status,200);
 assert.equal(encode(readState(f.db)),initial);assert.equal(f.db.prepare('SELECT count(*) n FROM journals').get().n,journalCount);
 const idempotent={requestId:'bill-authorized-only-once-123456',revision:readState(f.db).revision};await run(a2,'bill.finalize',input,idempotent);await run(a2,'bill.finalize',input,idempotent);
 s=readState(f.db).state;assert.equal(s.bills.length,1);assert.equal(s.receipts.length,1);assert.equal(s.purchaseOrders[0].status,'Selesai');assert.equal((await request(f.app,'/api/state',{headers:a1})).body.state.purchaseOrders[0].status,'Selesai');assert.equal((await request(f.app,'/api/state',{headers:a2})).body.state.billDrafts.length,0);const bill=s.bills[0];assert.equal(s.purchaseOrders[0].history.at(-1).billId,bill.id);assert.equal(bill.total,750000);assert.equal(bill.amountDue,'832500');assert.equal(bill.authorizedBy,'Admin 2');assert(bill.authorizedAt);assert.equal(bill.warehouseId,'lebak');assert.equal(s.receipts[0].warehouseId,'lebak');assert.equal(s.purchaseOrders[0].warehouseId,'lebak');assert.equal(s.balances.find(b=>b.sku==='OXF-BLK-XL'&&b.warehouseId==='lebak').quantityPcs,148);assert.equal(s.balances.find(b=>b.sku==='DRS-NVY-L'&&b.warehouseId==='lebak').quantityPcs,39);assert.equal(s.products.find(p=>p.sku==='OXF-BLK-XL').purchasePrice,85000);await run(a2,'po.print',{id:po.id});assert.equal(readState(f.db).state.purchaseOrders[0].status,'Selesai');
 assert.deepEqual(s.lossSales.map(l=>[l.sku,l.quantityPcs]),[['OXF-BLK-XL',2],['CLN-GRY-L',2]]);
 const ap=await request(f.app,'/api/report?kind=ap&end=2026-12-01',{headers:await f.login('super')});assert.equal(ap.status,200);assert.match(encode(ap.body),/832500/);
 const path='/api/invoice-pricing?orderId='+order.id+'&level=R&date=2026-12-01';assert.equal((await request(f.app,path,{headers:a1})).status,403);const quote=await request(f.app,path,{headers:a2});assert.equal(quote.status,200);const oxf=quote.body.products.find(p=>p.sku==='OXF-BLK-XL');assert.equal(oxf.purchasePrice,90000);assert.equal(oxf.price,117000);assert.equal(oxf.billId,bill.id);assert.equal(quote.body.products.find(p=>p.sku==='DRS-NVY-L').price,169000);assert.equal(quote.body.products.find(p=>p.sku==='TSH-WHT-M').source,'Harga beli master');
 assert.equal((await request(f.app,path.replace('level=R','level=P'),{headers:a2})).body.products.find(p=>p.sku==='OXF-BLK-XL').price,123000);
 await run(a2,'invoice.issue',{id:order.id,date:'2026-12-01',priceLevel:'R',discountPercent:'0',final:true,authorized:true,customerApproved:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:124},{sku:'TSH-WHT-M',quantityPcs:1},{sku:'DRS-NVY-L',quantityPcs:2}]});
 const invoice=readState(f.db).state.invoices[0],line=invoice.lines.find(l=>l.sku==='OXF-BLK-XL');assert.equal(line.price,117000);assert.equal(line.pricingReference.purchasePrice,90000);assert.equal(line.pricingReference.billId,bill.id);assert.notEqual(line.costTotal,124*90000);const lossPath='/api/report?kind=loss-sales&start=2026-12-01&end=2026-12-01';assert.equal((await request(f.app,lossPath,{headers:a2})).status,403);const lossReport=await request(f.app,lossPath,{headers:await f.login('super')});assert.equal(lossReport.status,200);assert.equal(lossReport.body.quantityPcs,'28');assert.deepEqual(lossReport.body.records.map(l=>[l.sku,l.quantityPcs]),[['OXF-BLK-XL',26],['CLN-GRY-L',2]]);assert.equal(lossReport.body.records[0].invoiceId,invoice.id);assert.equal(lossReport.body.records[0].sellingPrice,String(order.lines[0].price));assert.equal(f.db.prepare('SELECT count(*) n FROM journals WHERE source=?').get(bill.id).n,1);verifyAudit(f.db);
});
test('Admin 2 authorizes editable invoices into AR once; manual prices, added/deleted SKU and qty increases deduct Lebak only',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni'),other=await f.login('lutfi'),a1=await f.login('admin1'),a2=await f.login('admin2');
 const run=async(h,a,i,extra={})=>{const r=await f.command(h,a,i,extra);assert.equal(r.status,200,encode(r.body));return r;};
 await run(sales,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-12-01',letterhead:'A',lines:[{sku:'OXF-BLK-XL',qty:2},{sku:'DRS-NVY-L',qty:1}]});
 const order=structuredClone(readState(f.db).state.orders[0]);await run(other,'so.create',{customer:'Toko Demo Kediri',deliveryDate:'2026-12-01',lines:[{sku:'OXF-BLK-XL',qty:139}]});
 let s=readState(f.db).state;const originalBalances=structuredClone(s.balances);assert.equal(s.invoices.length,0);assert.equal(s.orders.find(o=>o.id===order.id).lines.length,2);
 const input={id:order.id,date:'2026-12-01',priceLevel:'R',discountPercent:'10',final:true,authorized:true,customerApproved:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:5,price:100001},{sku:'TSH-WHT-M',quantityPcs:3,price:65000}]};
 const before=encode(readState(f.db));assert.equal((await f.command(a1,'invoice.issue',input)).status,403);assert.notEqual((await f.command(a2,'invoice.issue',{...input,authorized:false})).status,200);assert.notEqual((await f.command(a2,'invoice.issue',{...input,authorized:'true'})).status,200);
 const tooMuch=await f.command(a2,'invoice.issue',{...input,lines:[{sku:'OXF-BLK-XL',quantityPcs:6,price:100001}]});assert.notEqual(tooMuch.status,200);assert.match(tooMuch.body.error,/Gudang Lebak/);
 const otherWarehouseOnly=await f.command(a2,'invoice.issue',{...input,lines:[{sku:'CLN-GRY-L',quantityPcs:1,price:150000}]});assert.notEqual(otherWarehouseOnly.status,200);assert.match(otherWarehouseOnly.body.error,/Gudang Lebak/);
 for(const lines of [[{sku:'OXF-BLK-XL',quantityPcs:1,price:-1}],[input.lines[0],input.lines[0]]])assert.notEqual((await f.command(a2,'invoice.issue',{...input,lines})).status,200);
 assert.equal(encode(readState(f.db)),before);
 const once={requestId:'authorized-invoice-request-once-1',revision:readState(f.db).revision};await run(a2,'invoice.issue',input,once);await run(a2,'invoice.issue',input,once);
 s=readState(f.db).state;assert.equal(s.invoices.length,1);assert.equal(s.shipments.length,1);const invoice=s.invoices[0];assert.equal(invoice.warehouseId,'lebak');assert.equal(invoice.authorizedBy,'Admin 2');assert(invoice.authorizedAt);assert.equal(invoice.total,625505);assert.equal(invoice.amountDue,694311);assert.equal(invoice.costTotal,530000);assert.deepEqual(invoice.lines.map(l=>[l.sku,l.quantityPcs,l.price]),[['OXF-BLK-XL',5,90001],['TSH-WHT-M',3,58500]]);assert(invoice.lines.every(l=>l.priceOverridden));
 assert.deepEqual(s.orders.find(o=>o.id===order.id).lines,order.lines);assert.equal(s.balances.find(b=>b.sku==='OXF-BLK-XL'&&b.warehouseId==='lebak').quantityPcs,139);assert.equal(s.balances.find(b=>b.sku==='TSH-WHT-M'&&b.warehouseId==='lebak').quantityPcs,197);assert.deepEqual(s.balances.filter(b=>b.warehouseId!=='lebak'),originalBalances.filter(b=>b.warehouseId!=='lebak'));assert(s.shipments[0].allocations.every(a=>a.warehouseId==='lebak'));assert.equal(s.reservations.filter(r=>r.orderId!==order.id).reduce((v,r)=>v+r.quantityPcs,0),139);
 const ar=await request(f.app,'/api/report?kind=ar&end=2026-12-01',{headers:await f.login('super')});assert.equal(ar.status,200);assert.match(encode(ar.body),/694311/);assert.equal(f.db.prepare('SELECT count(*) n FROM journals WHERE source=?').get(invoice.id).n,1);assert.notEqual((await f.command(a2,'invoice.issue',input)).status,200);verifyAudit(f.db);
});
test('Admin 3 return workspace filters party/documents, requires checked SKU, preserves invoice pricing and credits approved Barang retur',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni'),a1=await f.login('admin1'),a2=await f.login('admin2'),a3=await f.login('admin3');
 const run=async(h,a,i,extra={})=>{const r=await f.command(h,a,i,extra);assert.equal(r.status,200,encode(r.body));return r;};
 await run(sales,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-12-01',letterhead:'A',lines:[{sku:'OXF-BLK-XL',qty:2},{sku:'TSH-WHT-M',qty:2}]});const order=readState(f.db).state.orders[0];
 await run(a2,'invoice.issue',{id:order.id,date:'2026-12-01',priceLevel:'R',discountPercent:'10',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:2,price:125000},{sku:'TSH-WHT-M',quantityPcs:2,price:60000}]});let s=readState(f.db).state;const invoice=s.invoices[0],original=encode(invoice);
 const query=input=>'/api/return-workspace?'+new URLSearchParams({type:'customer',...input});
 const parties=await request(f.app,query({mode:'parties'}),{headers:a3});assert.deepEqual(parties.body.names,['Toko Demo Lebak']);assert.equal((await request(f.app,query({mode:'parties'}),{headers:sales})).status,403);assert.equal((await request(f.app,query({mode:'parties'}),{headers:a2})).status,403);
 const docs=await request(f.app,query({mode:'documents',party:invoice.customer}),{headers:a3});assert.deepEqual(docs.body.documents.map(d=>d.id),[invoice.id]);assert.equal((await request(f.app,query({mode:'document',party:'Toko Demo Kediri',id:invoice.id}),{headers:a3})).status,404);
 const source=await request(f.app,query({mode:'document',party:invoice.customer,id:invoice.id}),{headers:a3});assert.equal(source.status,200);assert.equal(source.body.lines.length,2);assert.deepEqual(source.body.lines.map(l=>[l.sku,l.price,l.returnablePcs]),[['OXF-BLK-XL',112500,2],['TSH-WHT-M',54000,2]]);assert.equal(source.body.lines[0].costTotal,undefined);assert.equal((await request(f.app,'/api/state',{headers:a3})).body.state.invoices,undefined);
 const input={type:'customer',party:invoice.customer,id:invoice.id,date:'2026-12-01',reason:'Retur ukuran',lines:[{lineIndex:0,quantityPcs:1,selected:true,price:1}]},before=encode(readState(f.db));
 for(const h of [sales,a1,a2])assert.equal((await f.command(h,'return.request',input)).status,403);
 for(const invalid of [{...input,party:'Toko Demo Kediri'},{...input,lines:[]},{...input,lines:[{lineIndex:0,quantityPcs:1}]},{...input,lines:[{lineIndex:0,quantityPcs:1,selected:false}]},{...input,lines:[{lineIndex:0,quantityPcs:3,selected:true}]}])assert.notEqual((await f.command(a3,'return.request',invalid)).status,200);
 assert.equal(encode(readState(f.db)),before);const once={requestId:'admin3-return-selected-one-time-123',revision:readState(f.db).revision};await run(a3,'return.request',input,once);await run(a3,'return.request',input,once);
 s=readState(f.db).state;assert.equal(s.returns.length,1);assert.equal(s.returns[0].requestedBy,'Admin 3');assert.equal(s.returns[0].total,112500);assert.equal(s.credits.length,0);assert.equal(s.balances.find(b=>b.sku==='OXF-BLK-XL'&&b.warehouseId==='lebak').quantityPcs,142);
 let projected=(await request(f.app,'/api/state',{headers:a2})).body.state.invoices[0];assert.equal(projected.returnTotal,'0');assert.equal(projected.amountDueAfterReturns,'369630');
 const pending=await request(f.app,query({mode:'document',party:invoice.customer,id:invoice.id}),{headers:a3});assert.equal(pending.body.lines[0].returnablePcs,1);
 const decision={id:s.returns[0].id,decision:'approve',warehouseId:'lebak',physicalConfirmed:true,note:'Barang diterima baik'};assert.equal((await f.command(a3,'return.decide',decision)).status,403);await run(a1,'return.decide',decision);
 s=readState(f.db).state;assert.equal(encode(s.invoices[0]),original);assert.equal(s.balances.find(b=>b.sku==='OXF-BLK-XL'&&b.warehouseId==='lebak').quantityPcs,143);assert.equal(s.balances.find(b=>b.sku==='TSH-WHT-M'&&b.warehouseId==='lebak').quantityPcs,198);assert.equal(s.credits.length,1);assert.equal(s.credits[0].total,112500);
 projected=(await request(f.app,'/api/state',{headers:a2})).body.state.invoices[0];assert.equal(projected.returnTotal,'112500');assert.equal(projected.netTotal,'220500');assert.equal(projected.amountDueAfterReturns,'244755');assert.equal(projected.remaining,'244755');assert.notEqual((await f.command(a1,'return.decide',decision)).status,200);verifyAudit(f.db);
});
test('Only Admin 1 creates and confirms supplier returns; bills show Barang retur and net AP without exposing supplier returns to Admin 3',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const a1=await f.login('admin1'),a2=await f.login('admin2'),a3=await f.login('admin3');const run=async(h,a,i,extra={})=>{const r=await f.command(h,a,i,extra);assert.equal(r.status,200,encode(r.body));};
 await run(a1,'po.create',{supplier:'Vendor Demo Sandang',warehouseId:'lebak',paymentTerms:'Net 30',discountPercent:'0',lines:[{sku:'OXF-BLK-XL',quantityPcs:5,price:85000}]});const po=readState(f.db).state.purchaseOrders[0];await run(a1,'po.approve',{id:po.id});await run(a2,'bill.finalize',{id:po.id,billReference:'SUPPLIER-RETURN-TEST',responseDate:'2026-12-01',ppnAmount:'46750',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:5,price:85000}]});
 const bill=readState(f.db).state.bills[0],q=mode=>'/api/return-workspace?'+new URLSearchParams({type:'supplier',mode,party:bill.supplier,id:bill.id});assert.deepEqual((await request(f.app,q('parties'),{headers:a1})).body.names,[bill.supplier]);assert.equal((await request(f.app,q('documents'),{headers:a1})).body.documents[0].id,bill.id);assert.equal((await request(f.app,q('document'),{headers:a1})).body.lines[0].price,85000);
 const input={type:'supplier',party:bill.supplier,id:bill.id,date:'2026-12-01',warehouseId:'lebak',reason:'Barang cacat',approveNow:true,physicalConfirmed:true,lines:[{lineIndex:0,quantityPcs:1,selected:true}]},before=encode(readState(f.db));for(const mode of ['parties','documents','document'])assert.equal((await request(f.app,q(mode),{headers:a3})).status,403);assert.equal((await f.command(a3,'return.request',input)).status,403);assert.equal((await f.command(a2,'return.request',input)).status,403);for(const invalid of [{...input,physicalConfirmed:false},{...input,approveNow:false},{...input,party:'Vendor Demo Tekstil'},{...input,lines:[{lineIndex:0,quantityPcs:1,selected:false}]},{...input,warehouseId:'removed-warehouse'}])assert.notEqual((await f.command(a1,'return.request',invalid)).status,200);assert.equal(encode(readState(f.db)),before);const once={requestId:'admin1-supplier-return-approved-once',revision:readState(f.db).revision};await run(a1,'return.request',input,once);await run(a1,'return.request',input,once);let s=readState(f.db).state;assert.equal(s.returns.length,1);assert.equal(s.credits.length,1);assert.equal(s.returns[0].status,'Disetujui');assert.equal(s.returns[0].requestedBy,'Admin 1');assert.equal(s.returns[0].approvedBy,'Admin 1');assert.equal((await request(f.app,'/api/state',{headers:a3})).body.state.returns.length,0);assert.equal((await request(f.app,'/api/state',{headers:a1})).body.state.bills,undefined);const projected=(await request(f.app,'/api/state',{headers:a2})).body.state.bills[0];assert.equal(projected.returnTotal,'85000');assert.equal(projected.netTotal,'340000');assert.equal(projected.amountDueAfterReturns,'377400');assert.equal(projected.remaining,'377400');assert.equal(s.balances.find(b=>b.sku==='OXF-BLK-XL'&&b.warehouseId==='lebak').quantityPcs,148);assert.equal(s.credits[0].total,85000);assert.equal(s.credits[0].type,'supplier');const report=await request(f.app,'/api/report?kind=ap&end=2026-12-01',{headers:await f.login('super')});assert.match(encode(report.body),/377400/);verifyAudit(f.db);
});

test('overdue customer blocks invoice posting atomically and cannot be bypassed by backdating; payment releases hold',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni'),a2=await f.login('admin2'),superuser=await f.login('super');
 const run=async(h,a,i)=>{const r=await f.command(h,a,i);assert.equal(r.status,200,encode(r.body));};
 const so={customer:'Toko Demo Lebak',deliveryDate:'2026-12-01',letterhead:'B',lines:[{sku:'OXF-BLK-XL',qty:1}]};
 await run(sales,'so.create',so);const first=readState(f.db).state.orders[0];
 const input={date:'2020-01-01',priceLevel:'R',discountPercent:'0',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:1,price:100000}]};
 await run(a2,'invoice.issue',{...input,id:first.id});const invoice=readState(f.db).state.invoices[0];
 await run(sales,'so.create',so);const next=readState(f.db).state.orders[1];const before=encode(readState(f.db));const journalCount=f.db.prepare('SELECT count(*) n FROM journals').get().n;
 for(const user of [a2,superuser]){const r=await f.command(user,'invoice.issue',{...input,id:next.id,date:'2019-01-01'});assert.equal(r.status,409);assert.equal(r.body.code,'CUSTOMER_OVERDUE');assert.match(r.body.error,/Toko Demo Lebak/);assert(r.body.error.includes(invoice.id));assert.match(r.body.error,/Rp100.000/);}
 assert.equal(encode(readState(f.db)),before);assert.equal(f.db.prepare('SELECT count(*) n FROM journals').get().n,journalCount);
 const bank=readState(f.db).state.accounts.find(a=>a.group==='cash_bank'&&a.active).id;
 await run(a2,'payment.record',{type:'customer',id:invoice.id,amount:'40000',date:'2026-12-03',reference:'CREDIT-HOLD-PARTIAL',accountId:bank});
 const partial=await f.command(a2,'invoice.issue',{...input,id:next.id});assert.equal(partial.status,409);assert.match(partial.body.error,/Rp60.000/);
 await run(a2,'payment.record',{type:'customer',id:invoice.id,amount:'60000',date:'2026-12-03',reference:'CREDIT-HOLD-FINAL',accountId:bank});
 await run(a2,'invoice.issue',{...input,id:next.id,date:'2026-12-03'});assert.equal(readState(f.db).state.invoices.length,2);verifyAudit(f.db);
});

test('Invoice workspace data and issuance/pricing are restricted to Admin 2 and Super Admin',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 for(const name of ['admin1','admin2','admin3','super','doni']){
  const h=await f.login(name);const s=(await request(f.app,'/api/state',{headers:h})).body.state;
  if(['admin1','admin3'].includes(name))assert.equal(s.invoices,undefined);
  if(['admin2','super'].includes(name))assert(Array.isArray(s.invoices));
  if(!['admin2','super'].includes(name)){
   assert.equal((await request(f.app,'/api/invoice-pricing?orderId=unavailable',{headers:h})).status,403);
   assert.equal((await f.command(h,'invoice.issue',{id:'unavailable'})).status,403);
  }
 }
});

test('invoice payment posts bank/AR and residual expense once, while receivable choice keeps the balance',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni'),a2=await f.login('admin2');
 const run=async(h,a,i,extra={})=>{const r=await f.command(h,a,i,extra);assert.equal(r.status,200,encode(r.body));};
 await run(sales,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-12-03',letterhead:'B',lines:[{sku:'OXF-BLK-XL',qty:1}]});
 await run(a2,'invoice.issue',{id:readState(f.db).state.orders[0].id,date:'2026-12-03',priceLevel:'R',discountPercent:'0',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:1,price:100000}]});
 const doc=readState(f.db).state.invoices[0];const bank=readState(f.db).state.accounts.find(a=>a.group==='cash_bank'&&a.active).id;
 await run(a2,'payment.record',{type:'customer',id:doc.id,date:'2026-12-03',amount:'40000',accountId:bank,reference:'DETAIL-PARTIAL',writeOff:false});
 let projection=(await request(f.app,'/api/state',{headers:a2})).body.state;assert.equal(projection.invoices[0].remaining,'60000');assert.equal(projection.writeOffs.length,0);
 const partial=encode(readState(f.db));assert.notEqual((await f.command(a2,'payment.record',{type:'customer',id:doc.id,date:'2026-12-03',amount:'50000',accountId:bank,reference:'DETAIL-WRITEOFF',writeOff:true,reason:''})).status,200);assert.equal(encode(readState(f.db)),partial);
 const input={type:'customer',id:doc.id,date:'2026-12-03',amount:'50000',accountId:bank,reference:'DETAIL-WRITEOFF',writeOff:true,reason:'Sisa dihapus sesuai keputusan Admin 2'};
 const once={requestId:'detail-invoice-payment-once-123',revision:readState(f.db).revision};await run(a2,'payment.record',input,once);await run(a2,'payment.record',input,once);
 projection=(await request(f.app,'/api/state',{headers:a2})).body.state;assert.equal(projection.invoices[0].remaining,'0');assert.equal(projection.invoices[0].status,'SELESAI · WRITE-OFF');assert.equal(projection.writeOffs.length,1);assert.equal(projection.writeOffs[0].amount,'10000');assert.equal(projection.accounts.find(a=>a.id==='EXP-BAD-DEBT').name,'Write Off');
 const journal=f.db.prepare('SELECT body FROM journals WHERE source=?').get(projection.writeOffs[0].id);const lines=JSON.parse(journal.body);assert(lines.some(l=>l.account==='expense:EXP-BAD-DEBT'&&l.debit==='10000'));assert(lines.some(l=>l.account==='ar'&&l.credit==='10000'));verifyAudit(f.db);
});

test('Write Off account migration preserves identity and old postings, audits once and is restart-safe',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bbi-account-'));const file=join(dir,'test.sqlite');let db;
 try{
  db=openDatabase(file);const snapshot=readState(db);const account=snapshot.state.accounts.find(a=>a.id==='EXP-BAD-DEBT');account.name='toko tidak bayar';db.prepare('UPDATE state SET body=? WHERE id=1').run(encode(snapshot.state));db.prepare('DELETE FROM schema_migrations WHERE version=3').run();db.close();
  db=openDatabase(file);assert.equal(readState(db).state.accounts.find(a=>a.id==='EXP-BAD-DEBT').name,'Write Off');assert.equal(readState(db).revision,snapshot.revision+1);assert.equal(db.prepare("SELECT count(*) n FROM audit WHERE action='migration.write-off-account'").get().n,1);verifyAudit(db);const revision=readState(db).revision;db.close();
  db=openDatabase(file);assert.equal(readState(db).revision,revision);assert.equal(db.prepare('SELECT count(*) n FROM schema_migrations WHERE version=3').get().n,1);verifyAudit(db);
 }finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});

test('supplier bill payments retain AP, settle fully or write off residual to income without stock changes',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const a1=await f.login('admin1'),a2=await f.login('admin2'),a3=await f.login('admin3');
 const run=async(h,a,i,extra={})=>{const r=await f.command(h,a,i,extra);assert.equal(r.status,200,encode(r.body));};
 for(let index=0;index<2;index++){
  await run(a1,'po.create',{supplier:'Vendor Demo Sandang',warehouseId:'lebak',paymentTerms:'Net 30',discountPercent:'0',lines:[{sku:'OXF-BLK-XL',quantityPcs:1,price:85000}]});const po=readState(f.db).state.purchaseOrders.at(-1);
  await run(a1,'po.approve',{id:po.id});await run(a2,'bill.finalize',{id:po.id,billReference:'BILL-PAYMENT-'+index,responseDate:'2026-12-03',ppnAmount:'0',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:1,price:85000}]});
 }
 const s=readState(f.db).state,stock=encode(s.balances),bank=s.accounts.find(a=>a.group==='cash_bank'&&a.active).id;
 const payment=(id,amount,reference,extra={})=>({type:'supplier',id,date:'2026-12-03',amount,reference,accountId:bank,...extra});
 assert.equal((await f.command(a1,'payment.record',payment(s.bills[0].id,'30000','DENIED'))).status,403);assert.equal((await f.command(a3,'payment.record',payment(s.bills[0].id,'30000','DENIED3'))).status,403);
 await run(a2,'payment.record',payment(s.bills[0].id,'30000','BILL-PARTIAL'));
 let projected=(await request(f.app,'/api/state',{headers:a2})).body.state;assert.equal(projected.bills[0].remaining,'55000');assert.equal(projected.bills[0].status,'DIBAYAR SEBAGIAN');assert.equal(projected.writeOffs.length,0);
 await run(a2,'payment.record',payment(s.bills[0].id,'55000','BILL-FULL'));projected=(await request(f.app,'/api/state',{headers:a2})).body.state;assert.equal(projected.bills[0].remaining,'0');assert.equal(projected.bills[0].status,'LUNAS');
 const before=encode(readState(f.db));for(const input of [payment(s.bills[1].id,'85001','OVERPAY'),payment(s.bills[1].id,'60000','NO-REASON',{writeOff:true})])assert.notEqual((await f.command(a2,'payment.record',input)).status,200);assert.equal(encode(readState(f.db)),before);
 const once={requestId:'supplier-payment-writeoff-once-123',revision:readState(f.db).revision};const input=payment(s.bills[1].id,'60000','BILL-WRITEOFF',{writeOff:true,reason:'Sisa tagihan dibebaskan supplier'});await run(a2,'payment.record',input,once);await run(a2,'payment.record',input,once);
 projected=(await request(f.app,'/api/state',{headers:a2})).body.state;assert.equal(projected.bills[1].remaining,'0');assert.equal(projected.bills[1].status,'SELESAI · WRITE-OFF');assert.equal(projected.writeOffs.length,1);assert.equal(projected.writeOffs[0].amount,'25000');assert.equal(projected.writeOffs[0].accountId,'INCOME-AP-WRITEOFF');assert.equal(encode(projected.balances),stock);
 const lines=JSON.parse(f.db.prepare('SELECT body FROM journals WHERE source=?').get(projected.writeOffs[0].id).body);assert(lines.some(l=>l.account==='ap'&&l.debit==='25000'));assert(lines.some(l=>l.account==='income:INCOME-AP-WRITEOFF'&&l.credit==='25000'));
 const {financialReport}=await import('../src/financial-reports-model.js');const report=financialReport(readState(f.db).state,'2026-12-03','2026-12-03');assert.equal(report.netProfit,25000n);assert.equal(report.difference,0n);assert.equal(projected.accounts.some(a=>a.id==='INCOME-AP-WRITEOFF'),false);assert.equal(readState(f.db).state.accounts.find(a=>a.id==='INCOME-AP-WRITEOFF').name,'Write Off Supplier');verifyAudit(f.db);
});

test('supplier Write Off account rename is audited and idempotent across database restarts',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bbi-supplier-account-'));const file=join(dir,'test.sqlite');let db;
 try{
  db=openDatabase(file);const snapshot=readState(db);snapshot.state.accounts.find(a=>a.id==='INCOME-AP-WRITEOFF').name='misc expenses';db.prepare('UPDATE state SET body=? WHERE id=1').run(encode(snapshot.state));db.prepare('DELETE FROM schema_migrations WHERE version=4').run();db.close();
  db=openDatabase(file);const account=readState(db).state.accounts.find(a=>a.id==='INCOME-AP-WRITEOFF');assert.equal(account.name,'Write Off Supplier');assert.equal(account.group,'income');assert.equal(readState(db).revision,snapshot.revision+1);verifyAudit(db);const revision=readState(db).revision;db.close();
  db=openDatabase(file);assert.equal(readState(db).revision,revision);assert.equal(db.prepare("SELECT count(*) n FROM audit WHERE action='migration.supplier-write-off-account'").get().n,1);verifyAudit(db);
 }finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});

test('every report is Super Admin only, financial statements have independent titles and rows',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const kinds=['sales','financial','balance-sheet','profit-loss','ar','ap','balances','average-pay','tax-payments','commission'];
 for(const name of ['doni','lutfi','admin1','admin2','admin3']){const h=await f.login(name);for(const kind of kinds)assert.equal((await request(f.app,'/api/report?kind='+kind+'&preset=month&start=2026-12-01&end=2026-12-03',{headers:h})).status,403,name+' '+kind);}
 const h=await f.login('super');
 for(const [kind,title]of [['balance-sheet','Balance Sheet'],['profit-loss','Profit & Loss']]){
  const r=await request(f.app,'/api/report?kind='+kind+'&preset=month&start=2026-12-01&end=2026-12-03',{headers:h});assert.equal(r.status,200,encode(r.body));assert.equal(r.body.title,title);assert(r.body.rows.length>10);assert.equal(r.body.period.previousStart,'2026-11-01');assert.equal(r.body.period.start,'2026-12-01');
 }
});

test('AR report declares dedicated presentation and accepts historical snapshot dates for Super Admin',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const h=await f.login('super');const r=await request(f.app,'/api/report?kind=ar&start=2026-01-01&end=2026-01-01',{headers:h});assert.equal(r.status,200);assert.equal(r.body.kind,'ar');assert.equal(r.body.asOf,'2026-01-01');assert.equal(r.body.totals.length,5);assert.equal(r.body.total,'0');
 const asset=await request(f.app,'/ar-aging-report.js');assert.equal(asset.status,200);assert.match(asset.headers['content-type'],/javascript/);
});

test('AP aging report has dedicated presentation metadata, historical as-of snapshot and Super Admin access',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const h=await f.login('super');const r=await request(f.app,'/api/report?kind=ap&start=2026-01-01&end=2026-01-01',{headers:h});assert.equal(r.status,200);assert.equal(r.body.kind,'ap');assert.equal(r.body.asOf,'2026-01-01');assert.equal(r.body.totals.length,5);assert.equal(r.body.total,'0');
 for(const name of ['admin1','admin2','admin3','doni'])assert.equal((await request(f.app,'/api/report?kind=ap',{headers:await f.login(name)})).status,403);
});

test('Average Days to Pay report returns current-year grouped invoice details and totals for Super Admin only',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const h=await f.login('super');const r=await request(f.app,'/api/report?kind=average-pay&start=2026-12-03&end=2026-12-03',{headers:h});assert.equal(r.status,200);assert.equal(r.body.kind,'average-pay');assert.equal(r.body.year,2026);assert.equal(r.body.start,'2026-01-01');assert.equal(r.body.totalAmount,'0');assert.equal(r.body.averageDays,null);assert(Array.isArray(r.body.rows));
 assert.equal((await request(f.app,'/api/report?kind=average-pay',{headers:await f.login('admin2')})).status,403);assert.equal((await request(f.app,'/average-pay-report.js')).status,200);
});

test('Admin 2 PPN payment reduces bank and payable, increases signed PPN and records one balanced journal',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni'),a2=await f.login('admin2');
 const run=async(h,a,i,extra={})=>{const r=await f.command(h,a,i,extra);assert.equal(r.status,200,encode(r.body));};
 await run(sales,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-12-03',letterhead:'A',lines:[{sku:'OXF-BLK-XL',qty:1}]});
 await run(a2,'invoice.issue',{id:readState(f.db).state.orders[0].id,date:'2020-01-01',priceLevel:'R',discountPercent:'0',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:1,price:100000}]});
 const s=readState(f.db).state,bank=s.accounts.find(a=>a.group==='cash_bank'&&a.active).id;
 await run(a2,'payment.record',{type:'customer',id:s.invoices[0].id,date:'2020-01-02',amount:'111000',accountId:bank,reference:'PPN-BANK-FUND'});
 const position=async()=>(await request(f.app,'/api/state',{headers:a2})).body.state.ppnPosition;
 let p=await position();assert.equal(p.payable,'11000');assert.equal(p.net,'-11000');assert.equal(p.banks.find(b=>b.id===bank).balance,'111000');
 const input={date:'2020-01-03',bankAccountId:bank,amount:'4000',reference:'PPN-PAY-1',notes:'Setoran parsial'};
 for(const username of ['admin1','admin3','doni']){const h=await f.login(username);assert.equal((await f.command(h,'ppn.pay',input)).status,403);assert.equal((await request(f.app,'/api/state',{headers:h})).body.state.ppnPosition,undefined);}
 const before=encode(readState(f.db));for(const bad of [{...input,amount:'11001'},{...input,amount:'0'},{...input,amount:'1.5'},{...input,bankAccountId:'EXP-TAX'},{...input,date:'2019-12-31'},{...input,date:'9999-12-31'},{...input,reference:''}])assert.notEqual((await f.command(a2,'ppn.pay',bad)).status,200);assert.equal(encode(readState(f.db)),before);
 const once={requestId:'ppn-admin2-pay-once-123456',revision:readState(f.db).revision};await run(a2,'ppn.pay',input,once);await run(a2,'ppn.pay',input,once);
 p=await position();assert.equal(p.payable,'7000');assert.equal(p.net,'-7000');assert.equal(p.paid,'4000');assert.equal(p.banks.find(b=>b.id===bank).balance,'107000');assert.equal(p.history.length,1);assert.equal(p.history[0].createdBy,'Admin 2');assert.equal(p.history[0].expenseAccountId,'PPN-OUT');
 const lines=JSON.parse(f.db.prepare('SELECT body FROM journals WHERE source=?').get(p.history[0].id).body);assert(lines.some(l=>l.account==='vat:PPN-OUT'&&l.debit==='4000'));assert(lines.some(l=>l.account==='bank:'+bank&&l.credit==='4000'));assert(!lines.some(l=>l.account.startsWith('expense:')));
 assert.notEqual((await f.command(a2,'ppn.pay',input)).status,200);await run(a2,'ppn.pay',{...input,amount:'7000',reference:'PPN-PAY-2'});p=await position();assert.equal(p.payable,'0');assert.equal(p.net,'0');assert.equal(p.paid,'11000');assert.equal(p.banks.find(b=>b.id===bank).balance,'100000');assert.notEqual((await f.command(a2,'ppn.pay',{...input,amount:'1',reference:'NO-PPN'})).status,200);
 const {financialReport}=await import('../src/financial-reports-model.js');const r=financialReport(readState(f.db).state,'0001-01-01','9999-12-31');assert.equal(r.difference,0n);assert.equal(r.expenses,0n);assert.equal(r.netProfit,15000n);verifyAudit(f.db);
});

test('user creation requires no email, and edits without email preserve existing Access identity metadata',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const h=await f.login('super');
 const r=await request(f.app,'/api/users',{method:'POST',headers:h,input:{username:'newadmin',name:'New Admin',role:'admin1',password,active:true}});assert.equal(r.status,200,encode(r.body));assert.equal(f.db.prepare('SELECT email FROM users WHERE username=?').get('newadmin').email,null);
 const login=await request(f.app,'/api/login',{method:'POST',input:{username:'newadmin',password}});assert.equal(login.status,200);
 await saveUser(f.db,{username:'admin1',name:'Admin 1',role:'admin1',password:password+'new'},'test',true);assert.equal(f.db.prepare('SELECT email FROM users WHERE username=?').get('admin1').email,'admin1@example.com');
 await saveUser(f.db,{username:'noemail',name:'No Email Admin',role:'admin2',password},'test',true);assert.equal(f.db.prepare('SELECT email FROM users WHERE username=?').get('noemail').email,null);verifyAudit(f.db);
});

test('short passwords create and reset users without email, revoke sessions and still require correct credentials',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const h=await f.login('super');
 const input={username:'shortadmin',name:'Short Admin',role:'admin1',password:'a',active:true};const r=await request(f.app,'/api/users',{method:'POST',headers:h,input});assert.equal(r.status,200,encode(r.body));
 const login=await request(f.app,'/api/login',{method:'POST',input:{username:'shortadmin',password:'a'}});assert.equal(login.status,200);const old={cookie:login.headers['set-cookie'].split(';')[0]};assert.equal((await request(f.app,'/api/state',{headers:old})).status,200);
 await saveUser(f.db,{...input,password:'admin1'},'test');assert.equal((await request(f.app,'/api/state',{headers:old})).status,401);assert.equal((await request(f.app,'/api/login',{method:'POST',input:{username:'shortadmin',password:'admin1'}})).status,200);assert.equal((await request(f.app,'/api/login',{method:'POST',input:{username:'shortadmin',password:'wrong'}})).status,401);
 await assert.rejects(saveUser(f.db,{username:'emptyadmin',name:'Empty',role:'admin1',password:''},'test'));verifyAudit(f.db);
});

test('production can use HTTPS username/password login without Access, while partial Access configuration is rejected',()=>{
 const cfg=configuration({NODE_ENV:'production',APP_ORIGIN:'https://erp.example.com'});assert.equal(cfg.issuer,'');assert.equal(cfg.audience,'');
 assert.throws(()=>configuration({NODE_ENV:'production',APP_ORIGIN:'http://erp.example.com'}));assert.throws(()=>configuration({NODE_ENV:'production',APP_ORIGIN:'https://erp.example.com',CF_ACCESS_ISSUER:'https://team.cloudflareaccess.com'}));assert.throws(()=>configuration({NODE_ENV:'production',APP_ORIGIN:'https://erp.example.com',CF_ACCESS_AUD:'aud'}));
});

test('optional Access validates signed tokens but requires no per-user email mapping',async t=>{
 const f=await fixture();t.after(()=>f.db.close());await saveUser(f.db,{username:'emailfree',name:'Email Free',role:'admin1',password:'admin1'},'test');
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});const key=publicKey.export({format:'jwk'});key.kid='access-key';const cfg={...config,production:true,issuer:'https://team.cloudflareaccess.com',audience:'erp'};
 const app=createApp(f.db,cfg,{fetcher:async()=>({ok:true,json:async()=>({keys:[key]})})});
 const now=Math.floor(Date.now()/1000),head=Buffer.from(JSON.stringify({alg:'RS256',kid:'access-key'})).toString('base64url'),payload=Buffer.from(JSON.stringify({iss:cfg.issuer,aud:['erp'],email:'gateway@example.com',iat:now,exp:now+300})).toString('base64url'),body=head+'.'+payload,token=body+'.'+sign('RSA-SHA256',Buffer.from(body),privateKey).toString('base64url');
 const login=await request(app,'/api/login',{method:'POST',headers:{'cf-access-jwt-assertion':token},input:{username:'emailfree',password:'admin1'}});assert.equal(login.status,200,encode(login.body));const cookie=login.headers['set-cookie'].split(';')[0];assert.equal((await request(app,'/api/state',{headers:{cookie,'cf-access-jwt-assertion':token}})).status,200);assert.equal((await request(app,'/api/state',{headers:{cookie}})).status,401);assert.equal((await request(app,'/api/login',{method:'POST',headers:{'cf-access-jwt-assertion':'invalid'},input:{username:'emailfree',password:'admin1'}})).status,401);
});

test('sales Nota Order saves validated terms/discount and notes; edits reallocate safely and invoice inherits terms and discount once',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni'),a2=await f.login('admin2');
 const input={customer:'Toko Demo Lebak',deliveryDate:'2026-12-01',letterhead:'B',paymentTerms:'Net 60',discountPercent:'10.50',notes:'Note satu',notes2:'Note dua',expedition:'Cargo BBI',lines:[{sku:'OXF-BLK-XL',qty:2,unit:'pcs',price:1}]};
 const before=encode(readState(f.db));for(const patch of [{paymentTerms:'Net 999'},{paymentTerms:''},{discountPercent:'101'},{discountPercent:'-1'},{discountPercent:'1.001'},{notes2:'x'.repeat(501)}])assert.notEqual((await f.command(sales,'so.create',{...input,...patch})).status,200);assert.equal(encode(readState(f.db)),before);
 const created=await f.command(sales,'so.create',input);assert.equal(created.status,200,encode(created.body));let order=readState(f.db).state.orders[0];const id=order.id;assert.equal(order.paymentTerms,'Net 60');assert.equal(order.discountPercent,'10.5');assert.equal(order.notes2,'Note dua');assert.equal(order.expedition,'Cargo BBI');assert.equal(order.total,250000);assert.equal(order.lines[0].price,125000);
 const edited=await f.command(sales,'so.edit',{...input,id,notes2:'Simpan perubahan'});assert.equal(edited.status,200,encode(edited.body));order=readState(f.db).state.orders[0];assert.equal(order.id,id);assert.equal(order.notes2,'Simpan perubahan');assert.equal(readState(f.db).state.orders.length,1);
 const issued=await f.command(a2,'invoice.issue',{id,date:'2026-12-01',priceLevel:'R',authorized:true,final:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:2,price:100000}]});assert.equal(issued.status,200,encode(issued.body));const s=readState(f.db).state,invoice=s.invoices[0];assert.equal(invoice.discountPercent,'10.5');assert.equal(invoice.total,179000);assert.equal(invoice.dueDate,'2027-01-30');assert.equal(invoice.paymentTerms,'Net 60');assert.equal(invoice.letterhead,'B');assert.equal(s.orders[0].total,250000);verifyAudit(f.db);
});

test('warehouse migration is atomic, audited once, and leaves journals intact',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bbi-warehouse-')),file=join(dir,'test.sqlite');
 try{let db=openDatabase(file);const state=initialState(true);state.balances=[{sku:'OXF-BLK-XL',warehouseId:'lebak',quantityPcs:120},{sku:'OXF-BLK-XL',warehouseId:'kediri',quantityPcs:24}];db.prepare('UPDATE state SET body=? WHERE id=1').run(encode(state));db.exec('DELETE FROM schema_migrations WHERE version=5');const journals=encode(db.prepare('SELECT * FROM journals').all());db.close();db=openDatabase(file);assert.deepEqual(readState(db).state.balances,[{sku:'OXF-BLK-XL',warehouseId:'lebak',quantityPcs:144}]);assert.equal(encode(db.prepare('SELECT * FROM journals').all()),journals);assert.equal(db.prepare("SELECT count(*) n FROM audit WHERE action='migration.warehouse-lebak'").get().n,1);verifyAudit(db);const once=encode(readState(db));db.close();db=openDatabase(file);assert.equal(encode(readState(db)),once);verifyAudit(db);db.close();}finally{rmSync(dir,{recursive:true,force:true});}
});

test('new product creation time is server-owned; editing preserves it and manual arrivals endpoint is disabled',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const admin=await f.login('admin1'),superuser=await f.login('super');
 const input={sku:'NEW-TEST',name:'New',size:'M',color:'Blue',purchasePrice:'1000',sellingPrice:'1300',unit:'pcs',notes:'',createdAt:'2000-01-01T00:00:00Z'};
 assert.equal((await f.command(admin,'product.save',input)).status,200);
 const created=readState(f.db).state.products.find(p=>p.sku===input.sku).createdAt;assert(created.startsWith(new Date().toISOString().slice(0,10)));
 assert.equal((await f.command(admin,'product.save',{...input,originalSku:input.sku,name:'Updated'})).status,200);
 assert.equal(readState(f.db).state.products.find(p=>p.sku===input.sku).createdAt,created);
 const snapshot=await request(f.app,'/api/state',{headers:await f.login('doni')});assert.equal('newArrivalSkus' in snapshot.body.state,false);
 assert.notEqual((await f.command(superuser,'arrival.set',{sku:input.sku,selected:false})).status,200);
});

test('offline catalogue and shell use sales-only endpoint with no private customer data or cost leakage',async t=>{
 const f=await fixture();t.after(()=>f.db.close());assert.equal((await request(f.app,'/api/offline-catalog')).status,401);
 const sales=await f.login('doni'),data=await request(f.app,'/api/offline-catalog',{headers:sales});assert.equal(data.status,200);assert.equal(data.body.owner.name,'Doni');assert.equal(data.body.products.length,5);assert(!encode(data.body).includes('purchasePrice'));assert(!encode(data.body).includes('customers'));
 for(const username of ['admin1','admin2','admin3','super'])assert.equal((await request(f.app,'/api/offline-catalog',{headers:await f.login(username)})).status,403);
 for(const path of ['/catalog-sw.js','/offline-store.js','/offline-catalog.html','/offline-catalog.js','/offline-catalog.css']){const r=await request(f.app,path);assert.equal(r.status,200);assert.equal(r.headers['cache-control'],'no-store');}
});

test('removing legacy new-arrival settings is audited once without changing products or journals',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bbi-remove-arrivals-')),file=join(dir,'test.sqlite');
 try{let db=openDatabase(file);const state=initialState(true);state.newArrivalSkus=['OXF-BLK-XL'];db.prepare('UPDATE state SET body=? WHERE id=1').run(encode(state));db.exec('DELETE FROM schema_migrations WHERE version=7');const products=encode(state.products),journals=encode(db.prepare('SELECT * FROM journals').all()),auditCount=db.prepare("SELECT count(*) n FROM audit WHERE action='migration.remove-new-arrivals'").get().n;db.close();
 db=openDatabase(file);assert.equal('newArrivalSkus' in readState(db).state,false);assert.equal(encode(readState(db).state.products),products);assert.equal(encode(db.prepare('SELECT * FROM journals').all()),journals);verifyAudit(db);const once=encode(readState(db));assert.equal(db.prepare("SELECT count(*) n FROM audit WHERE action='migration.remove-new-arrivals'").get().n,auditCount+1);db.close();db=openDatabase(file);assert.equal(encode(readState(db)),once);verifyAudit(db);db.close();}finally{rmSync(dir,{recursive:true,force:true});}
});

test('offline customer context is sales scoped; queued SO replay returns one order with authoritative prices',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const doni=await f.login('doni'),lutfi=await f.login('lutfi');
 const context=await request(f.app,'/api/offline-sales-context',{headers:doni});assert.equal(context.status,200);assert.deepEqual(context.body.customers.map(c=>c.name),['Toko Demo Lebak']);assert(!encode(context.body).includes('password'));assert.equal((await request(f.app,'/api/offline-sales-context')).status,401);assert.equal((await request(f.app,'/api/offline-sales-context',{headers:await f.login('admin2')})).status,403);
 const input={customer:'Toko Demo Lebak',paymentTerms:'Net 45',letterhead:'B',discountPercent:'5',deliveryDate:'2027-01-15',lines:[{sku:'OXF-BLK-XL',qty:20,unit:'lusin',price:'1'}]};const extra={requestId:'offline-so-permanent-client-request',revision:readState(f.db).revision};
 const first=await f.command(doni,'so.create',input,extra);assert.equal(first.status,200);assert(first.body.orderId);const replay=await f.command(doni,'so.create',input,{...extra,revision:readState(f.db).revision});assert.deepEqual(replay.body,first.body);
 const state=readState(f.db).state;assert.equal(state.orders.length,1);assert.equal(state.purchaseOrders.length,1);assert.equal(state.orders[0].lines[0].quantityPcs,240);assert.equal(state.orders[0].lines[0].price,125000);assert.equal(state.orders[0].paymentTerms,'Net 45');
 assert.equal((await f.command(lutfi,'so.create',input)).status,403);assert.equal(readState(f.db).state.orders.length,1);verifyAudit(f.db);
});

test('Admin 1/2/3 cannot read or mutate Sales Orders; Admin 2 still receives invoice drafts',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni');assert.equal((await f.command(sales,'so.create',{customer:'Toko Demo Lebak',paymentTerms:'Net 45',deliveryDate:'2027-01-15',letterhead:'B',lines:[{sku:'OXF-BLK-XL',qty:150}]})).status,200);
 const original=encode(readState(f.db)),order=readState(f.db).state.orders[0];
 for(const role of ['admin1','admin2','admin3']){const headers=await f.login(role),snapshot=await request(f.app,'/api/state',{headers});assert.equal(snapshot.body.state.orders,undefined);if(role==='admin2'){assert.equal(snapshot.body.state.invoiceDrafts[0].id,order.id);assert.equal(snapshot.body.state.invoiceDrafts[0].paymentTerms,'Net 45');assert.equal(snapshot.body.state.invoiceDrafts[0].history,undefined);assert.equal(snapshot.body.state.invoiceDrafts[0].lines,undefined);}else assert.equal(snapshot.body.state.invoiceDrafts,undefined);for(const action of ['so.create','so.edit','so.delete'])assert.equal((await f.command(headers,action,{id:order.id})).status,403);}
 assert.equal(encode(readState(f.db)),original);assert.equal((await request(f.app,'/api/state',{headers:sales})).body.state.orders.length,1);assert.equal((await request(f.app,'/api/state',{headers:await f.login('super')})).body.state.orders.length,1);
});

test('only admins edit SKU; all sales are denied edits and uploads while catalogue remains readable',async t=>{
 const f=await fixture();t.after(()=>f.db.close());await saveUser(f.db,{username:'dipa',name:'Dipa',role:'sales',password},'test');const sku='CLN-GRY-L',before=readState(f.db).state,costs=before.products.find(p=>p.sku===sku).purchasePrice,balances=encode(before.balances);
 for(const username of ['admin1','admin2','admin3','super']){const h=await f.login(username),product=readState(f.db).state.products.find(p=>p.sku===sku);assert.equal((await f.command(h,'product.edit',{...product,originalSku:sku,name:'Produk '+username})).status,200);}
 for(const username of ['doni','lutfi','dipa']){const h=await f.login(username),stateBefore=encode(readState(f.db));for(const action of ['product.edit','product.save','product.delete'])assert.equal((await f.command(h,action,{originalSku:sku,sku,name:'Tidak boleh berubah',notes:'blocked'})).status,403);
 assert.equal((await request(f.app,'/api/attachments',{method:'POST',headers:h,input:{type:'product',owner:sku,slot:'auto',base64:'AA=='}})).status,403);assert.equal(encode(readState(f.db)),stateBefore);assert(!(await request(f.app,'/api/me',{headers:h})).body.actions.includes('product.edit'));assert.equal((await request(f.app,'/api/offline-catalog',{headers:h})).status,200);
 }
 assert.equal(readState(f.db).state.products.find(p=>p.sku===sku).purchasePrice,costs);assert.equal(encode(readState(f.db).state.balances),balances);verifyAudit(f.db);
});

test('all SKU editors upload up to six product photos; retries are idempotent and first photo is catalogue icon',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',sku='OXF-BLK-XL';let first;const roles=['admin1','admin2','admin3','super','admin1'];
 for(const [i,username] of roles.entries()){const headers=await f.login(username),input={type:'product',owner:sku,slot:'auto',base64:png,uploadId:'photo-upload-user-'+String(i).padStart(16,'0')};const saved=await request(f.app,'/api/attachments',{method:'POST',headers,input});assert.equal(saved.status,200);assert.equal(saved.body.slot,String(i+1));if(!i){first=saved.body;const retry=await request(f.app,'/api/attachments',{method:'POST',headers,input});assert.deepEqual(retry.body,saved.body);}}
 const sales=await f.login('doni'),admin=await f.login('admin3');const sixth=await request(f.app,'/api/attachments',{method:'POST',headers:admin,input:{type:'product',owner:sku,slot:'auto',base64:png,uploadId:'sixth-photo-upload-request'}});assert.equal(sixth.status,200);assert.equal(sixth.body.slot,'6');
 const seventh=await request(f.app,'/api/attachments',{method:'POST',headers:admin,input:{type:'product',owner:sku,slot:'auto',base64:png,uploadId:'seventh-photo-upload-request'}});assert.equal(seventh.status,409);assert.equal(f.db.prepare("SELECT count(*) n FROM attachments WHERE owner_type='product' AND owner_id=?").get(sku).n,6);
 const state=await request(f.app,'/api/state',{headers:sales});assert.equal(state.body.attachments.filter(a=>a.owner_id===sku)[0].id,first.id);assert.equal((await request(f.app,'/api/attachments/'+first.id,{headers:sales})).status,200);const catalogue=await request(f.app,'/api/offline-catalog',{headers:sales});assert.equal(catalogue.body.products.find(p=>p.sku===sku).photos[0].id,first.id);
 const replaced=await request(f.app,'/api/attachments',{method:'POST',headers:admin,input:{type:'product',owner:sku,slot:'1',base64:png,uploadId:'replace-first-photo-request'}});assert.equal(replaced.status,200);assert.equal(replaced.body.id,first.id);assert.equal(f.db.prepare('SELECT count(*) n FROM attachments').get().n,6);
 const bad=Buffer.from(png,'base64');bad.writeUInt32BE(1201,16);assert.equal((await request(f.app,'/api/attachments',{method:'POST',headers:admin,input:{type:'product',owner:sku,slot:'1',base64:bad.toString('base64')}})).status,400);
 assert.equal((await request(f.app,'/api/attachments',{method:'POST',headers:admin,input:{type:'product',owner:sku,slot:'7',base64:png}})).status,400);assert.equal((await request(f.app,'/api/attachments',{method:'POST',input:{type:'product',owner:sku,slot:'auto',base64:png}})).status,401);verifyAudit(f.db);
});

test('standalone return credit commands are role-scoped and idempotent, without invoice lookup; issued notes balance ledger',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const a1=await f.login('admin1'),a2=await f.login('admin2'),a3=await f.login('admin3'),sales=await f.login('doni');
 const input={type:'customer',party:'Toko Demo Lebak',date:'2026-12-01',letterhead:'A',reason:'Retur nota kredit tanpa invoice',lines:[{sku:'OXF-BLK-XL',quantityPcs:2,selected:true}]};
 const before=encode(readState(f.db));assert.equal((await f.command(a2,'credit-note.request',input)).status,403);assert.equal((await f.command(sales,'credit-note.request',input)).status,403);assert.equal(encode(readState(f.db)),before);
 const once={requestId:'standalone-credit-customer-once',revision:readState(f.db).revision};assert.equal((await f.command(a3,'credit-note.request',input,once)).status,200);assert.equal((await f.command(a3,'credit-note.request',input,once)).status,200);let s=readState(f.db).state;assert.equal(s.returns.length,1);assert.equal(s.creditNotes.length,0);assert.equal(s.returns[0].sourceId,null);
 const decision={id:s.returns[0].id,decision:'approve',physicalConfirmed:true,note:'Diterima dan disetujui di Lebak',warehouseId:'lebak'},approveOnce={requestId:'standalone-credit-approval-once',revision:readState(f.db).revision};assert.equal((await f.command(a1,'return.decide',decision,approveOnce)).status,200);assert.equal((await f.command(a1,'return.decide',decision,approveOnce)).status,200);
 s=readState(f.db).state;assert.equal(s.creditNotes.length,1);assert.equal(s.creditNotes[0].amount,'277500');assert.equal(f.db.prepare('SELECT count(*) n FROM journals WHERE source=?').get(s.creditNotes[0].id).n,1);const view=(await request(f.app,'/api/state',{headers:a2})).body.state;assert.equal(view.creditNotes[0].remaining,'277500');assert.equal(view.creditNoteBalances.customers.find(c=>c.party==='Toko Demo Lebak').amount,'277500');verifyAudit(f.db);
 const bad={...input,type:'supplier',party:'Vendor Demo Sandang',ppnAmount:'0',physicalConfirmed:true,approveNow:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:99999,selected:true}]},snapshot=encode(readState(f.db));assert.notEqual((await f.command(a1,'credit-note.request',bad)).status,200);assert.equal(encode(readState(f.db)),snapshot);
});
test('commission API counts cash only at settlement and remains read-only',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni'),admin=await f.login('admin2'),superuser=await f.login('super');
 const run=async(h,a,i)=>{const r=await f.command(h,a,i);assert.equal(r.status,200,encode(r.body));};
 await run(sales,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-11-01',letterhead:'B',lines:[{sku:'OXF-BLK-XL',qty:1}]});let s=readState(f.db).state;
 await run(admin,'invoice.issue',{id:s.orders[0].id,date:'2026-11-01',priceLevel:'R',discountPercent:'0',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:1,price:100000}]});s=readState(f.db).state;const invoice=s.invoices[0],accountId=s.accounts.find(a=>a.group==='cash_bank').id,half=BigInt(invoice.total)/2n;
 await run(admin,'payment.record',{type:'customer',id:invoice.id,date:'2026-11-30',amount:String(half),accountId,reference:'COM-1'});
 assert.equal((await request(f.app,'/api/report?kind=commission&month=2026-11',{headers:superuser})).body.totalCommission,'0');
 await run(admin,'payment.record',{type:'customer',id:invoice.id,date:'2026-12-31',amount:String(BigInt(invoice.total)-half),accountId,reference:'COM-2'});
 const before=encode(readState(f.db));const result=await request(f.app,'/api/report?kind=commission&month=2026-12',{headers:superuser});assert.equal(result.status,200);assert.equal(result.body.records[0].salesperson,'Doni');assert.equal(result.body.totalBasis,String(invoice.total));assert.equal(encode(readState(f.db)),before);
 const commissionInput={month:'2026-12',salesperson:'Doni',date:'2026-12-31',bankAccountId:accountId,amount:'1000',reference:'COMM-PAY-1'};
 for(const name of ['doni','lutfi','admin1','admin2','admin3'])assert.equal((await f.command(await f.login(name),'commission.pay',commissionInput)).status,403);
 const revision=readState(f.db).revision,requestId='commission-retry-1234567890',profitBefore=financialReport(readState(f.db).state,'2026-12-01','2026-12-31');assert.equal((await f.command(superuser,'commission.pay',commissionInput,{revision,requestId})).status,200);assert.equal((await f.command(superuser,'commission.pay',commissionInput,{revision,requestId})).status,200);
 const afterPayment=encode(readState(f.db));assert.notEqual((await f.command(superuser,'commission.pay',commissionInput)).status,200);assert.equal(encode(readState(f.db)),afterPayment);
 assert.notEqual((await f.command(superuser,'commission.pay',{...commissionInput,amount:'999999',reference:'TOO-MUCH'})).status,200);
 const paidReport=await request(f.app,'/api/report?kind=commission&month=2026-12',{headers:superuser});const doniRow=paidReport.body.rows.find(r=>r.salesperson==='Doni');assert.equal(doniRow.paid,'1000');assert.equal(doniRow.remaining,String(BigInt(doniRow.commission)-1000n));
 const checks=readState(f.db).state.checks.filter(c=>c.purpose==='sales-commission');assert.equal(checks.length,1);const journal=JSON.parse(f.db.prepare('SELECT body FROM journals WHERE source=?').get(checks[0].id).body);assert(journal.some(l=>l.account==='bank:'+accountId&&l.credit==='1000'));assert(journal.some(l=>l.account.startsWith('expense:')&&l.debit==='1000'));verifyAudit(f.db);
 const profitAfter=financialReport(readState(f.db).state,'2026-12-01','2026-12-31');assert.equal(profitAfter.netProfit,profitBefore.netProfit-1000n);assert.equal(profitAfter.bank,profitBefore.bank-1000n);assert.equal(profitAfter.difference,0n);
 await run(superuser,'commission.pay',{...commissionInput,amount:doniRow.remaining,reference:'COMM-PAY-2'});assert.notEqual((await f.command(superuser,'commission.pay',{...commissionInput,amount:'1',reference:'COMM-PAY-3'})).status,200);
 const quarterly=await request(f.app,'/api/report?kind=commission&month=2026-12&frequency=quarterly',{headers:superuser});assert.equal(quarterly.status,200);assert.equal(quarterly.body.start,'2026-10-01');assert.equal(quarterly.body.ratePercent,1);assert.equal(quarterly.body.totalPaid,'0');
 assert.equal((await request(f.app,'/api/report?kind=commission&month=2026-11&frequency=quarterly',{headers:superuser})).status,400);
 const quarterPay={...commissionInput,frequency:'quarterly',amount:quarterly.body.totalCommission,reference:'QUARTER-1'};
 const quarterRevision=readState(f.db).revision;assert.equal((await f.command(superuser,'commission.pay',quarterPay,{revision:quarterRevision,requestId:'quarter-payment-retry-12345'})).status,200);assert.equal((await f.command(superuser,'commission.pay',quarterPay,{revision:quarterRevision,requestId:'quarter-payment-retry-12345'})).status,200);
 assert.equal((await request(f.app,'/api/report?kind=commission&month=2026-12&frequency=quarterly',{headers:superuser})).body.rows.find(r=>r.salesperson==='Doni').remaining,'0');verifyAudit(f.db);
 assert.equal((await request(f.app,'/api/report?kind=commission&month=2026-13',{headers:superuser})).status,400);
});
test('sales dashboard tracks SO through PO save/authorization/print, receipt and invoice with owner isolation',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const doni=await f.login('doni'),lutfi=await f.login('lutfi'),a1=await f.login('admin1'),a2=await f.login('admin2');
 const run=async(h,a,i)=>{const r=await f.command(h,a,i);assert.equal(r.status,200,encode(r.body));};
 const tracking=async()=>{const r=await request(f.app,'/api/state',{headers:doni});assert.equal(r.status,200);return r.body.state.orderTracking;};
 await run(doni,'so.create',{customer:'Toko Demo Lebak',deliveryDate:'2026-11-26',letterhead:'B',lines:[{sku:'OXF-BLK-XL',qty:200}]});const initial=readState(f.db).state,order=initial.orders[0],po=initial.purchaseOrders[0];
 assert.match((await tracking())[0].current,/Draft PO/);assert.equal((await request(f.app,'/api/state',{headers:lutfi})).body.state.orderTracking.length,0);
 assert.notEqual((await f.command(await f.login('admin3'),'shipping.confirm',{orderId:order.id,date:'2026-11-26',expedition:'JNE',trackingNumber:'PREMATURE'})).status,200);
 assert.notEqual((await f.command(a1,'po.print',{id:po.id})).status,200);
 await run(a1,'po.edit',{id:po.id,supplier:'Vendor Demo Sandang',warehouseId:'lebak',discountPercent:'0',paymentTerms:'Net 30',taxOption:'B',lines:po.lines});
 assert.equal((await tracking())[0].steps[2].status,'waiting');await run(a1,'po.approve',{id:po.id});assert.equal((await tracking())[0].steps[2].status,'done');assert.equal((await tracking())[0].steps[3].status,'waiting');
 const invoiceInput={id:order.id,date:'2026-11-26',priceLevel:'R',discountPercent:'0',final:true,authorized:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:200}]};const before=encode(readState(f.db));assert.notEqual((await f.command(a2,'invoice.issue',invoiceInput)).status,200);assert.equal(encode(readState(f.db)),before);
 await run(a1,'po.print',{id:po.id});assert.equal((await tracking())[0].steps[3].status,'done');
 await run(a2,'bill.finalize',{id:po.id,billReference:'TRACK-BILL-1',responseDate:'2026-11-26',authorized:true,final:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:56,price:85000}]});
 assert.equal((await tracking())[0].steps[4].status,'done');assert.match((await tracking())[0].current,/Proses Packing/);assert.equal(readState(f.db).state.balances.find(b=>b.sku==='OXF-BLK-XL'&&b.warehouseId==='lebak').quantityPcs,200);
 await run(a2,'invoice.issue',invoiceInput);const row=(await tracking())[0];assert.equal(row.steps[5].status,'done');assert.equal(row.invoiceIssued,true);assert.match(row.current,/Printed Invoice/);assert.equal(readState(f.db).state.balances.find(b=>b.sku==='OXF-BLK-XL'&&b.warehouseId==='lebak').quantityPcs,0);
 const a3=await f.login('admin3'),deliveryInput={orderId:order.id,date:'2026-11-27',expedition:'JNE Cargo',trackingNumber:'RESI-TRACK-001'};
 const workspace=(await request(f.app,'/api/state',{headers:a3})).body.state;assert.equal(workspace.invoices,undefined);assert.equal(workspace.shippingWorkspace.ready[0].orderId,order.id);
 for(const h of [doni,lutfi,a1,a2])assert.equal((await f.command(h,'shipping.confirm',deliveryInput)).status,403);
 const beforeDelivery=readState(f.db).state,ledgerBefore=f.db.prepare('SELECT * FROM journals ORDER BY source').all(),revision=readState(f.db).revision,requestId='delivery-tracking-retry-123456';
 assert.equal((await f.command(a3,'shipping.confirm',deliveryInput,{revision,requestId})).status,200);assert.equal((await f.command(a3,'shipping.confirm',deliveryInput,{revision,requestId})).status,200);
 assert.notEqual((await f.command(a3,'shipping.confirm',deliveryInput)).status,200);const afterDelivery=readState(f.db).state;
 assert.equal(afterDelivery.deliveryConfirmations.length,1);assert.deepEqual(afterDelivery.balances,beforeDelivery.balances);assert.deepEqual(f.db.prepare('SELECT * FROM journals ORDER BY source').all(),ledgerBefore);
 const delivered=(await tracking())[0];assert.equal(delivered.current,'Sudah terkirim');assert.equal(delivered.shipping.trackingNumber,'RESI-TRACK-001');assert.equal(delivered.hiddenFromDashboard,true);assert.equal((await request(f.app,'/api/state',{headers:lutfi})).body.state.orderTracking.length,0);assert.equal((await request(f.app,'/api/state',{headers:a3})).body.state.shippingWorkspace.ready.length,0);
 const text=encode(row);for(const secret of ['Vendor Demo Sandang','85000','costTotal','grossProfit','purchasePrice'])assert(!text.includes(secret));assert.equal((await request(f.app,'/api/report?kind=financial',{headers:doni})).status,403);
 assert.equal((await request(f.app,'/api/state',{headers:a1})).body.state.orderTracking,undefined);verifyAudit(f.db);
});
test('Doni saves six successive sales orders with unique numbers and shortage POs beyond the second order',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const doni=await f.login('doni'),lutfi=await f.login('lutfi');const ledgerBefore=f.db.prepare('SELECT * FROM journals ORDER BY source').all();
 for(let n=1;n<=6;n++){
 const name='Toko Uji Batch '+n;const customer=await f.command(doni,'customer.save',{name,terms:'Net 30',shippingAddress:'Alamat Uji '+n,geography:'Jawa'});assert.equal(customer.status,200,encode(customer.body));
 const saved=await f.command(doni,'so.create',{customer:name,paymentTerms:'Net 30',letterhead:'B',deliveryDate:'2027-01-15',lines:[{sku:'OXF-BLK-XL',qty:100,unit:'pcs'}]});assert.equal(saved.status,200,encode(saved.body));assert(saved.body.orderId);
 }
 const s=readState(f.db).state;assert.equal(s.orders.length,6);assert.equal(new Set(s.orders.map(o=>o.id)).size,6);assert.equal(new Set(s.orders.map(o=>o.customer)).size,6);assert.equal(s.purchaseOrders.length,5);assert.equal(s.reservations.reduce((n,r)=>n+r.quantityPcs,0),144);assert.equal(s.balances.find(b=>b.sku==='OXF-BLK-XL'&&b.warehouseId==='lebak').quantityPcs,144);assert.deepEqual(f.db.prepare('SELECT * FROM journals ORDER BY source').all(),ledgerBefore);
 assert.equal((await request(f.app,'/api/state',{headers:doni})).body.state.orders.length,6);assert.equal((await request(f.app,'/api/state',{headers:lutfi})).body.state.orders.length,0);verifyAudit(f.db);
});
test('SO edit/delete controls and server remain open for saved draft PO, then lock at Admin 1 authorization',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const sales=await f.login('doni'),a1=await f.login('admin1');
 const input={customer:'Toko Demo Lebak',deliveryDate:'2027-01-15',letterhead:'B',lines:[{sku:'OXF-BLK-XL',qty:200,unit:'pcs'}]};
 const run=async(h,a,i)=>{const r=await f.command(h,a,i);assert.equal(r.status,200,encode(r.body));return r;};
 const projected=async()=> (await request(f.app,'/api/state',{headers:sales})).body.state.orders[0];
 await run(sales,'so.create',input);let s=readState(f.db).state,orderId=s.orders[0].id,po=s.purchaseOrders[0];
 await run(a1,'po.edit',{id:po.id,supplier:'Vendor Demo Sandang',warehouseId:'lebak',discountPercent:'0',paymentTerms:'Net 30',taxOption:'B',lines:po.lines});assert.equal((await projected()).canEditSo,true);assert.equal((await projected()).canDeleteSo,true);
 await run(sales,'so.edit',{...input,id:orderId,lines:[{sku:'OXF-BLK-XL',qty:201,unit:'pcs'}]});s=readState(f.db).state;assert.equal(s.orders[0].id,orderId);assert.notEqual(s.purchaseOrders[0].id,po.id);assert.equal((await projected()).canEditSo,true);
 await run(sales,'so.delete',{id:orderId});assert.equal(readState(f.db).state.reservations.length,0);
 await run(sales,'so.create',input);s=readState(f.db).state;orderId=s.orders[0].id;po=s.purchaseOrders[0];
 await run(a1,'po.edit',{id:po.id,supplier:'Vendor Demo Sandang',warehouseId:'lebak',discountPercent:'0',paymentTerms:'Net 30',taxOption:'B',lines:po.lines});const stale=readState(f.db).revision;
 await run(a1,'po.approve',{id:po.id});const locked=await projected();assert.equal(locked.canEditSo,false);assert.equal(locked.canDeleteSo,false);const before=encode(readState(f.db));
 assert.equal((await f.command(sales,'so.edit',{...input,id:orderId},{revision:stale})).status,409);
 assert.notEqual((await f.command(sales,'so.edit',{...input,id:orderId})).status,200);assert.notEqual((await f.command(sales,'so.delete',{id:orderId})).status,200);assert.equal(encode(readState(f.db)),before);verifyAudit(f.db);
});
test('catalogue append is owner-scoped, atomic, idempotent, and locked by PO authorization',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const doni=await f.login('doni'),lutfi=await f.login('lutfi'),a1=await f.login('admin1');
 const run=async(h,a,i)=>{const r=await f.command(h,a,i);assert.equal(r.status,200,encode(r.body));return r;};
 await run(doni,'so.create',{customer:'Toko Demo Lebak',letterhead:'B',paymentTerms:'Net 45',discountPercent:'5',notes:'Keep SO notes',deliveryDate:'2027-01-15',lines:[{sku:'OXF-BLK-XL',qty:1,unit:'pcs'}]});let state=readState(f.db).state;const id=state.orders[0].id,balanceBefore=encode(state.balances),ledgerBefore=f.db.prepare('SELECT * FROM journals ORDER BY source').all();
 const input={id,lines:[{sku:'OXF-BLK-XL',qty:1,unit:'gros'},{sku:'TSH-WHT-M',qty:2,unit:'lusin'}]},revision=readState(f.db).revision,requestId='catalogue-append-retry-123456';
 assert.equal((await f.command(lutfi,'so.append',input)).status,403);assert.equal((await f.command(a1,'so.append',input)).status,403);
 assert.equal((await f.command(doni,'so.append',input,{revision,requestId})).status,200);assert.equal((await f.command(doni,'so.append',input,{revision,requestId})).status,200);state=readState(f.db).state;assert.equal(state.orders.length,1);assert.equal(state.orders[0].id,id);assert.equal(state.orders[0].lines.find(l=>l.sku==='OXF-BLK-XL').quantityPcs,145);assert.equal(state.orders[0].lines.find(l=>l.sku==='TSH-WHT-M').quantityPcs,24);assert.equal(state.orders[0].notes,'Keep SO notes');assert.equal(state.orders[0].discountPercent,'5');assert.equal(state.purchaseOrders[0].lines.find(l=>l.sku==='OXF-BLK-XL').quantityPcs,1);assert.equal(encode(state.balances),balanceBefore);assert.deepEqual(f.db.prepare('SELECT * FROM journals ORDER BY source').all(),ledgerBefore);
 const originalPO=state.purchaseOrders[0];await run(a1,'po.edit',{id:originalPO.id,supplier:'Vendor Demo Sandang',warehouseId:'lebak',discountPercent:'0',paymentTerms:'Net 30',taxOption:'B',lines:originalPO.lines});
 await run(doni,'so.append',{id,lines:[{sku:'OXF-BLK-XL',qty:1,unit:'pcs'}]});state=readState(f.db).state;const po=state.purchaseOrders[0];assert.notEqual(po.id,originalPO.id);assert.equal(po.lines[0].quantityPcs,2);
 await run(a1,'po.edit',{id:po.id,supplier:'Vendor Demo Sandang',warehouseId:'lebak',discountPercent:'0',paymentTerms:'Net 30',taxOption:'B',lines:po.lines});const stale=readState(f.db).revision;await run(a1,'po.approve',{id:po.id});const locked=encode(readState(f.db));assert.equal((await f.command(doni,'so.append',input,{revision:stale})).status,409);assert.equal((await f.command(doni,'so.append',input)).status,409);assert.equal(encode(readState(f.db)),locked);
 assert.equal((await request(f.app,'/api/state',{headers:doni})).body.state.orders[0].canEditSo,false);verifyAudit(f.db);
});
test('SKU import/export has preview, admin-only atomic import, role-filtered export and idempotent commit',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const admin=await f.login('admin1'),sales=await f.login('doni'),input={fileName:'sku.csv',base64:Buffer.from('kode_sku,nama_barang,size,warna,harga_beli,satuan,keterangan\nBULK-001,Barang Import,M,Biru,100000,pcs,Uji import\n').toString('base64')};
 assert.equal((await request(f.app,'/api/sku/export?format=csv')).status,401);const catalogue=await request(f.app,'/api/sku/export?format=csv',{headers:sales});assert.equal(catalogue.status,200);assert(!catalogue.body.toString().includes('harga_beli'));assert(!catalogue.body.toString().includes('stok_pcs'));
 assert.equal((await request(f.app,'/api/sku/import-preview',{method:'POST',headers:sales,input})).status,403);assert.equal((await f.command(sales,'product.import',input)).status,403);
 const before=encode(readState(f.db)),preview=await request(f.app,'/api/sku/import-preview',{method:'POST',headers:admin,input});assert.equal(preview.status,200);assert.equal(preview.body.summary.created,1);assert.equal(encode(readState(f.db)),before);assert.equal(preview.body.products,undefined);
 const revision=preview.body.revision,requestId='sku-import-retry-123456789',payload={...input,previewHash:preview.body.previewHash};assert.equal((await f.command(admin,'product.import',payload,{revision,requestId})).status,200);assert.equal((await f.command(admin,'product.import',payload,{revision,requestId})).status,200);let s=readState(f.db).state;assert.equal(s.products.filter(p=>p.sku==='BULK-001').length,1);assert.equal(s.products.find(p=>p.sku==='BULK-001').sellingPrice,130000);const previous=JSON.parse(before).state;for(const k of ['balances','costPools','invoices','bills'])assert.deepEqual(s[k],previous[k]);
 const excel=await exportSkuFile({...s,products:[{...s.products.find(p=>p.sku==='BULK-001'),sku:'BULK-XLSX'}]}, {role:'admin1'},'xlsx'),excelInput={fileName:'sku.xlsx',base64:excel.bytes.toString('base64')};const excelPreview=await request(f.app,'/api/sku/import-preview',{method:'POST',headers:admin,input:excelInput});assert.equal(excelPreview.status,200);assert.equal(excelPreview.body.errors.length,0);assert.equal((await f.command(admin,'product.import',{...excelInput,previewHash:excelPreview.body.previewHash},{revision:excelPreview.body.revision})).status,200);assert(readState(f.db).state.products.some(p=>p.sku==='BULK-XLSX'));
 assert.equal((await request(f.app,'/api/sku/export?format=xlsx&template=1',{headers:sales})).status,403);assert.equal((await request(f.app,'/api/sku/import-preview',{method:'POST',headers:{...admin,'x-csrf-token':'bad'},input})).status,403);
 const invalid={fileName:'bad.csv',base64:Buffer.from('kode_sku,nama_barang,size,warna,harga_beli,satuan\nVALID-NEW,Valid,M,Biru,100000,pcs\nINVALID,Bad,M,Biru,abc,pcs\n').toString('base64')};const bad=await request(f.app,'/api/sku/import-preview',{method:'POST',headers:admin,input:invalid});assert.equal(bad.body.errors.length,1);const intact=encode(readState(f.db));assert.notEqual((await f.command(admin,'product.import',{...invalid,previewHash:bad.body.previewHash})).status,200);assert.equal(encode(readState(f.db)),intact);
 const stalePreview=await request(f.app,'/api/sku/import-preview',{method:'POST',headers:admin,input:invalid});assert.equal((await f.command(admin,'product.import',payload,{revision:stalePreview.body.revision-1})).status,409);verifyAudit(f.db);
});
test('customer import/export endpoints are superadmin-only, preview read-only, save atomic and replay idempotent',async t=>{
 const f=await fixture();t.after(()=>f.db.close());const input={fileName:'customers.csv',base64:Buffer.from('nama_customer,sales,term_of_payment,geografi\nToko Customer Import,Doni,Net 45,Jawa\n').toString('base64')};
 assert.equal((await request(f.app,'/api/customers/export?format=csv')).status,401);
 for(const username of ['doni','admin1','admin2','admin3']){const h=await f.login(username);assert.equal((await request(f.app,'/api/customers/export?format=csv',{headers:h})).status,403);assert.equal((await request(f.app,'/api/customers/import-preview',{method:'POST',headers:h,input})).status,403);assert.equal((await f.command(h,'customer.import',input)).status,403);}
 const h=await f.login('super'),before=encode(readState(f.db).state),preview=await request(f.app,'/api/customers/import-preview',{method:'POST',headers:h,input});assert.equal(preview.status,200,encode(preview.body));assert.equal(preview.body.summary.created,1);assert(!Object.hasOwn(preview.body,'customers'));assert.equal(encode(readState(f.db).state),before);
 assert.equal((await request(f.app,'/api/customers/import-preview',{method:'POST',headers:{...h,'x-csrf-token':'wrong'},input})).status,403);
 const requestId='customer-import-request-001',body={...input,previewHash:preview.body.previewHash};const result=await f.command(h,'customer.import',body,{requestId,revision:preview.body.revision});assert.equal(result.status,200,encode(result.body));const after=readState(f.db),again=await f.command(h,'customer.import',body,{requestId,revision:preview.body.revision});assert.equal(again.status,200);assert.equal(readState(f.db).revision,after.revision);assert.equal(after.state.customers.filter(c=>c.name==='Toko Customer Import').length,1);
 for(const key of ['orders','invoices','payments','balances','bills'])assert.deepEqual(after.state[key],JSON.parse(before)[key]);
 const stale=await f.command(h,'customer.import',body,{revision:preview.body.revision});assert.equal(stale.status,409);assert.equal(readState(f.db).revision,after.revision);
 const exported=await request(f.app,'/api/customers/export?format=csv',{headers:h});assert.equal(exported.status,200);assert(exported.body.toString().includes('Toko Customer Import'));assert(!exported.body.toString().includes('documentPhotos'));verifyAudit(f.db);
});
