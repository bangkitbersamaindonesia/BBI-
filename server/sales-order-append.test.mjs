import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,encode} from './database.mjs';
import {applyCommand} from './commands.mjs';
import {appendCatalogueToSalesOrder} from './sales-order-append.mjs';
const user={id:'D',name:'Doni',role:'sales',active:true};
function fixture(){const state=initialState(true);state.users=[user];const result=applyCommand(state,user,'so.create',{customer:'Toko Demo Lebak',letterhead:'A',paymentTerms:'Net 45',discountPercent:'7',deliveryDate:'2027-01-15',notes:'Tetap',notes2:'Catatan 2',expedition:'Ekspedisi awal',lines:[{sku:'OXF-BLK-XL',qty:1,unit:'lusin'},{sku:'BLS-CRM-M',qty:3,unit:'pcs'}]});return {state,order:result.order};}
test('append merges mixed pack units without duplicate SKU and preserves metadata and existing prices',()=>{
 const {state,order}=fixture(),before=structuredClone(order),oxford=order.lines[0].price;state.products.find(p=>p.sku==='OXF-BLK-XL').sellingPrice=999999;state.products.find(p=>p.sku==='TSH-WHT-M').sellingPrice=100000;
 const result=appendCatalogueToSalesOrder(state,{id:order.id,customer:'Forged',discountPercent:'99',lines:[{sku:'OXF-BLK-XL',qty:2,unit:'kodi',price:1},{sku:'TSH-WHT-M',qty:2,unit:'lusin',price:1}]},user);
 assert.equal(result.order.lines.length,3);const ox=result.order.lines.find(l=>l.sku==='OXF-BLK-XL'),tee=result.order.lines.find(l=>l.sku==='TSH-WHT-M');assert.equal(ox.quantityPcs,52);assert.equal(ox.unit,'pcs');assert.equal(ox.price,oxford);assert.equal(tee.quantityPcs,24);assert.equal(tee.unit,'lusin');assert.equal(tee.price,100000);
 for(const field of ['id','date','customer','salesperson','paymentTerms','discountPercent','letterhead','notes','notes2','expedition','address','expeditionAddress'])assert.deepEqual(result.order[field],before[field]);assert.deepEqual(result.order.lines.find(l=>l.sku==='BLS-CRM-M'),before.lines.find(l=>l.sku==='BLS-CRM-M'));
});
test('invalid selections, ownership and authorization cannot mutate SO, PO or reservations',()=>{
 for(const lines of [[],[{sku:'MISSING',qty:1,unit:'pcs'}],[{sku:'OXF-BLK-XL',qty:0,unit:'pcs'}],[{sku:'OXF-BLK-XL',qty:Number.MAX_SAFE_INTEGER,unit:'gros'}]]){const {state,order}=fixture(),before=encode(state);assert.throws(()=>appendCatalogueToSalesOrder(state,{id:order.id,lines},user));assert.equal(encode(state),before);}
 const {state,order}=fixture(),input={id:order.id,lines:[{sku:'OXF-BLK-XL',qty:1,unit:'pcs'}]},before=encode(state);assert.throws(()=>appendCatalogueToSalesOrder(state,input,{...user,name:'Lutfi'}));assert.equal(encode(state),before);state.purchaseOrders.push({id:'POLOCK',orderId:order.id,status:'Siap dikirim',authorizedBy:'Admin 1'});const locked=encode(state);assert.throws(()=>appendCatalogueToSalesOrder(state,input,user));assert.equal(encode(state),locked);
});
