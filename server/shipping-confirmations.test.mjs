import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initialState,openDatabase,readState,encode,verifyAudit} from './database.mjs';
import {confirmShipping,shippingHiddenAfter} from './shipping-confirmations.mjs';
import {orderTracking} from './order-tracking.mjs';
const user={id:'A3',name:'Admin 3',role:'admin3'};
function fixture(){const s=initialState(true);s.orders=[{id:'SO1',date:'2026-11-01',customer:'Toko Doni',salesperson:'Doni',review:[]}];s.invoices=[{id:'INV1',orderId:'SO1',date:'2026-11-02',authorizedAt:'2026-11-02T01:00:00Z',warehouseId:'lebak'}];s.deliveryConfirmations=[];return s;}
const input={orderId:'SO1',date:'2026-11-03',expedition:'JNE',trackingNumber:'RESI-001'};
test('shipping requires authorized invoice, role, valid date, carrier and tracking number without partial writes',()=>{
 for(const change of [{orderId:'other'},{date:'2026-11-01'},{date:'2026-02-30'},{date:'9999-01-01'},{expedition:' '},{trackingNumber:''},{trackingNumber:'X'.repeat(121)}]){const s=fixture(),before=encode(s);assert.throws(()=>confirmShipping(s,{...input,...change},user));assert.equal(encode(s),before);}
 const s=fixture();s.invoices[0].authorizedAt=null;assert.throws(()=>confirmShipping(s,input,user));s.invoices[0].authorizedAt='2026-11-02T01:00:00Z';for(const role of ['sales','admin1','admin2'])assert.throws(()=>confirmShipping(s,input,{role}));
 const beforeBalances=encode(s.balances);const row=confirmShipping(s,input,user);assert.equal(row.recordedBy,'Admin 3');assert.equal(encode(s.balances),beforeBalances);assert.throws(()=>confirmShipping(s,input,user));assert.equal(s.deliveryConfirmations.length,1);
});
test('7-calendar-day visibility is exact across month/year/leap day, while records remain retained',()=>{
 assert.equal(shippingHiddenAfter('2026-12-28'),'2027-01-04');assert.equal(shippingHiddenAfter('2028-02-25'),'2028-03-03');
 const s=fixture();confirmShipping(s,input,user);const actor={role:'sales',name:'Doni'},before=encode(s);
 assert.equal(orderTracking(s,actor,'2026-11-09')[0].hiddenFromDashboard,false);const day7=orderTracking(s,actor,'2026-11-10')[0];assert.equal(day7.hiddenFromDashboard,true);assert.equal(day7.current,'Sudah terkirim');assert.equal(day7.shipping.expedition,'JNE');assert.equal(day7.shipping.trackingNumber,'RESI-001');assert.equal(encode(s),before);assert.equal(orderTracking(s,{role:'sales',name:'Lutfi'}).length,0);
});
test('delivery migration initializes only metadata, runs once, retains prior documents and journals',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bbi-shipping-'));const path=join(dir,'test.sqlite');let db;
 try{db=openDatabase(path);const before=readState(db);delete before.state.deliveryConfirmations;db.prepare('UPDATE state SET body=? WHERE id=1').run(encode(before.state));db.prepare('DELETE FROM schema_migrations WHERE version=9').run();const journals=db.prepare('SELECT * FROM journals').all();db.close();db=openDatabase(path);const after=readState(db);assert.deepEqual(after.state.deliveryConfirmations,[]);assert.equal(after.revision,before.revision+1);assert.deepEqual(after.state.orders,before.state.orders);assert.deepEqual(db.prepare('SELECT * FROM journals').all(),journals);verifyAudit(db);const revision=after.revision;db.close();db=openDatabase(path);assert.equal(readState(db).revision,revision);assert.equal(db.prepare("SELECT count(*) n FROM audit WHERE action='migration.delivery-confirmations'").get().n,1);
 }finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});
