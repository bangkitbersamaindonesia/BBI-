const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const amount=value=>{
 const n=BigInt(value??0),digits=(n<0n?-n:n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,'.');
 return (n<0n?'-':'')+digits+',00';
};
export function arAgingHtml(report){
 const supplier=report.kind==='ap',title=supplier?'A/P Aging Summary':'A/R Aging Summary',party=supplier?'Vendor':'Customer',balanceLabel=supplier?'utang':'piutang',documentLabel=supplier?'bills':'invoice';
 const date=new Intl.DateTimeFormat('en-US',{dateStyle:'long',timeZone:'UTC'}).format(new Date(report.asOf+'T00:00:00Z'));
 const cells=values=>values.map(n=>'<td>'+amount(n)+'</td>').join('');
 return '<header class="statement-header"><h2>Bangkit Bersama Indonesia</h2><h3>'+title+'</h3><p>As of '+esc(date)+'</p></header>'+
 '<div class="aging-scroll"><table class="aging-summary"><thead><tr><th scope="col"><span class="sr-only">'+party+'</span></th>'+['Current','1 - 30','31 - 60','61 - 90','> 90','TOTAL'].map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead><tbody>'+
 report.rows.map(row=>'<tr><th scope="row">'+esc(row.name)+'</th>'+cells([...row.buckets,row.total])+'</tr>').join('')+
 (report.rows.length?'':'<tr><td colspan="7" class="aging-empty">Tidak ada saldo '+balanceLabel+' pada tanggal ini.</td></tr>')+
 '</tbody><tfoot><tr><th scope="row">TOTAL</th>'+cells([...report.totals,report.total])+'</tr></tfoot></table></div>'+
 (report.missingDueDates?'<p class="aging-footnote">'+esc(report.missingDueDates)+' '+documentLabel+' belum memiliki tanggal jatuh tempo; umur tagihan dihitung dari tanggal '+documentLabel+'.</p>':'');
}
