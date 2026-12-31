export function salesOfflineCatalog(state,user,attachments,now=new Date()){
 if(user.role!=='sales')throw Object.assign(Error('Katalog offline hanya untuk sales.'),{status:403});
 return {version:1,owner:{id:user.id,name:user.name},updatedAt:now.toISOString(),products:state.products.map(p=>({sku:p.sku,name:p.name,size:p.size,color:p.color,sellingPrice:p.sellingPrice,unit:p.unit,photos:attachments.filter(a=>a.owner_type==='product'&&a.owner_id===p.sku).slice(0,6).map(a=>({id:a.id,slot:a.slot}))}))};
}

export function salesOfflineContext(state,user,revision){
 if(user.role!=='sales')throw Object.assign(Error('Form offline hanya untuk sales.'),{status:403});
 return {owner:{id:user.id,name:user.name,role:user.role},revision,customers:state.customers.filter(c=>c.salesperson===user.name&&c.active!==false).map(c=>({name:c.name,salesperson:c.salesperson,terms:c.terms,shippingAddress:c.shippingAddress??c.address??'',expeditionAddress:c.expeditionAddress??'',mobile:c.mobile??'',active:true}))};
}
