import ExcelJS from 'exceljs';
import {inflateRawSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {validateSku,totalPcs,SKU_METADATA} from '../src/sku-model.js';
import {editProduct} from '../src/product-management.js';
import {priceForLevel} from '../src/price-level.js';
import {failure} from './security.mjs';
export const SKU_FILE_LIMIT=2097152,SKU_ROW_LIMIT=5000;
const admin=user=>['admin1','admin2','admin3','superadmin'].includes(user.role);
const fields=['sku','name','size','color','purchasePrice','sellingPrice','unit','notes',...SKU_METADATA];
const aliases={kode_sku:'sku',sku:'sku',kode:'sku',nama_barang:'name',nama:'name',name:'name',size:'size',ukuran:'size',warna:'color',color:'color',harga_beli:'purchasePrice',harga_beli_rp:'purchasePrice',harga_beli_rp_pcs:'purchasePrice',purchaseprice:'purchasePrice',harga_jual:'sellingPrice',harga_jual_rp:'sellingPrice',harga_jual_rp_pcs:'sellingPrice',harga_jual_otomatis:'sellingPrice',sellingprice:'sellingPrice',satuan:'unit',satuan_qty:'unit',unit:'unit',keterangan:'notes',notes:'notes',stok_pcs:'stock',stok:'stock',qty_pcs:'stock',total_pcs:'stock',qty:'stock',quantitypcs:'stock'};
for(const field of SKU_METADATA) aliases[field.toLowerCase()]=field;
const key=s=>String(s??'').replace(/^\uFEFF/,'').trim().toLowerCase().replace(/[\s/()-]+/g,'_');
const hash=rows=>createHash('sha256').update(JSON.stringify(rows)).digest('hex');
export function parseSkuCsv(text){
 text=text.replace(/^\uFEFF/,'');let quoted=false,first='';for(const c of text){if(c==='"')quoted=!quoted;if((c==='\n'||c==='\r')&&!quoted)break;first+=c;}
 const count=d=>{let q=false,n=0;for(const c of first){if(c==='"')q=!q;else if(c===d&&!q)n++;}return n;},separator=count(';')>count(',')?';':',';
 const rows=[];let row=[],value='',inQuote=false,closed=false;
 const cell=()=>{row.push(value);value='';closed=false;if(row.length>40)throw Error('Maksimal 40 kolom CSV.');};
 const finish=()=>{cell();if(row.some(v=>v.trim()))rows.push(row);row=[];if(rows.length>SKU_ROW_LIMIT+1)throw Error('Maksimal 5000 baris SKU per import.');};
 for(let i=0;i<text.length;i++){const c=text[i];if(inQuote){if(c==='"'){if(text[i+1]==='"'){value+='"';i++;}else{inQuote=false;closed=true;}}else value+=c;}
 else if(c===separator)cell();else if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;finish();}
 else if(c==='"'){if(value||closed)throw Error('Tanda kutip CSV tidak valid.');inQuote=true;}else if(closed){if(!/\s/.test(c))throw Error('CSV tidak valid setelah tanda kutip.');}else value+=c;
 if(value.length>4000)throw Error('Isi sel CSV terlalu panjang.');}
 if(inQuote)throw Error('Tanda kutip CSV belum ditutup.');if(value||row.length||closed)finish();return rows;
}
// Inspect and bounded-inflate ZIP parts before ExcelJS reads XML, including declared-size lies.
export function checkSkuWorkbook(bytes){
 let end=-1;for(let n=bytes.length-22;n>=Math.max(0,bytes.length-65557);n--)if(bytes.readUInt32LE(n)===0x06054b50){end=n;break;}
 if(end<0)throw Error('File XLSX tidak valid.');const count=bytes.readUInt16LE(end+10),offset=bytes.readUInt32LE(end+16),size=bytes.readUInt32LE(end+12);
 if(count>1000||offset+size>end||count===65535)throw Error('Arsip Excel terlalu besar atau tidak didukung.');let pos=offset,total=0;const names=new Set();
 for(let n=0;n<count;n++){
 if(pos+46>bytes.length||bytes.readUInt32LE(pos)!==0x02014b50)throw Error('Struktur arsip Excel tidak valid.');const flags=bytes.readUInt16LE(pos+8),method=bytes.readUInt16LE(pos+10),compressed=bytes.readUInt32LE(pos+20),expanded=bytes.readUInt32LE(pos+24),nameLength=bytes.readUInt16LE(pos+28),extra=bytes.readUInt16LE(pos+30),comment=bytes.readUInt16LE(pos+32),local=bytes.readUInt32LE(pos+42);const name=bytes.subarray(pos+46,pos+46+nameLength).toString('utf8');
 if(flags&1||![0,8].includes(method)||expanded>6000000||local+30>bytes.length||names.has(name)||name.startsWith('/')||name.includes('..')||name.includes('\\'))throw Error('Bagian arsip Excel tidak didukung.');names.add(name);
 if(bytes.readUInt32LE(local)!==0x04034b50)throw Error('Arsip Excel rusak.');const start=local+30+bytes.readUInt16LE(local+26)+bytes.readUInt16LE(local+28);if(start+compressed>offset)throw Error('Bagian Excel tidak valid.');
 const content=method===8?inflateRawSync(bytes.subarray(start,start+compressed),{maxOutputLength:6000001}):bytes.subarray(start,start+compressed);total+=content.length;if(content.length!==expanded||total>6000000)throw Error('Isi Excel setelah dibuka terlalu besar (maksimal 6 MB).');
 if(name.endsWith('.xml')){const xml=content.toString('utf8');if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('XML Excel tidak didukung.');if(/^xl\/worksheets\//.test(name)&&((xml.match(/<row\b/g)??[]).length>SKU_ROW_LIMIT+1||(xml.match(/<c\b/g)??[]).length>150000))throw Error('Maksimal 5000 baris SKU per import.');}
 pos+=46+nameLength+extra+comment;if(pos>offset+size)throw Error('Arsip Excel rusak.');
 }
}
export async function readSkuFile(input){
 if(typeof input.fileName!=='string'||!/^.{1,150}\.(csv|xlsx)$/i.test(input.fileName)||typeof input.base64!=='string'||input.base64.length>Math.ceil(SKU_FILE_LIMIT/3)*4||!/^[A-Za-z0-9+/]*={0,2}$/.test(input.base64))throw Error('Gunakan CSV UTF-8 atau Excel .xlsx maksimal 2 MB.');
 const bytes=Buffer.from(input.base64,'base64');if(!bytes.length||bytes.length>SKU_FILE_LIMIT)throw Error('File kosong atau melebihi 2 MB.');
 if(/\.csv$/i.test(input.fileName)){let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('CSV harus UTF-8. Simpan dari Excel sebagai CSV UTF-8.');}const rows=parseSkuCsv(text);return {rows:normalizeLegacyRows(rows,input),sheet:'CSV'};}
 checkSkuWorkbook(bytes);const book=new ExcelJS.Workbook();await book.xlsx.load(bytes);const sheet=book.getWorksheet('SKU')??book.worksheets[0];if(!sheet||sheet.columnCount>40||sheet.rowCount>SKU_ROW_LIMIT+1)throw Error('Excel harus berisi header dan maksimal 5000 baris SKU, 40 kolom.');
 if(!sheet.getRow(1).actualCellCount)throw Error('Header Excel harus berada pada baris pertama.');const rows=[];sheet.eachRow({includeEmpty:false},row=>{const cells=[];for(let i=1;i<=sheet.columnCount;i++){const value=row.getCell(i).value;if(value&&typeof value==='object'){if('formula'in value||'sharedFormula'in value||'hyperlink'in value)throw Error('Rumus dan hyperlink tidak diperbolehkan pada baris '+row.number+'.');if(value.richText)cells.push(value.richText.map(t=>t.text).join(''));else throw Error('Tipe sel tidak didukung pada baris '+row.number+'.');}else cells.push(value??'');}if(cells.some(v=>String(v).trim()))rows.push(cells);});return {rows:normalizeLegacyRows(rows,input),sheet:sheet.name};
}
export function planSkuImport(state,rows,user){
 if(!admin(user))throw failure('Import SKU hanya untuk admin.',403);if(rows.length<2||rows.length>SKU_ROW_LIMIT+1)throw Error('Isi header dan 1–5000 baris SKU.');
 const headers=rows[0].map(c=>aliases[key(c)]);if(headers.some((h,i)=>!h&&String(rows[0][i]).trim()))throw Error('Kolom tidak dikenal. Gunakan template import SKU.');if(!headers.includes('sku'))throw Error('Kolom kode_sku wajib ada.');const known=headers.filter(Boolean);if(new Set(known).size!==known.length)throw Error('Kolom header tidak boleh duplikat.');
 const copy=structuredClone(state),actor={...user,active:true};copy.users=(copy.users??[]).filter(u=>u.id!==actor.id).concat(actor);const seen=new Set(),results=[],errors=[],warnings=[];
 if(rows.legacyWarnings)warnings.push(...rows.legacyWarnings);if(headers.includes('stock'))warnings.push('Kolom stok/qty hanya informasi dan tidak mengubah persediaan.');if(headers.includes('sellingPrice'))warnings.push('Harga jual mengikuti aturan ERP: harga lama dipertahankan jika harga beli tetap; perubahan harga beli memakai rumus R otomatis.');
 for(let i=1;i<rows.length;i++){const raw=rows[i],record={};let sku='';try{
 if(raw.length>headers.length&&raw.slice(headers.length).some(v=>String(v).trim()))throw Error('Jumlah kolom data melebihi header.');for(let j=0;j<headers.length;j++){if(!headers[j]&&String(raw[j]??'').trim())throw Error('Sel tanpa header harus kosong.');if(headers[j])record[headers[j]]=raw[j]??'';}
 if(Object.values(record).some(value=>/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(String(value))))throw Error('Sel mengandung karakter kontrol yang tidak didukung.');sku=String(record.sku??'').trim().toUpperCase();if(seen.has(sku))throw Error('Kode SKU duplikat dalam file.');seen.add(sku);const existing=copy.products.find(p=>p.sku===sku),input={...existing,sku};for(const field of ['name','size','color','purchasePrice','unit','notes',...SKU_METADATA])if(Object.hasOwn(record,field))input[field]=String(record[field]).trim();
 input.notes??='';input.unit=String(input.unit??'pcs').toLowerCase();if(String(input.unit).startsWith('pak '))throw Error('Tentukan isi pcs untuk satuan Pak pada pilihan import.');if(!/^\d+$/.test(String(input.purchasePrice??''))||!Number.isSafeInteger(Number(input.purchasePrice)))throw Error('Harga beli wajib rupiah bulat tanpa Rp, titik atau koma.');input.purchasePrice=Number(input.purchasePrice);input.sellingPrice=existing&&existing.purchasePrice===input.purchasePrice?existing.sellingPrice:priceForLevel(input.purchasePrice,'R');
 let product;if(existing){const preserved=structuredClone(existing),before=fields.map(k=>existing[k]??'');product=editProduct(copy,sku,input,actor);const action=JSON.stringify(before)===JSON.stringify(fields.map(k=>product[k]??''))?'unchanged':'update';if(action==='unchanged')copy.products[copy.products.indexOf(existing)]=preserved;results.push({row:i+1,action,product:Object.fromEntries(fields.map(k=>[k,product[k]]))});}
 else{const {value,errors:validation}=validateSku({...input,qty:'0',warehouseId:'lebak'},copy.products);if(Object.keys(validation).length)throw Error(Object.values(validation)[0]);const {quantityPcs,warehouseId,...p}=value;product=p;copy.products.push(product);results.push({row:i+1,action:'create',product});}
 }catch(error){errors.push({row:i+1,sku,message:error.message});}}
 const summary={created:results.filter(r=>r.action==='create').length,updated:results.filter(r=>r.action==='update').length,unchanged:results.filter(r=>r.action==='unchanged').length};
 return {rows:results,errors,warnings,summary,previewHash:hash(results),products:copy.products};
}
export async function previewSkuImport(state,input,user){if(!admin(user))throw failure('Import SKU hanya untuk admin.',403);const file=await readSkuFile(input);return {...planSkuImport(state,file.rows,user),sheet:file.sheet};}
export function importSkuRows(state,input,file,user){if(!file?.rows)throw Error('Buka pratinjau file sebelum import.');const plan=planSkuImport(state,file.rows,user);if(plan.errors.length)throw Error('Perbaiki semua kesalahan file sebelum import.');if(input.previewHash!==plan.previewHash)throw failure('Pratinjau berubah. Buka ulang pratinjau sebelum menyimpan.',409);const created=new Set(plan.rows.filter(r=>r.action==='create').map(r=>r.product.sku)),at=new Date().toISOString();for(const p of plan.products)if(created.has(p.sku))p.createdAt=at;state.products=plan.products;return plan.summary;}
const csvCell=value=>{let text=String(value??'');if(/^[\s]*[=+\-@\t\r]/.test(text))text="'"+text;return /[",\r\n]/.test(text)?'"'+text.replaceAll('"','""')+'"':text;};
export async function exportSkuFile(state,user,format,template=false){
 if(!['csv','xlsx'].includes(format))throw Error('Pilih format CSV atau Excel (.xlsx).');if(template&&!admin(user))throw failure('Template import hanya untuk admin.',403);
 const isAdmin=admin(user),headers=['kode_sku','nama_barang','size','warna',...(isAdmin?['harga_beli_rp_pcs']:[]),'harga_jual_rp_pcs','satuan','keterangan',...(isAdmin?['stok_pcs',...SKU_METADATA]:[])];
 const values=template?[]:state.products.map(p=>[p.sku,p.name,p.size,p.color,...(isAdmin?[p.purchasePrice]:[]),p.sellingPrice,p.unit,p.notes??'',...(isAdmin?[totalPcs(p,state.balances),...SKU_METADATA.map(k=>p[k]??'')]:[])]);
 if(format==='csv')return {bytes:Buffer.from('\uFEFF'+[headers,...values].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n'),type:'text/csv; charset=utf-8'};
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('SKU');sheet.addRow(headers);for(const valuesRow of values)sheet.addRow(valuesRow);sheet.getRow(1).font={bold:true};sheet.views=[{state:'frozen',ySplit:1}];sheet.columns=headers.map(h=>({width:['nama_barang','keterangan'].includes(h)?40:20}));sheet.autoFilter={from:{row:1,column:1},to:{row:1,column:headers.length}};return {bytes:Buffer.from(await book.xlsx.writeBuffer()),type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
}

// QuickBooks export with unquoted decimal commas: only repair the known 19-column schema.
export function normalizeLegacyRows(rows,input={}) {
 if(rows[0]?.[1]!=='Active Status'||rows[0]?.[2]!=='Type'||rows[0]?.[3]!=='Item')return rows;
 if(!['per-unit','per-pcs'].includes(input.legacyPriceBasis))throw Error('Pilih dasar harga file QuickBooks: per satuan U/M atau per pcs.');
 const output=[['kode_sku','nama_barang','size','warna','harga_beli','satuan',...SKU_METADATA]], skipped=[];
 const decimal=(a,b)=>{if(!/^-?\d+$/.test(a)||!/^\d{1,6}$/.test(b))throw Error('Angka desimal CSV tidak dapat dibaca dengan pasti.');return a+'.'+b;};
 for(let i=1;i<rows.length;i++) {
  const r=rows[i];if(r[2]!=='Inventory Part'){skipped.push(r[3]);continue;}
  try {
   let v=r;
   if(r.length===rows[0].length){
    const sourceHeaders=['','Active Status','Type','Item','Description','Sales Tax Code','Account','COGS Account','Asset Account','Accumulated Depreciation','Purchase Description','Quantity On Hand','U/M','Cost','Preferred Vendor','Tax Agency','Price','Reorder Pt (Min)','MPN'];
    v=sourceHeaders.map(h=>{const index=rows[0].indexOf(h);return index<0?'':r[index];});
   }else if(rows[0].length===19){
    // Every monetary field in this source is an unquoted decimal with exactly two decimals.
    const acc=decimal(r[9],r[10]);
    let unitIndex=r.findIndex((x,j)=>j>=12&&/^[^()]+ \([^()]+\)$/.test(x));if(unitIndex<0&&r[13]==='')unitIndex=13;
    if(unitIndex<0)throw Error('Satuan U/M sumber tidak ditemukan.');
    const tail=r.slice(unitIndex+1), costParts=tail[0]===''?1:2;
    const cost=tail[0]===''?'0':decimal(tail[0],tail[1]);
    const vendor=tail[costParts], agency=tail[costParts+1], priceParts=tail.slice(costParts+2,-2);
    if(!((priceParts.length===1&&/^\d*$/.test(priceParts[0]))||priceParts.length===2))throw Error('Kolom harga sumber tidak dapat dipastikan.');
    const price=priceParts.length===1?(priceParts[0]||'0'):decimal(priceParts[0],priceParts[1]);
    v=[...r.slice(0,9),acc,r[11],r.slice(12,unitIndex).join('.'),r[unitIndex],cost,vendor,agency,price,...tail.slice(-2)];
   }
   else throw Error('Jumlah kolom data tidak sesuai header CSV.');
   const unit={'dozen (dz)':'lusin','each (ea)':'pcs','':'pcs',pcs:'pcs',lusin:'lusin',kodi:'kodi',gros:'gros'}[v[12]];
   const pack=/^Pak \(/.test(v[12]);const packSize=Number(v[12]==='Pak (0.5)'?input.legacyHalfPackPcs:input.legacyPackPcs);if(!unit&&!pack)throw Error('Satuan tidak dikenal: '+v[12]);const resolvedUnit=unit??'pcs';
   if(v[13]==='')v[13]='0';
   if(!/^\d+(?:\.\d{1,6})?$/.test(v[13]))throw Error('Harga beli tidak valid.');
   const [whole,fraction='']=v[13].split('.'), cents=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,'0'));
   const divisor=1000000n*BigInt(input.legacyPriceBasis==='per-unit'?(unit?{pcs:1,lusin:12,kodi:20,gros:144}[unit]:(Number.isSafeInteger(packSize)&&packSize>0?packSize:1)):1), purchase=(cents+divisor/2n)/divisor;
   if(purchase>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Harga melebihi batas aman.');
   output.push([v[3],v[4]||v[3],'Belum diisi','Belum diisi',String(purchase),(!unit&&!(Number.isSafeInteger(packSize)&&packSize>0)?'Pak (isi belum ditentukan)':resolvedUnit),v[1],v[2],v[6],v[7],v[8],v[10],v[14],v[17]||'0',v[18]]);
  }catch(e){throw Error('Baris '+(i+1)+' ('+r[3]+'): '+e.message);}
 }
 output.legacyWarnings=['Format QuickBooks: '+skipped.length+' item non-persediaan dilewati: '+skipped.join(', '),'Size dan warna yang tidak tersedia diberi penanda Belum diisi. Periksa dan lengkapi setelah import.','Harga beli '+(input.legacyPriceBasis==='per-unit'?'dibagi satuan U/M dan dibulatkan ke rupiah per pcs':'dianggap per pcs')+'. Harga jual mengikuti rumus R ERP; harga Price sumber tidak mengganti rumus.','Satuan kosong pada file sumber dianggap pcs; periksa sebelum menyimpan. Quantity On Hand tidak diimport; referensi akun disimpan sebagai metadata tanpa jurnal atau perubahan kebijakan pajak.'];
 return output;
}
