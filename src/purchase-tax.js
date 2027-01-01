import {invoiceTaxAmounts} from './invoice-preview-model.js';
// Same confirmed A/B tax calculation as customer invoices; PO itself never posts VAT.
export function purchaseTax(total,option){
 if(!['A','B'].includes(option))throw Error('Pilih opsi PO A (dengan PPN) atau B (tanpa PPN).');
 const base=BigInt(total);if(base<0n)throw Error('Nilai barang tidak boleh negatif.');
 const tax=option==='A'?invoiceTaxAmounts(base):{dpp:0n,ppn:0n,amountDue:base};
 if(tax.amountDue>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Jumlah termasuk PPN melebihi batas aman.');
 return {dpp:tax.dpp.toString(),ppnAmount:tax.ppn.toString(),amountDue:tax.amountDue.toString()};
}
