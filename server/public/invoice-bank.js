const accounts=Object.freeze({
 COMPANY:{bank:'BCA - Cab. Tunjungan Plaza 5, Surabaya',number:'3636 - 07 - 9999',name:'BANGKIT BERSAMA INDONESIA'},
 DANNY:{bank:'BCA - Cab. Tunjungan Plaza 5, Surabaya',number:'3637-222-999',name:'Danny'},
 HERRY:{bank:'BCA',number:'0334374170',name:'HERRY TJANDRA'}
});
export function invoiceBank(letterhead,choice){
 const key=letterhead==='A'?'COMPANY':choice;
 if(!Object.hasOwn(accounts,key)||key==='COMPANY'&&letterhead!=='A')throw Error('Pilih rekening invoice opsi B: DANNY atau HERRY.');
 return {...accounts[key]};
}
export function savedInvoiceBank(invoice){return invoice.paymentBank??invoiceBank(invoice.letterhead,invoice.paymentAccountChoice??'DANNY');}
