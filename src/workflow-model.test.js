import test from 'node:test';
import assert from 'node:assert/strict';
import { demoStore } from './demo-store.js';
import { submitSalesWorkflow,editPurchaseOrder,purchaseOrderText } from './workflow-model.js';
import { readyPurchaseOrder } from './sales-model.js';
import { recordSupplierResponse } from './supplier-model.js';
import { receiveSupplierGoods,dispatchCustomerOrder } from './fulfillment-model.js';
const input=(qty=150)=>({customer:'Toko Uji',salesperson:'Sales',address:'Kediri',deliveryDate:'2026-11-02',lines:[{sku:'OXF-BLK-XL',qty:String(qty),unit:'pcs',price:'125000'}]});
const fresh=()=>structuredClone(demoStore);
test('SO submission atomically allocates Gudang Lebak and creates shortage draft; stocked order skips PO',()=>{const s=fresh();const {order,po}=submitSalesWorkflow(s,input(),'sales');assert.equal(po.lines[0].quantityPcs,6);assert.equal(s.reservations.reduce((a,r)=>a+r.quantityPcs,0),144);assert.equal(s.balances[0].quantityPcs,144);assert.equal(order.customer,'Toko Uji');const t=fresh();assert.equal(submitSalesWorkflow(t,input(10),'sales').po,null);const before=structuredClone(t);assert.throws(()=>submitSalesWorkflow(t,input(),'admin1'));assert.deepEqual(t,before);});
test('Admin 1 edits draft SKU list and supplier before authorization; printing is blocked until authorized',()=>{const s=fresh();const {po}=submitSalesWorkflow(s,input(),'sales');assert.throws(()=>purchaseOrderText(po));assert.throws(()=>readyPurchaseOrder(s,po.id,'admin1'));const edit={supplier:'Supplier Uji',warehouseId:'lebak',lines:[{sku:'TSH-WHT-M',quantityPcs:'10',price:'35000'}]};assert.throws(()=>editPurchaseOrder(s,po.id,edit,'sales'));editPurchaseOrder(s,po.id,edit,'admin1');assert.equal(po.lines.length,1);assert.equal(po.lines[0].sku,'TSH-WHT-M');readyPurchaseOrder(s,po.id,'admin1');assert.match(purchaseOrderText(po),/Supplier Uji/);assert.throws(()=>editPurchaseOrder(s,po.id,edit,'admin1'));});
test('bill shortage is loss only for customer demand; extra PO SKU receipt adds free stock and no fake loss',()=>{const s=fresh();const {po}=submitSalesWorkflow(s,input(),'sales');editPurchaseOrder(s,po.id,{supplier:'Vendor',warehouseId:'lebak',lines:[{sku:'OXF-BLK-XL',quantityPcs:6,price:85000},{sku:'TSH-WHT-M',quantityPcs:10,price:35000}]},'admin1');readyPurchaseOrder(s,po.id,'admin1');const result=recordSupplierResponse(s,po.id,{final:true,responseDate:'2026-11-02',billReference:'B1',lines:[{sku:'OXF-BLK-XL',fulfilledPcs:4,price:85000,reason:'Tidak tersedia'},{sku:'TSH-WHT-M',fulfilledPcs:3,price:35000,reason:'Tidak tersedia'}]},'admin1');assert.equal(result.losses.length,1);assert.equal(result.losses[0].quantityPcs,2);assert.equal(s.balances.find(b=>b.sku==='OXF-BLK-XL'&&b.warehouseId==='lebak').quantityPcs,144);receiveSupplierGoods(s,po.id,'admin1');assert.equal(s.balances.find(b=>b.sku==='TSH-WHT-M'&&b.warehouseId==='lebak').quantityPcs,203);assert.equal(s.reservations.some(r=>r.sku==='TSH-WHT-M'),false);assert.throws(()=>receiveSupplierGoods(s,po.id,'admin1'));const before=structuredClone(s);assert.throws(()=>dispatchCustomerOrder(s,s.orders[0].id,{date:'2026-11-02',final:true,customerApproved:false,lines:[{sku:'OXF-BLK-XL',originalPcs:148,substitutePcs:0,reason:'Tidak tersedia'}],additionalLines:[{sku:'TSH-WHT-M',quantityPcs:2,price:59000}]},'admin1'));assert.deepEqual(s,before);const {invoice}=dispatchCustomerOrder(s,s.orders[0].id,{date:'2026-11-02',final:true,customerApproved:true,lines:[{sku:'OXF-BLK-XL',originalPcs:148,substitutePcs:0,reason:'Tidak tersedia'}],additionalLines:[{sku:'TSH-WHT-M',quantityPcs:2,price:59000}]},'admin1');assert.equal(invoice.lines.length,2);assert.equal(invoice.total,148*125000+2*59000);assert.equal(s.balances.filter(b=>b.sku==='OXF-BLK-XL').reduce((a,b)=>a+b.quantityPcs,0),0);assert.equal(s.balances.filter(b=>b.sku==='TSH-WHT-M').reduce((a,b)=>a+b.quantityPcs,0),201);});
test('omitted invoice SKU stays in warehouse and records loss without a zero-value invoice',()=>{const s=fresh();const {order}=submitSalesWorkflow(s,input(10),'sales');const r=dispatchCustomerOrder(s,order.id,{date:'2026-11-02',final:true,lines:[{sku:'OXF-BLK-XL',originalPcs:0,substitutePcs:0,reason:'Admin 1 hapus SKU'}]},'admin1');assert.equal(r.invoice,null);assert.equal(s.balances[0].quantityPcs,144);assert.equal(s.lossSales[0].quantityPcs,10);assert.equal(s.reservations.length,0);});
test('PO discount and payment terms persist without repeated discounting and flow to downloaded PO',()=>{const s=fresh();const {po}=submitSalesWorkflow(s,input(),'sales');const values={supplier:'Vendor',warehouseId:'lebak',discountPercent:'10',paymentTerms:'30 hari setelah bills',lines:[{sku:'OXF-BLK-XL',quantityPcs:6,price:85000}]};editPurchaseOrder(s,po.id,values,'admin1');assert.equal(po.lines[0].price,76500);assert.equal(po.total,459000);assert.equal(po.lines[0].grossPrice,85000);editPurchaseOrder(s,po.id,values,'admin1');assert.equal(po.total,459000);const before=structuredClone(s);assert.throws(()=>editPurchaseOrder(s,po.id,{...values,discountPercent:'101'},'admin1'));assert.deepEqual(s,before);readyPurchaseOrder(s,po.id,'admin1');assert.match(purchaseOrderText(po),/Diskon: 10%/);assert.match(purchaseOrderText(po),/30 hari setelah bills/);});

