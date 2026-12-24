// A SKU remains new for creation day through day 29, using Jakarta calendar dates.
const dayNumber=value=>{
 const date=new Date(value);if(!Number.isFinite(date.getTime()))return NaN;
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
 return Date.parse(day+'T00:00:00Z')/86400000;
};
export function newArrivalSkus(products,now=new Date()){
 const today=dayNumber(now);
 return products.filter(p=>{if(!p.createdAt)return false;const age=today-dayNumber(p.createdAt);return age>=0&&age<30;}).map(p=>p.sku);
}
