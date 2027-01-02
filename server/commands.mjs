import {importSkuRows} from './sku-transfer.mjs';
import {appendCatalogueToSalesOrder} from './sales-order-append.mjs';
import {confirmShipping,shippingWorkspace} from './shipping-confirmations.mjs';
import {orderTracking} from './order-tracking.mjs';
import {payCommission} from './commission-payments.mjs';
import {requestCreditReturn,decideCreditReturn,creditApplied,creditNoteBalance,creditNoteRemaining} from '../src/credit-notes.js';
import {canChangeSalesOrder,submitSalesWorkflow,editSalesWorkflow,deleteSalesWorkflow,editPurchaseOrder,createStockPurchaseOrder} from '../src/workflow-model.js';
import {readyPurchaseOrder} from '../src/sales-model.js';
import {finalizeBillDraft} from '../src/bill-draft-model.js';
import {issueCustomerInvoice} from '../src/customer-invoice-model.js';
import {requestReturn,decideReturn} from '../src/returns-model.js';
import {documentBalance,recordPayment} from '../src/payments-model.js';
import {createCheck} from '../src/checks-model.js';
import {saveCustomer} from '../src/customer-center-model.js';
import {saveVendor} from '../src/vendor-center-model.js';
import {priceForLevel} from '../src/price-level.js';
import {validateSku,UNITS} from '../src/sku-model.js';
import {editProduct,deleteProduct} from '../src/product-management.js';
import {financialReport} from '../src/financial-reports-model.js';
import {purchaseOrderForPrint,purchaseOrderSaved} from './purchase-order-print.mjs';
import {failure} from './security.mjs';
import {payPpn,ppnPaymentPosition} from './ppn-payments.mjs';
import {assertCustomerCreditClear} from './customer-credit.mjs';
export const permissions={
 'customer.save':['sales','admin1','admin2','admin3','superadmin'],
 'product.import':['admin1','admin2','admin3','superadmin'],'product.edit':['admin1','admin2','admin3','superadmin'],
 'product.save':['admin1','admin2','admin3','superadmin'],'product.delete':['admin1','admin2','admin3','superadmin'],
 'vendor.save':['admin1','admin2','superadmin'],
 'so.append':['sales','superadmin'],'so.create':['sales','superadmin'],'so.edit':['sales','superadmin'],'so.delete':['sales','superadmin'],
 'po.create':['admin1','superadmin'],'po.edit':['admin1','superadmin'],'po.approve':['admin1','superadmin'],'po.print':['admin1','admin2','superadmin'],
 'bill.finalize':['admin2','superadmin'],'invoice.issue':['admin2','superadmin'],
 'credit-note.request':['admin1','admin3','superadmin'],'return.request':['admin1','admin3','superadmin'],'return.decide':['admin1','superadmin'],
 'shipping.confirm':['admin3','superadmin'],'commission.pay':['superadmin'],'ppn.pay':['admin2','superadmin'],'payment.record':['admin2','superadmin'],'check.create':['admin3','superadmin']
};
function permit(user,action){if(!permissions[action]?.includes(user.role))throw failure('Anda tidak memiliki akses untuk tindakan ini.',403);}
export function applyCommand(state,user,action,input,context={}){
 permit(user,action);if(!input||typeof input!=='object'||Array.isArray(input))throw failure('Isian tidak valid.');
 if(input.documentPhotos!==undefined||input.photos!==undefined)throw failure('Gunakan unggah foto privat.');
 const actor={...user,active:true};state.users=state.users.filter(u=>u.id!==actor.id).concat(actor);
 const ownDocument=(type,id)=>{if(user.role!=='sales')return;const doc=(type==='customer'?state.invoices:state.bills).find(d=>d.id===id);if(type!=='customer'||!state.orders.some(o=>o.id===doc?.orderId&&o.salesperson===user.name))throw failure('Dokumen bukan milik Sales ini.',403);};
 let result;
 switch(action){
 case 'customer.save': {
  if(user.role==='sales'&&input.originalName&&state.orders.some(o=>o.customer===input.originalName)&&input.active===false)throw failure('Customer dengan transaksi tidak dapat dinonaktifkan oleh Sales.');
  if(!state.users.some(u=>u.role==='sales'&&u.active&&u.name===(user.role==='sales'?user.name:input.salesperson)))throw failure('Pilih Sales aktif.');
  if(!['Cash','Net 14','Net 30','Net 45','Net 60','Net 75'].includes(input.terms))throw failure('Pilih term of payment yang valid.');
  const existing=state.customers.find(c=>c.name===input.originalName);
  if(existing&&existing.salesperson!==(user.role==='sales'?user.name:input.salesperson)&&state.orders.some(o=>o.customer===existing.name))throw failure('Customer dengan transaksi tidak dapat dipindahkan Sales tanpa proses serah terima.');
  result=saveCustomer(state,{...input,documentPhotos:undefined},input.originalName??null,actor);break;
 }
 case 'vendor.save':result=saveVendor(state,input,input.originalName??null);break;
 case 'product.save':{
  input={...input,sellingPrice:priceForLevel(Number(input.purchasePrice),'R')};
  if(input.originalSku){result=editProduct(state,input.originalSku,input,actor);break;}
  const {value,errors}=validateSku({...input,qty:'0',warehouseId:'lebak'},state.products);if(Object.keys(errors).length)throw failure(Object.values(errors)[0]);
  const {quantityPcs,warehouseId,...product}=value;product.createdAt=new Date().toISOString();state.products.push(product);result=product;break;
 }
 case 'product.edit':{
  const product=state.products.find(product=>product.sku===input.originalSku);if(!input.originalSku||!product)throw failure('Pilih SKU yang sudah ada.');
  result=editProduct(state,input.originalSku,{...input,sellingPrice:Number(input.purchasePrice)===product.purchasePrice?product.sellingPrice:priceForLevel(Number(input.purchasePrice),'R')},actor);
  break;
 }
 case 'product.import':result=importSkuRows(state,input,context.skuImport,user);break;
 case 'product.delete':deleteProduct(state,input.sku,actor);break;
 case 'so.create':case 'so.edit':{
  const customer=state.customers.find(c=>c.name===input.customer&&c.active!==false);if(!customer)throw failure('Pilih customer aktif.');
  const owner=user.role==='sales'?user.name:customer.salesperson;if(!owner||customer.salesperson!==owner)throw failure('Customer bukan milik Sales ini.',403);
  const data={...input,customerFromCenter:true,salesOwner:owner,salesperson:owner,pricePerUnit:true};
  // Sales prices come from the catalogue; SO terms and discount seed the Admin 2 invoice draft.
  data.lines=(input.lines??[]).map(l=>{const unit=l.unit??'pcs';if(!Object.hasOwn(UNITS,unit))throw failure('Satuan tidak valid.');const product=state.products.find(p=>p.sku===l.sku);return {...l,unit,price:product?String(BigInt(product.sellingPrice)*BigInt(UNITS[unit])):''};});
  if(action==='so.edit'&&!state.orders.some(o=>o.id===input.id&&o.salesperson===owner))throw failure('SO bukan milik Sales ini.',403);
  result=action==='so.create'?submitSalesWorkflow(state,data,'sales'):editSalesWorkflow(state,input.id,data,'sales');break;
 }
 case 'so.append':result=appendCatalogueToSalesOrder(state,input,user);break;
 case 'so.delete':deleteSalesWorkflow(state,input.id,'sales',user.role==='sales'?user.name:null);break;
 case 'po.create':case 'po.edit':{
  if(!state.vendors.some(v=>v.name===input.supplier&&v.active!==false))throw failure('Pilih vendor aktif.');
  result=action==='po.create'?createStockPurchaseOrder(state,input,'admin1'):editPurchaseOrder(state,input.id,input,'admin1');break;
 }
 case 'po.approve':{
  const po=state.purchaseOrders.find(p=>p.id===input.id);if(!purchaseOrderSaved(po))throw failure('Klik Simpan pada draft PO sebelum otorisasi.',409);if(!state.vendors.some(v=>v.name===po?.supplier&&v.active!==false)||!po?.paymentTerms||!po.lines.length)throw failure('Lengkapi vendor, barang dan term of payment sebelum otorisasi.');
  result=readyPurchaseOrder(state,input.id,'admin1');break;
 }
 case 'po.print':{
  const po=purchaseOrderForPrint(state,input.id,user);
  if(po.status==='Siap dikirim'){const at=new Date().toISOString();po.status='Printed';po.printedAt=at;po.printedBy=user.name;po.history.push({action:'Print / Simpan PDF PO diklik',at,by:user.name});}
  result=po;break;
 }
 case 'bill.finalize':result=finalizeBillDraft(state,input.id,input,'admin2');if(result.bill)result.bill.authorizedBy=user.name;result.response.authorizedBy=user.name;break;
 case 'invoice.issue':{
  const order=state.orders.find(o=>o.id===input.id);if(!order)throw failure('SO tidak ditemukan.');
  assertCustomerCreditClear(state,order.customer);
  if(!['R','P','HK'].includes(input.priceLevel))throw failure('Pilih price level R, P atau HK.');
  result=issueCustomerInvoice(state,input.id,input,'admin2');result.invoice.authorizedBy=user.name;result.invoice.issuedBy=user.name;break;
 }
 case 'credit-note.request':{
  if(input.type==='supplier'&&(input.physicalConfirmed!==true||input.approveNow!==true))throw failure('Konfirmasikan barang telah dikembalikan dan pengurangan tagihan disepakati supplier.');
  result=requestCreditReturn(state,input.type,input,user);
  if(input.type==='supplier')result=decideCreditReturn(state,result.id,{decision:'approve',physicalConfirmed:true,note:input.reason},user);
  break;
 }
 case 'return.request':{
  if(!['customer','supplier'].includes(input.type))throw failure('Jenis retur tidak valid.');
  const requiredRole=input.type==='customer'?'admin3':'admin1';if(user.role!=='superadmin'&&user.role!==requiredRole)throw failure(input.type==='supplier'?'Retur supplier hanya untuk Admin 1.':'Retur toko hanya untuk Admin 3.',403);
  if(input.type==='supplier'&&(input.approveNow!==true||input.physicalConfirmed!==true))throw failure('Konfirmasikan barang telah dikembalikan dan pengurangan bills disepakati supplier sebelum menyimpan retur.');
  const doc=(input.type==='customer'?state.invoices:state.bills).find(d=>d.id===input.id);if(!doc||doc[input.type==='customer'?'customer':'supplier']!==input.party)throw failure('Dokumen tidak sesuai toko / supplier yang dipilih.',409);
  if(!Array.isArray(input.lines)||!input.lines.length||input.lines.some(l=>l.selected!==true))throw failure('Centang SKU yang akan diretur sebelum mengisi qty.');
  result=requestReturn(state,input.type,input.id,{...input,requestedBy:user.name},requiredRole);
  if(input.type==='supplier'){result=decideReturn(state,result.id,{decision:'approve',physicalConfirmed:true,note:input.reason},'admin1');result.approvedBy=user.name;const credit=state.credits.find(c=>c.id===result.creditId);credit.approvedBy=user.name;}break;
 }
 case 'return.decide':result=state.returns.find(r=>r.id===input.id)?.creditNoteReturn?decideCreditReturn(state,input.id,input,user):decideReturn(state,input.id,input,'admin1');break;
 case 'payment.record':result=recordPayment(state,input.type,input.id,input,'admin2');break;
 case 'commission.pay':result=payCommission(state,input,user);break;
 case 'ppn.pay':result=payPpn(state,input,user);break;
 case 'shipping.confirm':result=confirmShipping(state,input,user);break;
 case 'check.create':result=createCheck(state,input,'admin3');break;
 default:throw failure('Tindakan tidak dikenal.',404);
 }
 validateState(state);
 return result;
}
export function validateState(state){
 const noteIds=new Set();for(const note of state.creditNotes??[]){if(noteIds.has(note.id)||creditNoteRemaining(state,note)<0n)throw failure('Saldo nota kredit negatif atau nomor duplikat.');noteIds.add(note.id);}
 const allocationIds=new Set();for(const allocation of state.creditApplications??[]){const note=(state.creditNotes??[]).find(n=>n.id===allocation.noteId),doc=(allocation.type==='customer'?state.invoices:state.bills).find(d=>d.id===allocation.documentId);if(allocationIds.has(allocation.id)||!note||!doc||note.type!==allocation.type||note.party!==doc[allocation.type==='customer'?'customer':'supplier']||note.date>doc.date||allocation.date!==doc.date||BigInt(allocation.amount)<=0n)throw failure('Alokasi nota kredit tidak valid.');allocationIds.add(allocation.id);}

 for(const b of state.balances){if(!Number.isSafeInteger(b.quantityPcs)||b.quantityPcs<0)throw failure('Stok tidak boleh negatif atau melebihi batas.');const reserved=state.reservations.filter(r=>r.sku===b.sku&&r.warehouseId===b.warehouseId).reduce((s,r)=>s+r.quantityPcs,0);if(reserved>b.quantityPcs)throw failure('Alokasi stok melebihi persediaan.');}
 const inspect=value=>{if(typeof value==='number'&&(!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER))throw failure('Angka transaksi melebihi batas aman.');if(value&&typeof value==='object')Object.values(value).forEach(inspect);};inspect(state);
 if(financialReport(state,'0001-01-01','9999-12-31').difference!==0n)throw failure('Transaksi ditolak karena neraca tidak seimbang.');
}
function invoiceSettlement(state,i){const b=documentBalance(state,'customer',i.id);const returnTotal=state.credits.filter(c=>c.type==='customer'&&c.sourceId===i.id).reduce((s,c)=>s+BigInt(c.total),0n);return {...i,creditNoteApplied:creditApplied(state,'customer',i.id).toString(),returnTotal:returnTotal.toString(),netTotal:(BigInt(i.total)-returnTotal).toString(),amountDueAfterReturns:b.due.toString(),remaining:b.remaining.toString(),status:b.status};}
function billSettlement(state,bill){const b=documentBalance(state,'supplier',bill.id);const returnTotal=state.credits.filter(c=>c.type==='supplier'&&c.sourceId===bill.id).reduce((s,c)=>s+BigInt(c.total),0n);return {...bill,creditNoteApplied:creditApplied(state,'supplier',bill.id).toString(),returnTotal:returnTotal.toString(),netTotal:(BigInt(bill.total)-returnTotal).toString(),amountDueAfterReturns:b.due.toString(),remaining:b.remaining.toString(),status:b.status};}
function safeInvoice(i){return {returnTotal:i.returnTotal,netTotal:i.netTotal,amountDueAfterReturns:i.amountDueAfterReturns,remaining:i.remaining,id:i.id,orderId:i.orderId,customer:i.customer,date:i.date,dueDate:i.dueDate,total:i.total,amountDue:i.amountDue,ppn:i.ppn,letterhead:i.letterhead,paymentAccountChoice:i.paymentAccountChoice,paymentBank:i.paymentBank,status:i.status,warehouseId:i.warehouseId,authorizedBy:i.authorizedBy,authorizedAt:i.authorizedAt,discountPercent:i.discountPercent,lines:i.lines.map(l=>({sku:l.sku,name:l.name,quantityPcs:l.quantityPcs,price:l.price,grossPrice:l.grossPrice,subtotal:l.subtotal}))};}
export function projectState(state,user){
 const result=structuredClone(state);result.orders=result.orders.map(o=>{const canChange=canChangeSalesOrder(state,o,'sales',user.role==='sales'?user.name:null);return {...o,canEditSo:canChange,canDeleteSo:canChange};});delete result.users;delete result.newArrivalSkus;result.creditNotes=(state.creditNotes??[]).map(n=>({...n,remaining:creditNoteRemaining(state,n).toString()}));result.creditNoteBalances={customers:state.customers.map(c=>({party:c.name,amount:creditNoteBalance(state,'customer',c.name).toString()})),suppliers:state.vendors.map(v=>({party:v.name,amount:creditNoteBalance(state,'supplier',v.name).toString()}))};result.invoices=state.invoices.map(i=>invoiceSettlement(state,i));result.bills=state.bills.map(b=>billSettlement(state,b));
 if(['admin2','superadmin'].includes(user.role))result.billDrafts=state.purchaseOrders.filter(po=>['Siap dikirim','Printed'].includes(po.status)&&po.authorizedBy&&!po.response).map(po=>({poId:po.id,orderId:po.orderId,supplier:po.supplier,taxOption:po.taxOption,discountPercent:po.discountPercent??'0',warehouseId:'lebak',lines:structuredClone(po.lines),status:'Draft · menunggu otorisasi Admin 2'}));
 if(['admin2','superadmin'].includes(user.role))result.ppnPosition=ppnPaymentPosition(state);
 if(['admin2','superadmin'].includes(user.role))result.invoiceDrafts=state.orders.filter(order=>!state.invoices.some(invoice=>invoice.orderId===order.id)).map(order=>({id:order.id,customer:order.customer,letterhead:order.letterhead??'B',discountPercent:order.discountPercent??'0',paymentTerms:order.paymentTerms}));
 delete result.deliveryConfirmations;
 if(['admin3','superadmin'].includes(user.role))result.shippingWorkspace=shippingWorkspace(state);
 if(user.role==='superadmin'){result.orderTracking=orderTracking(state,user);return result;}
 // Accounting chart is only sent as operational bank/expense selectors to admins.
 result.accounts=result.accounts.filter(a=>['cash_bank','expense'].includes(a.group)||a.id==='PPN-OUT');
 if(user.role==='sales'){
  const orders=result.orders.filter(o=>o.salesperson===user.name),orderIds=new Set(orders.map(o=>o.id));
  const invoices=result.invoices.filter(i=>orderIds.has(i.orderId)).map(safeInvoice),invoiceIds=new Set(invoices.map(i=>i.id));
  return {products:state.products.map(p=>({sku:p.sku,name:p.name,size:p.size,color:p.color,sellingPrice:p.sellingPrice,unit:p.unit,notes:p.notes})),
   orderTracking:orderTracking(state,user),customers:state.customers.filter(c=>c.salesperson===user.name).map(({documentPhotos,...c})=>c),orders,invoices,
   returns:state.returns.filter(r=>r.type==='customer'&&invoiceIds.has(r.sourceId)),payments:state.payments.filter(p=>p.type==='customer'&&invoiceIds.has(p.sourceId)).map(({accountId,...p})=>p),credits:state.credits.filter(c=>c.type==='customer'&&invoiceIds.has(c.sourceId)).map(({costReversal,lines,...c})=>c)};
 }
 if(user.role==='admin3')return {shippingWorkspace:result.shippingWorkspace,returns:state.returns.filter(r=>r.type==='customer'),products:state.products,customers:state.customers,creditNotes:result.creditNotes.filter(n=>n.type==='customer'),checks:state.checks,accounts:result.accounts,balances:state.balances};
 delete result.orders;
 if(user.role!=='admin2'){delete result.invoices;delete result.bills;}
 delete result.financialOpenings;delete result.costPools;
 return result;
}
