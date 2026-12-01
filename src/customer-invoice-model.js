import {paymentDueDate} from './payment-due-date.js';
import {invoicePriceQuote} from './invoice-pricing.js';
import { dispatchCustomerOrder } from './fulfillment-model.js';
import { previewInvoiceAmounts } from './invoice-preview-model.js';
export function issueCustomerInvoice(store,orderId,input,role){
 if(role!=='admin2')throw Error('Hanya Admin 2 yang dapat menerbitkan invoice customer.');
 if(input.authorized!==true)throw Error('Admin 2 wajib mengotorisasi invoice sebelum disimpan.');
 if(!input.lines?.length)throw Error('Invoice harus memiliki minimal satu SKU.');
 const copy=structuredClone(store);const order=copy.orders.find(o=>o.id===orderId);if(!order)throw Error('SO tidak ditemukan.');
 const letterhead = order.letterhead ?? 'B';
 if (!['A','B'].includes(letterhead)) throw Error('Opsi invoice Sales Order tidak valid.');
 const seen=new Set();const grossLines=input.lines.map(raw=>{const p=copy.products.find(p=>p.sku===raw.sku);if(!p||seen.has(raw.sku))throw Error('Pilih SKU valid tanpa duplikat.');seen.add(raw.sku);const qty=String(raw.quantityPcs);const price=String(raw.price!==undefined?raw.price:invoicePriceQuote(copy,orderId,p.sku,input.priceLevel??'R',input.date).price);if(!/^\d+$/.test(qty)||!Number.isSafeInteger(Number(qty))||Number(qty)<=0||!/^\d+$/.test(price)||!Number.isSafeInteger(Number(price)))throw Error('Qty harus pcs bulat positif dan harga rupiah bulat tidak negatif.');return {sku:p.sku,price:Number(price),quantityPcs:Number(qty)};});
 const calculated=previewInvoiceAmounts({lines:grossLines},[],input.discountPercent||'0');
 const sourceLines=structuredClone(order.lines);
 const lines=order.lines.map(sale=>{const chosen=calculated.lines.find(l=>l.sku===sale.sku);if(chosen){sale.price=Number(chosen.discountedPrice);sale.subtotal=sale.quantityPcs*sale.price;}return {sku:sale.sku,originalPcs:chosen?.quantityPcs??0,substitutePcs:0,reason:chosen?.quantityPcs===sale.quantityPcs?'':'Disesuaikan Admin 2 pada draft invoice'};});
 const additionalLines=calculated.lines.filter(l=>!order.lines.some(s=>s.sku===l.sku)).map(l=>({sku:l.sku,quantityPcs:l.quantityPcs,price:Number(l.discountedPrice)}));
 const result=dispatchCustomerOrder(copy,orderId,{warehouseId:'lebak',allowInvoiceEdits:true,date:input.date,final:input.final===true,customerApproved:input.customerApproved===true,lines,additionalLines},'admin1');
 if(!result.invoice)throw Error('Tidak ada barang untuk invoice.');
 order.lines=sourceLines;
 const invoice=result.invoice;
 const customer=copy.customers?.find(c=>c.name===order.customer);
 const dueDate=paymentDueDate(invoice.date,customer?.terms);
 if(dueDate)invoice.dueDate=dueDate;
 invoice.lines=invoice.lines.map(l=>({...l,grossPrice:grossLines.find(g=>g.sku===l.sku).price,...(input.priceLevel!==undefined?{pricingReference:invoicePriceQuote(copy,orderId,l.sku,input.priceLevel,input.date),priceOverridden:grossLines.find(g=>g.sku===l.sku).price!==invoicePriceQuote(copy,orderId,l.sku,input.priceLevel,input.date).price}:{})}));
 if(input.priceLevel!==undefined)invoice.priceLevel=input.priceLevel;
 invoice.warehouseId='lebak';invoice.authorizedBy='Admin 2';invoice.authorizedAt=new Date().toISOString();
 invoice.discountPercent=calculated.percent;invoice.letterhead=letterhead;invoice.issuedBy='Admin 2';invoice.status='BELUM LUNAS';invoice.dpp=letterhead==='A'?Number(calculated.dpp):0;invoice.ppn=letterhead==='A'?Number(calculated.ppn):0;const payable=calculated.total+BigInt(invoice.ppn);if(payable>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Jumlah invoice melebihi batas aman.');invoice.amountDue=Number(payable);
 order.history.push({action:`Invoice diotorisasi dan disimpan Admin 2; stok dikurangi dari Gudang Lebak, opsi ${letterhead}, diskon ${calculated.percent}%`,at:new Date().toISOString()});Object.assign(store,copy);return result;
}
