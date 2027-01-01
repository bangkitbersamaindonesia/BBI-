export function filterLossReport(report,filters={}){
 const selected=Object.fromEntries(['salesperson','customer','sku'].map(key=>[key,String(filters[key]??'').trim()]));
 const records=report.records.filter(row=>Object.entries(selected).every(([key,value])=>!value||String(row[key]??'').toLocaleLowerCase('id-ID')===value.toLocaleLowerCase('id-ID')));
 const groups=new Map();let quantityPcs=0n,potentialRevenue=0n;
 for(const row of records){quantityPcs+=BigInt(row.quantityPcs);potentialRevenue+=BigInt(row.potentialRevenue);const group=groups.get(row.sku)??{sku:row.sku,name:row.name,quantityPcs:0n,potentialRevenue:0n};group.quantityPcs+=BigInt(row.quantityPcs);group.potentialRevenue+=BigInt(row.potentialRevenue);groups.set(row.sku,group);}
 return {...report,filters:selected,records,quantityPcs:quantityPcs.toString(),potentialRevenue:potentialRevenue.toString(),groups:[...groups.values()].sort((a,b)=>a.potentialRevenue>b.potentialRevenue?-1:a.potentialRevenue<b.potentialRevenue?1:a.sku.localeCompare(b.sku))};
}
