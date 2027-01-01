import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase,initialState,readState,encode,verifyAudit} from './database.mjs';
import {applyCommand,projectState} from './commands.mjs';
import {syncLedger} from './ledger.mjs';
import {financialReport} from '../src/financial-reports-model.js';
import {documentBalance} from '../src/payments-model.js';
import {creditNoteBalance} from '../src/credit-notes.js';
import {arAgingSummary} from '../src/ar-aging-model.js';
import {customerDirectory} from '../src/customer-center-model.js';
import {apAgingSummary} from '../src/ap-aging-model.js';
const actors={sales:{id:'d',name:'Doni',role:'sales'},a1:{id:'a1',name:'Admin 1',role:'admin1'},a2:{id:'a2',name:'Admin 2',role:'admin2'},a3:{id:'a3',name:'Admin 3',role:'admin3'}};
function fresh(){const s=initialState(true);s.users=Object.values(actors).map(a=>({...a,active:true}));return s;}
const req=(type,party,extra={})=>({type,party,date:'2026-12-01',reason:'Retur untuk nota kredit',letterhead:'A',ppnAmount:'17000',physicalConfirmed:true,approveNow:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:2,selected:true}],...extra});
const run=(s,actor,action,input)=>{const copy=structuredClone(s);const result=applyCommand(copy,actors[actor],action,input);Object.assign(s,copy);return result;};
function approve(s,r){return run(s,'a1','return.decide',{id:r.id,decision:'approve',physicalConfirmed:true,note:'Barang diterima di Lebak dan nilai disetujui',warehouseId:'lebak'});}
function invoice(s,qty=1){const {order}=run(s,'sales','so.create',{customer:'Toko Demo Lebak',date:'2026-12-01',deliveryDate:'2026-12-01',letterhead:'A',paymentTerms:'Net 75',lines:[{sku:'OXF-BLK-XL',qty,unit:'pcs'}]});return run(s,'a2','invoice.issue',{id:order.id,date:'2026-12-01',priceLevel:'R',discountPercent:'0',authorized:true,final:true,customerApproved:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:qty,price:100000}]}).invoice;}
function bill(s){const po=run(s,'a1','po.create',{supplier:'Vendor Demo Sandang',warehouseId:'lebak',paymentTerms:'Net 30',discountPercent:'0',lines:[{sku:'OXF-BLK-XL',quantityPcs:1,price:100000}]});run(s,'a1','po.approve',{id:po.id});return run(s,'a2','bill.finalize',{id:po.id,responseDate:'2026-12-01',billReference:'B-'+po.id,ppnAmount:'0',authorized:true,final:true,lines:[{sku:'OXF-BLK-XL',quantityPcs:1,price:100000}]}).bill;}
test('standalone customer notes: price snapshot, approval, A VAT, FIFO carry-forward, settlement and balanced immutable journals',()=>{
 const s=fresh(),stock=s.balances.find(b=>b.sku==='OXF-BLK-XL').quantityPcs;
 const r=run(s,'a3','credit-note.request',req('customer','Toko Demo Lebak'));assert.equal(r.sourceId,null);assert.equal(s.creditNotes.length,0);assert.equal(s.balances[0].quantityPcs,stock);assert.equal(r.total,'250000');assert.equal(r.ppnAmount,'27500');
 const before=encode(s);assert.throws(()=>run(s,'a2','return.decide',{id:r.id,decision:'approve',physicalConfirmed:true,note:'No'}));assert.equal(encode(s),before);
 approve(s,r);const note=s.creditNotes[0];assert.equal(note.amount,'277500');assert.equal(s.balances[0].quantityPcs,stock+2);assert.equal(creditNoteBalance(s,'customer','Toko Demo Lebak'),277500n);
 const db=openDatabase(':memory:');try{syncLedger(db,s);const journal=db.prepare('SELECT body FROM journals WHERE source=?').get(note.id).body;
 const i=invoice(s);assert.equal(i.creditNoteApplied,'111000');assert.equal(documentBalance(s,'customer',i.id).remaining,0n);assert.equal(documentBalance(s,'customer',i.id).status,'LUNAS');assert.equal(creditNoteBalance(s,'customer','Toko Demo Lebak'),166500n);assert.equal(arAgingSummary(s,'2026-12-01').total,-166500n);
 const j=invoice(s,2);assert.equal(j.creditNoteApplied,'166500');assert.equal(documentBalance(s,'customer',j.id).remaining,55500n);assert.equal(creditNoteBalance(s,'customer','Toko Demo Lebak'),0n);assert.equal(s.creditApplications.length,2);assert.equal(arAgingSummary(s,'2026-12-01').total,55500n);assert.equal(financialReport(s,'2026-12-01','2026-12-01').difference,0n);syncLedger(db,s);assert.equal(db.prepare('SELECT body FROM journals WHERE source=?').get(note.id).body,journal);
 const prev=encode(s);assert.throws(()=>approve(s,r));assert.equal(encode(s),prev);assert.equal(projectState(s,actors.a2).creditNotes[0].remaining,'0');assert.equal(projectState(s,actors.sales).creditNotes,undefined);
 }finally{db.close();}
});
test('B customer notes exclude PPN; supplier notes use purchase price and manual PPN, decrease free stock and reduce future bills once',()=>{
 const s=fresh();const r=run(s,'a3','credit-note.request',req('customer','Toko Demo Lebak',{letterhead:'B',ppnAmount:'999999'}));assert.equal(r.ppnAmount,'0');approve(s,r);
 const before=s.balances[0].quantityPcs;run(s,'a1','credit-note.request',req('supplier','Vendor Demo Sandang'));const note=s.creditNotes.at(-1);assert.equal(note.total,'170000');assert.equal(note.ppnAmount,'17000');assert.equal(note.amount,'187000');assert.equal(s.balances[0].quantityPcs,before-2);
 assert.equal(apAgingSummary(s,'2026-12-01').total,-187000n);const b=bill(s);assert.equal(b.creditNoteApplied,'100000');assert.equal(documentBalance(s,'supplier',b.id).remaining,0n);assert.equal(creditNoteBalance(s,'supplier','Vendor Demo Sandang'),87000n);const b2=bill(s);assert.equal(b2.creditNoteApplied,'87000');assert.equal(documentBalance(s,'supplier',b2.id).remaining,13000n);assert.equal(apAgingSummary(s,'2026-12-01').total,13000n);assert.equal(financialReport(s,'2026-12-01','2026-12-01').difference,0n);
});
test('invalid party/role/quantity, supplier stock and unconfirmed returns reject atomically; old date does not consume later credit',()=>{
 const s=fresh();for(const [actor,input] of [['a2',req('customer','Toko Demo Lebak')],['a3',req('supplier','Vendor Demo Sandang')],['a3',req('customer','Missing')],['a1',req('supplier','Vendor Demo Sandang',{physicalConfirmed:false})],['a1',req('supplier','Vendor Demo Sandang',{lines:[{sku:'OXF-BLK-XL',quantityPcs:100000,selected:true}]})],['a3',req('customer','Toko Demo Lebak',{letterhead:''})]]){const before=encode(s);assert.throws(()=>run(s,actor,'credit-note.request',input));assert.equal(encode(s),before);}
 const r=run(s,'a3','credit-note.request',req('customer','Toko Demo Lebak',{date:'2026-12-02',letterhead:'B'}));approve(s,r);const i=invoice(s);assert.equal(i.creditNoteApplied,'0');assert.equal(s.creditApplications.length,0);assert.equal(arAgingSummary(s,'2026-12-01').total,111000n);
});

