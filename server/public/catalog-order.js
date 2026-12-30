export const CATALOG_UNITS=Object.freeze({pcs:1,lusin:12,kodi:20,gros:144});
export function catalogueDraftLines(selections,products){
 const known=new Set(products.map(p=>p.sku)),unique=new Map();
 if(!selections.length)throw Error('Centang minimal satu SKU terlebih dahulu.');
 for(const selection of selections){const line=typeof selection==='string'?{sku:selection,qty:1,unit:'pcs'}:selection;
  if(!known.has(line.sku))throw Error('Ada SKU yang sudah tidak tersedia. Periksa pilihan SKU sebelum membuat draft.');
  const qty=String(line.qty??'').trim();if(!/^\d+$/.test(qty)||!Number.isSafeInteger(Number(qty))||Number(qty)<=0||!Object.hasOwn(CATALOG_UNITS,line.unit)||!Number.isSafeInteger(Number(qty)*CATALOG_UNITS[line.unit]))throw Error('Isi Qty bulat positif dan satuan pcs/lusin/kodi/gros yang valid untuk '+line.sku+'.');
  unique.set(line.sku,{sku:line.sku,qty:Number(qty),unit:line.unit});
 }
 return [...unique.values()];
}
