import {failure} from './security.mjs';
import {WAREHOUSES} from '../src/sku-model.js';
export const purchaseOrderSaved=po=>Boolean(po?.savedAt||po?.history?.some(event=>event.before&&event.after));
export function purchaseOrderForPrint(state,id,user){
 if(!['admin1','admin2','superadmin'].includes(user.role))throw failure('Hanya Admin 1, Admin 2 atau Admin Super dapat mencetak PO.',403);
 const po=state.purchaseOrders.find(p=>p.id===id);if(!po)throw failure('PO tidak ditemukan.',404);
 if(!purchaseOrderSaved(po))throw failure('Simpan koreksi draft PO sebelum otorisasi dan cetak PDF.',409);
 if(!po.authorizedBy||po.status==='Draft')throw failure('PO harus diotorisasi Admin 1 sebelum dicetak atau dikirim.',409);
 return po;
}
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>'Rp '+BigInt(value??0).toLocaleString('id-ID');
export function purchaseOrderHtml(state,po){
 return '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Purchase Order '+esc(po.id)+'</title><link rel="stylesheet" href="/app.css"></head><body><main><article class="card"><h1>BBI · Purchase Order</h1><h2>'+esc(po.id)+'</h2><p>Vendor / supplier: <strong>'+esc(po.supplier)+'</strong><br>Sumber SO: '+esc(po.orderId??'Pengisian stok gudang')+'<br>Gudang tujuan: '+esc(WAREHOUSES.find(w=>w.id===po.warehouseId)?.name)+'<br>Term of payment: '+esc(po.paymentTerms)+'<br>Diskon: '+esc(po.discountPercent??0)+'%<br>Disimpan: '+esc(po.savedAt??'Riwayat tersimpan')+'<br>Otorisasi: '+esc(po.authorizedAt)+'</p><table><thead><tr><th>SKU</th><th>Nama barang</th><th>Qty (pcs)</th><th>Harga beli / pcs setelah diskon</th><th>Sub total</th></tr></thead><tbody>'+po.lines.map(l=>'<tr><td>'+esc(l.sku)+'</td><td>'+esc(state.products.find(p=>p.sku===l.sku)?.name??l.sku)+'</td><td>'+esc(l.quantityPcs)+'</td><td>'+money(l.price)+'</td><td>'+money(l.subtotal)+'</td></tr>').join('')+'</tbody></table><h2>Sub total barang: '+money(po.total)+'</h2>'+(po.taxOption==='A'?'<p>DPP nilai lain2: '+money(po.dpp)+'<br>PPN 12%: '+money(po.ppnAmount)+'</p>':po.taxOption==='B'?'<p>Tanpa PPN</p>':'')+(po.taxOption?'<h2>Jumlah PO: '+money(po.amountDue)+'</h2>':'')+'<p class="muted">Ongkir belum termasuk. Dokumen menggunakan PO tersimpan dan diotorisasi; PPN Masukan dicatat saat bills disimpan.</p><div class="actions"><button type="button" id="print-po" data-po-id="'+esc(po.id)+'">Print / Simpan PDF</button><a href="/">Kembali ke workspace</a><p>Pilih tujuan “Save as PDF” / “Simpan sebagai PDF” pada dialog cetak.</p></div></article></main><script src="/po-print.js"></script></body></html>';
}