test('credit party isolation, approval price snapshot and rejected customer returns preserve stock',()=>{
 const s=fresh();const r=run(s,'a3','credit-note.request',req('customer','Toko Demo Kediri',{letterhead:'B'}));const price=r.lines[0].price;s.products.find(p=>p.sku==='OXF-BLK-XL').sellingPrice=999999;approve(s,r);assert.equal(s.creditNotes[0].lines[0].price,price);assert.equal(creditNoteBalance(s,'customer','Toko Demo Lebak'),0n);assert.equal(creditNoteBalance(s,'supplier','Toko Demo Kediri'),0n);assert.equal(customerDirectory(s,actors.sales).some(c=>c.name==='Toko Demo Kediri'),false);
 const pending=run(s,'a3','credit-note.request',req('customer','Toko Demo Lebak',{letterhead:'B'}));const balances=encode(s.balances),notes=s.creditNotes.length;run(s,'a1','return.decide',{id:pending.id,decision:'reject',note:'Tidak sesuai barang yang diterima'});assert.equal(encode(s.balances),balances);assert.equal(s.creditNotes.length,notes);
});

test('credit-note migration preserves historical documents and audits initialization only once',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bbi-credit-migration-')),file=join(dir,'test.sqlite');let db;
 try{db=openDatabase(file);const original=readState(db);delete original.state.creditNotes;delete original.state.creditApplications;db.prepare('UPDATE state SET body=? WHERE id=1').run(encode(original.state));db.prepare('DELETE FROM schema_migrations WHERE version=8').run();db.close();db=openDatabase(file);const migrated=readState(db);assert.deepEqual(migrated.state.creditNotes,[]);assert.deepEqual(migrated.state.creditApplications,[]);assert.deepEqual(migrated.state.invoices,original.state.invoices);assert.equal(migrated.revision,original.revision+1);verifyAudit(db);db.close();db=openDatabase(file);assert.equal(readState(db).revision,migrated.revision);assert.equal(db.prepare("SELECT count(*) n FROM audit WHERE action='migration.standalone-credit-notes'").get().n,1);verifyAudit(db);}finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});
