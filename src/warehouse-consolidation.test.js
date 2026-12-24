import test from 'node:test';
import assert from 'node:assert/strict';
import {consolidateLebak} from './warehouse-consolidation.js';
import {WAREHOUSES} from './sku-model.js';
test('single warehouse consolidation preserves stock, reservations, posted documents and ledger; rerun is inert',()=>{
 const state={balances:[{sku:'A',warehouseId:'lebak',quantityPcs:10},{sku:'A',warehouseId:'kediri',quantityPcs:4},{sku:'B',warehouseId:'besar',quantityPcs:6}],reservations:[{orderId:'SO1',sku:'A',warehouseId:'lebak',quantityPcs:5},{orderId:'SO1',sku:'A',warehouseId:'kediri',quantityPcs:3}],purchaseOrders:[{id:'DRAFT',status:'Draft',warehouseId:'besar'},{id:'POSTED',status:'Selesai',warehouseId:'kediri'}],invoices:[{id:'INV',warehouseId:'besar'}],financialEntries:[{amount:'1000'}],movements:[{id:'original'}]};
 const posted=structuredClone({po:state.purchaseOrders[1],invoices:state.invoices,ledger:state.financialEntries});
 assert.equal(consolidateLebak(state),true);assert.deepEqual(state.balances,[{sku:'A',warehouseId:'lebak',quantityPcs:14},{sku:'B',warehouseId:'lebak',quantityPcs:6}]);assert.equal(state.reservations.length,1);assert.equal(state.reservations[0].quantityPcs,8);assert.equal(state.purchaseOrders[0].warehouseId,'lebak');assert.deepEqual({po:state.purchaseOrders[1],invoices:state.invoices,ledger:state.financialEntries},posted);assert.deepEqual(state.movements[0],{id:'original'});assert.equal(state.movements.slice(1).reduce((s,m)=>s+m.quantityDelta,0),0);const after=JSON.stringify(state);assert.equal(consolidateLebak(state),false);assert.equal(JSON.stringify(state),after);assert.deepEqual(WAREHOUSES,[{id:'lebak',name:'Gudang Lebak'}]);
});
test('invalid or overreserved legacy inventory prevents migration',()=>{
 for(const state of [{balances:[{sku:'A',quantityPcs:-1}]},{balances:[{sku:'A',quantityPcs:1}],reservations:[{sku:'A',quantityPcs:2}]},{balances:[],reservations:[{sku:'A',quantityPcs:1}]}])assert.throws(()=>consolidateLebak(state));
});
