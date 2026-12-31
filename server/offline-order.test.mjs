import test from 'node:test';import assert from 'node:assert/strict';
import {offlineOrderPayload,processOfflineOrders} from './public/offline-order-model.js';
const context={owner:{id:'D',name:'Doni'},customers:[{name:'Doni Store',active:true}]};
const input={customer:'Doni Store',paymentTerms:'Net 45',deliveryDate:'2027-01-15',letterhead:'B',discountPercent:'5',lines:[{sku:'A',qty:2,unit:'lusin',price:1}],password:'no',price:1};
test('offline SO validation keeps own customer, terms, discount and quantities but no client price or credentials',()=>{
 const payload=offlineOrderPayload(context,input,[{sku:'A'}]);assert.equal(payload.paymentTerms,'Net 45');assert.deepEqual(payload.lines,[{sku:'A',qty:2,unit:'lusin'}]);assert(!JSON.stringify(payload).includes('price'));assert(!JSON.stringify(payload).includes('password'));
 for(const patch of [{customer:'Other Store'},{letterhead:''},{paymentTerms:'bad'},{deliveryDate:'2027-02-30'},{discountPercent:'101'}])assert.throws(()=>offlineOrderPayload(context,{...input,...patch},[{sku:'A'}]));
});
test('lost server response retries the same request and produces a single synchronized order',async()=>{
 const order={id:'LOCAL1',ownerId:'D',requestId:'offline-so-stable-request',payload:input,status:'pending'};const server=new Map();let lose=true,saved;
 const send=async item=>{if(!server.has(item.requestId))server.set(item.requestId,{orderId:'SO1'});if(lose){lose=false;throw TypeError('network lost after commit');}return server.get(item.requestId);};
 await assert.rejects(processOfflineOrders([order],{id:'D'},send,async row=>saved=row));assert.equal(saved,undefined);
 assert.equal(await processOfflineOrders([order],{id:'D'},send,async row=>saved=row),1);assert.equal(server.size,1);assert.equal(saved.status,'synced');assert.equal(saved.orderId,'SO1');assert.equal(await processOfflineOrders([saved],{id:'D'},send,async()=>{}),0);
});
test('sync skips other owners and preserves blocked or temporarily conflicting drafts',async()=>{
 const a={id:'A',ownerId:'D',status:'pending'},b={id:'B',ownerId:'L',status:'pending'};let calls=0,saved;
 await processOfflineOrders([a,b],{id:'D'},async()=>{calls++;throw Object.assign(Error('Customer no longer assigned'),{status:403});},async row=>saved=row);assert.equal(calls,1);assert.equal(saved.status,'blocked');assert.equal(saved.id,'A');
 await assert.rejects(processOfflineOrders([a],{id:'D'},async()=>{throw Object.assign(Error('revision conflict'),{status:409});},async()=>assert.fail('Must retain original pending record')));
});
