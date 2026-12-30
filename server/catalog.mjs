import {newArrivalSkus} from '../src/new-arrivals-model.js';
export function salesOfflineCatalog(state,user,attachments,now=new Date()){
 if(user.role!=='sales')throw Object.assign(Error('Katalog offline hanya untuk sales.'),{status:403});
 return {version:1,owner:{id:user.id,name:user.name},updatedAt:now.toISOString(),newArrivalSkus:newArrivalSkus(state.products,now),products:state.products.map(p=>({sku:p.sku,name:p.name,size:p.size,color:p.color,sellingPrice:p.sellingPrice,unit:p.unit,photos:attachments.filter(a=>a.owner_type==='product'&&a.owner_id===p.sku).slice(0,6).map(a=>({id:a.id,slot:a.slot}))}))};
}
