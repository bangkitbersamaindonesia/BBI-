import {failure} from './security.mjs';
import {returnablePcs} from '../src/returns-model.js';
export function returnWorkspace(state,user,query){
 if(!['admin3','admin1','superadmin'].includes(user.role))throw failure('Form retur toko untuk Admin 3; retur supplier untuk Admin 1.',403);
 const type=query.get('type');if(!['customer','supplier'].includes(type))throw failure('Pilih Retur Toko atau Retur Supplier.');
 if(type==='supplier'&&!['admin1','superadmin'].includes(user.role))throw failure('Retur supplier hanya dapat diakses Admin 1.',403);
 const partyField=type==='customer'?'customer':'supplier',docs=type==='customer'?state.invoices:state.bills;
 const mode=query.get('mode')??'parties';
 if(mode==='parties')return {names:[...new Set(docs.map(d=>d[partyField]))].sort((a,b)=>a.localeCompare(b,'id'))};
 const party=query.get('party');if(!party)throw failure('Pilih nama toko / supplier terlebih dahulu.');
 const matching=docs.filter(d=>d[partyField]===party);
 if(mode==='documents')return {documents:matching.map(d=>({id:d.id,date:d.date,total:d.total,reference:d.reference??null}))};
 if(mode!=='document')throw failure('Pilihan retur tidak valid.');
 const doc=matching.find(d=>d.id===query.get('id'));if(!doc)throw failure('Dokumen bukan milik toko / supplier yang dipilih.',404);
 return {id:doc.id,date:doc.date,type,party,warehouseId:doc.warehouseId??'lebak',lines:doc.lines.map((line,lineIndex)=>({lineIndex,sku:line.sku,name:line.name??state.products.find(p=>p.sku===line.sku)?.name??line.sku,quantityPcs:line.quantityPcs,price:line.price,returnablePcs:returnablePcs(state,type,doc.id,lineIndex)}))};
}
