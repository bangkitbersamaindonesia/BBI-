import ExcelJS from 'exceljs';
import {createHash} from 'node:crypto';
import {readSkuFile,SKU_ROW_LIMIT} from './sku-transfer.mjs';
import {customerKey} from '../src/customer-center-model.js';
import {saveCustomerInput} from './customer-input.mjs';
import {failure} from './security.mjs';
export const CUSTOMER_FIELDS=['name','salesperson','terms','contact','mobile','billingAddress','shippingAddress','expeditionAddress','geography','notes','active'];
const columns=['nama_customer','sales','term_of_payment','nama_kontak','telepon','alamat_tagihan','alamat_kirim','alamat_ekspedisi','geografi','catatan','aktif'];
const aliases=Object.fromEntries([...columns.map((c,i)=>[c,CUSTOMER_FIELDS[i]]),...CUSTOMER_FIELDS.map(c=>[c.toLowerCase(),c]),['nama_toko','name'],['nama_toko_customer','name'],['nama','name'],['term','terms'],['keterangan','notes']]);
const roles=['superadmin'];
const permit=user=>{if(!roles.includes(user.role))throw failure('Akses customer tidak diizinkan.',403);};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const values=c=>CUSTOMER_FIELDS.map(k=>k==='active'?c.active!==false:c[k]??'');
export function planCustomerImport(state,rows,user){
 permit(user);if(rows.length<2||rows.length>SKU_ROW_LIMIT+1)throw Error('Isi header dan 1–5000 customer.');
 const headers=rows[0].map(c=>aliases[String(c).trim().toLowerCase().replace(/[\s/]+/g,'_')]);if(headers.some(h=>!h)||!headers.includes('name')||new Set(headers).size!==headers.length)throw Error('Header tidak valid. Gunakan template Customer.');
 const copy=structuredClone(state);copy.users=(copy.users??[]).filter(u=>u.id!==user.id).concat({...user,active:true});const seen=new Set(),results=[],errors=[];
 for(let i=1;i<rows.length;i++){let name='';try{
  const raw=rows[i];if(raw.length>headers.length&&raw.slice(headers.length).some(v=>String(v).trim()))throw Error('Jumlah kolom melebihi header.');const record=Object.fromEntries(headers.map((h,j)=>[h,String(raw[j]??'').trim()]));
  if(Object.values(record).some(v=>/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(v)))throw Error('Karakter kontrol tidak didukung.');name=record.name;const key=customerKey(name);if(seen.has(key))throw Error('Nama customer duplikat dalam file.');seen.add(key);
  const existing=copy.customers.find(c=>customerKey(c.name)===key);if(user.role==='sales'&&((existing&&existing.salesperson!==user.name)||(record.salesperson&&record.salesperson!==user.name)))throw failure('Customer tidak dapat diakses oleh Sales ini.',403);
  const input={...existing,...record,name:existing?.name??name,originalName:existing?.name};if(user.role==='sales')input.salesperson=user.name;
  if(Object.hasOwn(record,'active')){if(!['true','false','1','0','aktif','nonaktif'].includes(record.active.toLowerCase()))throw Error('Aktif harus true/false atau aktif/nonaktif.');input.active=['true','1','aktif'].includes(record.active.toLowerCase());}
  const before=existing?values(existing):null,customer=saveCustomerInput(copy,user,input),action=!existing?'create':JSON.stringify(before)===JSON.stringify(values(customer))?'unchanged':'update';if(action==='unchanged')copy.customers[copy.customers.findIndex(c=>customerKey(c.name)===key)]=existing;results.push({row:i+1,action,customer:Object.fromEntries(CUSTOMER_FIELDS.map((k,j)=>[k,values(customer)[j]]))});
 }catch(error){errors.push({row:i+1,name,message:error.message});}}
 const summary={created:results.filter(r=>r.action==='create').length,updated:results.filter(r=>r.action==='update').length,unchanged:results.filter(r=>r.action==='unchanged').length};return {rows:results,errors,summary,previewHash:digest(results),customers:copy.customers};
}
export async function previewCustomerImport(state,input,user){permit(user);const file=await readSkuFile(input);return {...planCustomerImport(state,file.rows,user),sheet:file.sheet};}
export function importCustomerRows(state,input,file,user){if(!file?.rows)throw Error('Buka pratinjau customer sebelum import.');const plan=planCustomerImport(state,file.rows,user);if(plan.errors.length)throw Error('Perbaiki semua kesalahan sebelum import.');if(plan.previewHash!==input.previewHash)throw failure('Pratinjau berubah. Buka ulang pratinjau.',409);state.customers=plan.customers;return plan.summary;}
export async function exportCustomerFile(state,user,format,template=false){permit(user);if(!['csv','xlsx'].includes(format))throw Error('Pilih CSV atau Excel .xlsx.');const customers=template?[]:state.customers.filter(c=>user.role!=='sales'||c.salesperson===user.name),rows=[columns,...customers.map(values)];
 if(format==='csv'){const cell=value=>{let s=String(value??'');if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return /[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;};return {bytes:Buffer.from('\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n'),type:'text/csv; charset=utf-8'};}
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('Customer');for(const row of rows)sheet.addRow(row);sheet.getRow(1).font={bold:true};sheet.views=[{state:'frozen',ySplit:1}];sheet.columns=columns.map(()=>({width:25}));return {bytes:Buffer.from(await book.xlsx.writeBuffer()),type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
}
