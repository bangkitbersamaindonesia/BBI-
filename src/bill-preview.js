import {purchaseTax} from './purchase-tax.js';
// PO line prices already include the PO discount. Never apply it a second time.
export function billPreviewAmounts(lines,taxOption,availableCredit='0'){
 let total=0n;for(const line of lines){const qty=String(line.quantityPcs??''),price=String(line.price??'');if(!/^\d+$/.test(qty)||!Number.isSafeInteger(Number(qty))||BigInt(qty)<=0n||!/^\d+$/.test(price)||!Number.isSafeInteger(Number(price)))throw Error('Isi qty positif dan harga rupiah bulat.');total+=BigInt(qty)*BigInt(price);}
 const tax=purchaseTax(total,taxOption),available=BigInt(availableCredit);if(available<0n)throw Error('Saldo nota kredit tidak valid.');const due=BigInt(tax.amountDue),used=available<due?available:due;
 return {total:total.toString(),...tax,availableCredit:available.toString(),creditUsed:used.toString(),afterCredit:(due-used).toString()};
}
