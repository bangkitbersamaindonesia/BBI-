// Consolidate operational stock without rewriting posted documents or ledger entries.
export function consolidateLebak(state){
 const before=JSON.stringify({balances:state.balances,reservations:state.reservations,warehouses:state.warehouses,purchaseOrders:state.purchaseOrders,returns:state.returns});
 const balances=new Map(),transfers=[];
 for(const b of state.balances??[]){if(!Number.isSafeInteger(b.quantityPcs)||b.quantityPcs<0)throw Error('Qty stok tidak valid untuk penggabungan gudang.');const qty=(balances.get(b.sku)??0)+b.quantityPcs;if(!Number.isSafeInteger(qty))throw Error('Total stok melebihi batas aman.');balances.set(b.sku,qty);if(b.warehouseId!=='lebak'&&b.quantityPcs)transfers.push({...b});}
 state.balances=[...balances].map(([sku,quantityPcs])=>({sku,warehouseId:'lebak',quantityPcs}));
 const reservations=new Map();for(const r of state.reservations??[]){if(!Number.isSafeInteger(r.quantityPcs)||r.quantityPcs<0||!balances.has(r.sku))throw Error('Alokasi stok tidak valid untuk penggabungan gudang.');const key=JSON.stringify([r.orderId,r.sku]);const existing=reservations.get(key);if(existing){existing.quantityPcs+=r.quantityPcs;if(!Number.isSafeInteger(existing.quantityPcs))throw Error('Alokasi melebihi batas aman.');}else reservations.set(key,{...r,warehouseId:'lebak'});}state.reservations=[...reservations.values()];
 for(const sku of balances.keys()){const reserved=state.reservations.filter(r=>r.sku===sku).reduce((s,r)=>s+r.quantityPcs,0);if(reserved>balances.get(sku))throw Error('Alokasi stok melebihi persediaan saat penggabungan gudang.');}
 const at=new Date().toISOString();for(const po of state.purchaseOrders??[])if(po.status==='Draft'&&po.warehouseId!=='lebak'){po.warehouseId='lebak';(po.history??=[]).push({action:'Gudang tujuan draft dialihkan ke Gudang Lebak',at});}
 for(const r of state.returns??[])if(r.type==='supplier'&&r.status==='Menunggu Admin 1'&&r.warehouseId!=='lebak'){r.warehouseId='lebak';(r.history??=[]).push({action:'Gudang retur draft dialihkan ke Gudang Lebak',at});}
 if(Array.isArray(state.warehouses))state.warehouses=[{id:'lebak',name:'Gudang Lebak'}];
 const after=JSON.stringify({balances:state.balances,reservations:state.reservations,warehouses:state.warehouses,purchaseOrders:state.purchaseOrders,returns:state.returns});
 if(before===after)return false;
 for(const b of transfers)(state.movements??=[]).push({sourceId:'WAREHOUSE-LEBAK-CONSOLIDATION',kind:'warehouse_consolidation',sku:b.sku,warehouseId:b.warehouseId,quantityDelta:-b.quantityPcs,at},{sourceId:'WAREHOUSE-LEBAK-CONSOLIDATION',kind:'warehouse_consolidation',sku:b.sku,warehouseId:'lebak',quantityDelta:b.quantityPcs,at});
 return true;
}
