import {priceForLevel} from './price-level.js';
// Pricing reference is separate from historical inventory costing and never rewrites the SKU master.
export function invoicePriceReference(store,orderId,sku,asOf='9999-12-31'){
 const product=store.products.find(p=>p.sku===sku);if(!product)throw Error('SKU tidak ditemukan.');
 const candidates=store.bills.filter(b=>b.date<=asOf&&b.lines.some(l=>l.sku===sku));
 const latest=rows=>rows.map((bill,index)=>({bill,index})).sort((a,b)=>b.bill.date.localeCompare(a.bill.date)||b.index-a.index)[0]?.bill;
 const bill=latest(candidates.filter(b=>b.orderId===orderId&&orderId!=null))??latest(candidates);
 const purchasePrice=bill?bill.lines.find(l=>l.sku===sku).price:product.purchasePrice;
 if(!Number.isSafeInteger(purchasePrice)||purchasePrice<0)throw Error('Harga beli acuan tidak valid.');
 return {purchasePrice,billId:bill?.id??null,source:bill?'Bills tersimpan':'Harga beli master',date:bill?.date??null};
}
export function invoicePriceQuote(store,orderId,sku,level='R',asOf='9999-12-31'){
 const reference=invoicePriceReference(store,orderId,sku,asOf);
 return {...reference,price:priceForLevel(reference.purchasePrice,level),priceLevel:level};
}
export function draftInvoicePricing(store,order,level='R',asOf='9999-12-31'){
 return {orderId:order.id,priceLevel:level,lines:order.lines.map(l=>({...l,...invoicePriceQuote(store,order.id,l.sku,level,asOf)}))};
}
