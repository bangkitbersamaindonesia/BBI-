import {validAgingDate} from '../src/ar-aging-model.js';
import {jakartaToday} from './ppn-payments.mjs';
export function shippingHiddenAfter(date){
 if(!validAgingDate(date))throw Error('Tanggal pengiriman tidak valid.');
 const day=new Date(date+'T00:00:00Z');day.setUTCDate(day.getUTCDate()+7);return day.toISOString().slice(0,10);
}
export function confirmShipping(state,input,user){
 if(!['admin3','superadmin'].includes(user.role))throw Error('Pengiriman hanya dapat dicatat Admin 3 dan Superadmin.');
 const order=state.orders.find(o=>o.id===input.orderId);if(!order)throw Error('Sales Order tidak ditemukan.');
 const invoice=state.invoices.find(i=>i.orderId===order.id&&i.authorizedAt&&i.warehouseId==='lebak');if(!invoice)throw Error('Invoice harus diotorisasi Admin 2 dan stok keluar Lebak sebelum pengiriman dicatat.');
 if((state.deliveryConfirmations??[]).some(d=>d.orderId===order.id))throw Error('Pengiriman SO sudah tercatat.');
 if(!validAgingDate(input.date)||input.date<invoice.date||input.date>jakartaToday())throw Error('Tanggal pengiriman harus valid, tidak sebelum invoice dan tidak melewati hari ini.');
 const expedition=String(input.expedition??'').trim(),trackingNumber=String(input.trackingNumber??'').trim();
 if(!expedition||expedition.length>120||!trackingNumber||trackingNumber.length>120)throw Error('Isi nama ekspedisi dan nomor resi (masing-masing maksimal 120 karakter).');
 const row={id:'DELIVERY-'+((state.deliveryConfirmations?.length??0)+1),orderId:order.id,invoiceId:invoice.id,date:input.date,expedition,trackingNumber,recordedBy:user.name,recordedById:user.id,at:new Date().toISOString()};
 (state.deliveryConfirmations??=[]).push(row);return row;
}
export function shippingWorkspace(state){
 return {ready:state.orders.flatMap(o=>{const invoice=state.invoices.find(i=>i.orderId===o.id&&i.authorizedAt&&i.warehouseId==='lebak');return invoice&&!(state.deliveryConfirmations??[]).some(d=>d.orderId===o.id)?[{orderId:o.id,customer:o.customer,salesperson:o.salesperson,invoiceId:invoice.id,invoiceDate:invoice.date}]:[];}),history:(state.deliveryConfirmations??[]).map(d=>({id:d.id,orderId:d.orderId,invoiceId:d.invoiceId,customer:state.orders.find(o=>o.id===d.orderId)?.customer??'',date:d.date,expedition:d.expedition,trackingNumber:d.trackingNumber,recordedBy:d.recordedBy,at:d.at}))};
}
