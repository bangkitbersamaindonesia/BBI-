import {failure} from './security.mjs';
import {catalogueDraftLines} from './public/catalog-order.js';
import {UNITS,toPcs} from '../src/sku-model.js';
import {canChangeSalesOrder,editSalesWorkflow} from '../src/workflow-model.js';
export function appendCatalogueToSalesOrder(state,input,user){
 if(!['sales','superadmin'].includes(user.role))throw failure('Hanya Sales dan Superadmin yang dapat menambahkan SKU ke SO.',403);
 const order=state.orders.find(o=>o.id===input.id);if(!order||user.role==='sales'&&order.salesperson!==user.name)throw failure('SO tidak ditemukan atau bukan milik Sales ini.',403);
 if(!canChangeSalesOrder(state,order,'sales',order.salesperson))throw failure('SO dikunci karena PO sudah diotorisasi Admin 1 atau telah diproses.',409);
 const customer=state.customers.find(c=>c.name===order.customer&&c.active!==false&&c.salesperson===order.salesperson);if(!customer)throw Error('Customer SO tidak aktif atau penanggung jawab Sales berubah.');
 const selected=catalogueDraftLines(input.lines??[],state.products),lines=order.lines.map(l=>({sku:l.sku,qty:l.qty??l.quantityPcs,unit:l.unit??'pcs',pricePcs:l.price,quantityPcs:l.quantityPcs}));
 for(const line of selected){const old=lines.find(l=>l.sku===line.sku),added=toPcs(line.qty,line.unit);
  if(old){const total=old.quantityPcs+added;if(!Number.isSafeInteger(total))throw Error('Jumlah SKU melebihi batas aman.');const factor=UNITS[old.unit];old.unit=total%factor===0?old.unit:'pcs';old.qty=String(total/UNITS[old.unit]);old.quantityPcs=total;}
  else lines.push({...line,pricePcs:state.products.find(p=>p.sku===line.sku).sellingPrice,quantityPcs:added});
 }
 const inputLines=lines.map(l=>{const price=BigInt(l.pricePcs)*BigInt(UNITS[l.unit]);if(price>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Harga per satuan melebihi batas aman.');return {sku:l.sku,qty:l.qty,unit:l.unit,price:price.toString()};});
 // Preserve existing order metadata and unit prices; only additions use the current catalogue price.
 const result=editSalesWorkflow(state,order.id,{...order,customerFromCenter:false,salesOwner:order.salesperson,pricePerUnit:true,lines:inputLines},'sales');
 result.order.history.push({action:'SKU ditambahkan dari SKU Center',lines:selected,at:new Date().toISOString()});return result;
}