test('SO edits recalculate shortages atomically, and deletion releases stock without reusing numbers', async()=>{
 const {editSalesWorkflow,deleteSalesWorkflow}=await import('./workflow-model.js');
 const s=fresh();
 const {order,po}=submitSalesWorkflow(s,input(),'sales');
 const before=structuredClone(s);
 assert.throws(()=>editSalesWorkflow(s,order.id,{...input(),lines:[]},'sales'));
 assert.deepEqual(s,before);
 const edited=editSalesWorkflow(s,order.id,input(10),'sales');
 assert.equal(edited.order.id,order.id);
 assert.equal(edited.order.date,order.date);
 assert.equal(edited.po,null);
 assert.equal(s.reservations.reduce((qty,r)=>qty+r.quantityPcs,0),10);
 assert.equal(s.purchaseOrders.length,0);
 deleteSalesWorkflow(s,order.id,'sales');
 assert.equal(s.orders.length,0);
 assert.equal(s.reservations.length,0);
 const next=submitSalesWorkflow(s,input(),'sales');
 assert.notEqual(next.order.id,order.id);
 assert.notEqual(next.po.id,po.id);
 editPurchaseOrder(s,next.po.id,{supplier:'Vendor',warehouseId:'lebak',lines:next.po.lines},'admin1');
 readyPurchaseOrder(s,next.po.id,'admin1');
 assert.throws(()=>deleteSalesWorkflow(s,next.order.id,'sales'));
 assert.throws(()=>editSalesWorkflow(s,next.order.id,input(10),'sales'));
});

test('sales may edit/delete even corrected saved draft PO until Admin 1 authorizes it',async()=>{
 const {canChangeSalesOrder,editSalesWorkflow,deleteSalesWorkflow}=await import('./workflow-model.js');
 const s=fresh(),created=submitSalesWorkflow(s,input(),'sales'),originalPoId=created.po.id;
 editPurchaseOrder(s,originalPoId,{supplier:'Vendor',warehouseId:'lebak',lines:created.po.lines},'admin1');assert(created.po.savedAt);assert.equal(canChangeSalesOrder(s,created.order,'sales'),true);
 const edited=editSalesWorkflow(s,created.order.id,input(160),'sales');assert.notEqual(edited.po.id,originalPoId);assert(s.deletedPurchaseOrderIds.includes(originalPoId));assert.equal(edited.order.id,created.order.id);assert.equal(edited.po.status,'Draft');
 const disposable=structuredClone(s);deleteSalesWorkflow(disposable,edited.order.id,'sales');assert.equal(disposable.orders.length,0);assert.equal(disposable.reservations.length,0);
 editPurchaseOrder(s,edited.po.id,{supplier:'Vendor',warehouseId:'lebak',lines:edited.po.lines},'admin1');readyPurchaseOrder(s,edited.po.id,'admin1');assert.equal(canChangeSalesOrder(s,edited.order,'sales'),false);const before=structuredClone(s);assert.throws(()=>editSalesWorkflow(s,edited.order.id,input(10),'sales'));assert.throws(()=>deleteSalesWorkflow(s,edited.order.id,'sales'));assert.deepEqual(s,before);
});
