export function catalogueDraftLines(skus,products){
 const known=new Set(products.map(p=>p.sku)),unique=[...new Set(skus)];
 if(!unique.length)throw Error('Centang minimal satu SKU terlebih dahulu.');
 if(unique.some(sku=>!known.has(sku)))throw Error('Ada SKU yang sudah tidak tersedia. Periksa pilihan SKU sebelum membuat draft.');
 return unique.map(sku=>({sku,qty:1,unit:'pcs'}));
}
