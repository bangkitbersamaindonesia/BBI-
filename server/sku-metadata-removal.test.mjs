import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase,readState,initialState,encode,verifyAudit} from './database.mjs';
import {readSkuFile,planSkuImport,exportSkuFile} from './sku-transfer.mjs';
const removed=['salesTaxCode','accumulatedDepreciation','taxAgency'];
test('removed SKU fields are absent from new 16-column CSV import and admin export; old QuickBooks values are discarded',async()=>{
 const headers=['','Active Status','Type','Item','Description','Account','COGS Account','Asset Account','Purchase Description','Quantity On Hand','U/M','Cost','Preferred Vendor','Price','Reorder Pt (Min)','MPN'];
 const row=['','Active','Inventory Part','BHC-123dobel','Produk','Sales:misc','COGS:misc','Inventory Asset:Misc','Beli','0','each (ea)','42000.00','Vendor','60000.00','1','MPN'];
 const input={fileName:'sku.csv',legacyPriceBasis:'per-unit',base64:Buffer.from([headers,row].map(r=>r.join(',')).join('\n')).toString('base64')};
 const state=initialState(true),user={id:'A',role:'admin1'},file=await readSkuFile(input),plan=planSkuImport(state,file.rows,user);
 assert.deepEqual(plan.errors,[]);assert.equal(plan.rows[0].product.purchasePrice,42000);for(const field of removed)assert(!Object.hasOwn(plan.rows[0].product,field));
 Object.assign(state.products[0],{salesTaxCode:'Tax',accumulatedDepreciation:'100',taxAgency:'Agency'});
 const exported=await exportSkuFile(state,user,'csv');const text=exported.bytes.toString();for(const field of removed)assert(!text.includes(field));
});
test('SKU field removal migration is audited, preserves other state and runs only once',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bbi-sku-fields-')),path=join(dir,'test.sqlite');let db;
 try{
 db=openDatabase(path);const state=initialState(true);Object.assign(state.products[0],{salesTaxCode:'Tax',accumulatedDepreciation:'100',taxAgency:'Agency'});
 db.prepare('UPDATE state SET body=? WHERE id=1').run(encode(state));db.prepare('DELETE FROM schema_migrations WHERE version=10').run();const revision=readState(db).revision;db.close();
 db=openDatabase(path);const after=readState(db);for(const product of state.products)for(const field of removed)delete product[field];assert.deepEqual(after.state,state);assert.equal(after.revision,revision+1);verifyAudit(db);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit WHERE action='migration.remove-sku-tax-metadata'").get().n,1);db.close();db=openDatabase(path);assert.equal(readState(db).revision,after.revision);verifyAudit(db);
 }finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});
