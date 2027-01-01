// Customer demand not fulfilled on the final invoice, valued at original SO prices.
// Kept separate from supplier shortages to avoid counting the same demand twice.
export function invoiceLossLines(order,invoice){
 return order.lines.flatMap(line=>{
  const invoicedPcs=invoice.lines.filter(i=>i.sku===line.sku).reduce((sum,i)=>sum+i.quantityPcs,0);
  const quantityPcs=Math.max(0,line.quantityPcs-invoicedPcs);if(!quantityPcs)return [];
  return [{sku:line.sku,name:line.name??'',size:line.size??'',color:line.color??'',orderedPcs:line.quantityPcs,invoicedPcs,quantityPcs,sellingPrice:String(line.price),potentialRevenue:(BigInt(quantityPcs)*BigInt(line.price)).toString()}];
 });
}
export function customerLossSalesReport(state,start,end){
 const records=state.invoices.filter(i=>i.date>=start&&i.date<=end).flatMap(invoice=>{
  const order=state.orders.find(o=>o.id===invoice.orderId);
  const lines=invoice.customerLossSales??(order?invoiceLossLines(order,invoice):[]);
  return lines.map(line=>({date:invoice.date,orderId:invoice.orderId,invoiceId:invoice.id,customer:invoice.customer,salesperson:order?.salesperson??'',...line}));
 });
 const groups=new Map();let quantityPcs=0n,potentialRevenue=0n;
 for(const r of records){quantityPcs+=BigInt(r.quantityPcs);potentialRevenue+=BigInt(r.potentialRevenue);const group=groups.get(r.sku)??{sku:r.sku,name:r.name,quantityPcs:0n,potentialRevenue:0n};group.quantityPcs+=BigInt(r.quantityPcs);group.potentialRevenue+=BigInt(r.potentialRevenue);groups.set(r.sku,group);}
 return {kind:'loss-sales',start,end,quantityPcs,potentialRevenue,groups:[...groups.values()].sort((a,b)=>a.potentialRevenue>b.potentialRevenue?-1:a.potentialRevenue<b.potentialRevenue?1:a.sku.localeCompare(b.sku)),records};
}
