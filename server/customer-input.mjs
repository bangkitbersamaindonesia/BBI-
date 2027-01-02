import {saveCustomer} from '../src/customer-center-model.js';
import {failure} from './security.mjs';
export function saveCustomerInput(state,user,input){
 if(user.role==='sales'&&input.originalName&&state.orders.some(o=>o.customer===input.originalName)&&input.active===false)throw failure('Customer dengan transaksi tidak dapat dinonaktifkan oleh Sales.');
 if(!state.users.some(u=>u.role==='sales'&&u.active&&u.name===(user.role==='sales'?user.name:input.salesperson)))throw failure('Pilih Sales aktif.');
 if(!['Cash','Net 14','Net 30','Net 45','Net 60','Net 75'].includes(input.terms))throw failure('Pilih term of payment yang valid.');
 const existing=state.customers.find(c=>c.name===input.originalName);
 if(existing&&existing.salesperson!==(user.role==='sales'?user.name:input.salesperson)&&state.orders.some(o=>o.customer===existing.name))throw failure('Customer dengan transaksi tidak dapat dipindahkan Sales tanpa proses serah terima.');
 return saveCustomer(state,{...input,documentPhotos:undefined},input.originalName??null,{...user,active:true});
}
