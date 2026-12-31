import {catalogueDraftLines} from './catalog-order.js';
export function offlineOrderPayload(context,input,products){
 const customer=context.customers.find(c=>c.name===input.customer&&c.active!==false);
 if(!customer)throw Error('Pilih customer milik sales ini.');
 if(!['Cash','Net 14','Net 30','Net 45','Net 60','Net 75'].includes(input.paymentTerms))throw Error('Pilih tempo pembayaran.');
 if(!['A','B'].includes(input.letterhead))throw Error('Pilih opsi invoice A atau B.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(input.deliveryDate??'')||!Number.isFinite(Date.parse(input.deliveryDate))||new Date(input.deliveryDate).toISOString().slice(0,10)!==input.deliveryDate)throw Error('Tanggal kebutuhan tidak valid.');
 const discount=String(input.discountPercent??'0');if(!/^\d{1,3}(?:\.\d{1,2})?$/.test(discount)||Number(discount)>100)throw Error('Diskon harus 0–100%, maksimal dua desimal.');
 const result={customer:customer.name,paymentTerms:input.paymentTerms,deliveryDate:input.deliveryDate,letterhead:input.letterhead,discountPercent:discount,lines:catalogueDraftLines(input.lines??[],products)};
 for(const key of ['address','expeditionAddress','expedition','notes','notes2']){result[key]=String(input[key]??'').trim();if(result[key].length>(['address','expeditionAddress'].includes(key)?1000:500))throw Error('Teks '+key+' terlalu panjang.');}
 return result;
}
export async function processOfflineOrders(orders,user,send,save){
 let sent=0;
 for(const order of orders){if(order.ownerId!==user.id||order.status!=='pending')continue;
  try{const response=await send(order);await save({...order,status:'synced',orderId:response.orderId??'',syncedAt:new Date().toISOString(),error:''});sent++;}
  catch(error){if([400,403,404,422].includes(error.status)){await save({...order,status:'blocked',error:error.message});continue;}throw error;}
 }
 return sent;
}
