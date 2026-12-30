import test from 'node:test';import assert from 'node:assert/strict';
import {salesOfflineCatalog} from './catalog.mjs';
test('offline catalogue exports only public sales data and product photo references, excluding credentials and transactions',()=>{
 const state={products:[{sku:'A',name:'Kaos',size:'M',color:'Blue',sellingPrice:1000,purchasePrice:700,unit:'pcs',createdAt:'2026-12-01T00:00:00Z'}],customers:[{name:'Private'}],bills:[{total:100}],users:[{password:'secret'}]};
 const attachments=[{id:'P1',owner_type:'product',owner_id:'A',slot:'1'},{id:'KTP',owner_type:'customer',owner_id:'Private',slot:'ktp'}];
 const result=salesOfflineCatalog(state,{id:'D',name:'Doni',role:'sales',password:'secret'},attachments,new Date('2026-12-20T00:00:00Z'));
 assert.deepEqual(result.owner,{id:'D',name:'Doni'});assert.deepEqual(result.products[0].photos,[{id:'P1',slot:'1'}]);assert.equal('newArrivalSkus' in result,false);
 for(const text of ['purchasePrice','customers','bills','password','secret','KTP'])assert(!JSON.stringify(result).includes(text));
 assert.throws(()=>salesOfflineCatalog(state,{id:'A',role:'admin2'},attachments));
});
