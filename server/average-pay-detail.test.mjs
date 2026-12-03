import test from 'node:test';
import assert from 'node:assert/strict';
import {averagePayDetail} from './average-pay-detail.mjs';
import {averagePayHtml} from './public/average-pay-report.js';
const base=()=>({invoices:[],payments:[],credits:[],writeOffs:[],orders:[]});
const invoice=(id,customer='A',date='2026-01-01',total=100)=>({id,customer,date,total,letterhead:'B'});
const payment=(sourceId,date,amount=100)=>({sourceId,date,type:'customer',amount:String(amount)});
test('current-year invoice detail includes unpaid docs, installments and per-invoice grand average rather than average of customer averages',()=>{
 const s=base();s.invoices=[invoice('I1'),invoice('I2'),invoice('I3','B'),invoice('OPEN'),invoice('OLD','A','2025-12-01'),invoice('FUTURE','A','2026-12-30')];
 s.payments=[payment('I1','2026-01-11'),payment('I2','2026-01-10',50),payment('I2','2026-01-21',50),payment('I3','2026-04-01'),payment('OLD','2026-01-01')];
 const r=averagePayDetail(s,'2026-12-03');assert.equal(r.year,2026);assert.equal(r.rows.length,2);assert.equal(r.totalAmount,400n);assert.equal(r.paidCount,3);assert.equal(r.averageDays,40);assert.equal(r.rows[0].averageDays,15);assert.equal(r.rows[0].documents.length,3);assert.equal(r.rows[0].documents.find(d=>d.id==='OPEN').days,null);assert.equal(r.rows[0].documents.find(d=>d.id==='I2').paidDate,'2026-01-21');assert(!JSON.stringify(r,(_,v)=>typeof v==='bigint'?String(v):v).includes('OLD'));
});
test('historical cutoff, PPN, credits and writeoffs preserve genuine paid-date semantics',()=>{
 const s=base();s.invoices=[{...invoice('TAX'),letterhead:'A'},invoice('WO'),invoice('RET'),invoice('LATE'),invoice('SAME')];
 s.payments=[payment('TAX','2026-01-10',100),payment('TAX','2026-01-20',11),payment('WO','2026-01-05',50),payment('LATE','2027-01-01'),payment('SAME','2026-01-01')];s.writeOffs=[{type:'customer',sourceId:'WO',date:'2026-01-06',amount:'50'}];s.credits=[{type:'customer',sourceId:'RET',date:'2026-01-02',total:100}];
 const r=averagePayDetail(s,'2026-12-03');assert.equal(r.totalAmount,511n);assert.equal(r.paidCount,3);assert.equal(r.averageDays,8);assert.equal(r.rows[0].documents.find(d=>d.id==='WO').days,5);assert.equal(r.rows[0].documents.find(d=>d.id==='WO').paidDate,'2026-01-06');assert.equal(r.rows[0].documents.find(d=>d.id==='LATE').paidDate,null);assert.equal(averagePayDetail(s,'2026-01-15').paidCount,2);assert.throws(()=>averagePayDetail(s,'2026-02-30'));
 const html=averagePayHtml(r);assert.match(html,/Write-off/);assert.match(html,/Retur \/ kredit/);assert.match(html,/Belum lunas/);assert.match(html,/8,00/);
});
test('report markup groups customer and lists expected columns, totals, escaped memo and no fabricated zero-day average',()=>{
 const s=base();s.invoices=[{...invoice('I1','Toko <A>', '2026-12-01',1234000),memo:'<script>test</script>',dueDate:'2026-12-31'}];
 const r=averagePayDetail(s,'2026-12-03');const html=averagePayHtml(r);assert.match(html,/Toko &lt;A&gt;/);assert.match(html,/&lt;script&gt;/);assert.match(html,/1\.234\.000,00/);assert.match(html,/Type.*Due Date.*Num.*Memo.*Account.*Amount.*Date.*Paid Date.*Avg Days to Pay/s);assert.match(html,/<tfoot>.*TOTAL.*1\.234\.000,00.*—/s);assert.equal(r.averageDays,null);assert.match(html,/Tahun buku 2026/);
 assert.match(averagePayHtml(averagePayDetail(base(),'2026-12-03')),/Belum ada invoice/);
});

test('write-off closure contributes only on or after its date and report shows both paid date and write-off marker',()=>{
 const s=base();s.invoices=[invoice('W')];s.payments=[payment('W','2026-01-03',40)];s.writeOffs=[{sourceId:'W',type:'customer',date:'2026-02-01',amount:'60'}];
 const before=averagePayDetail(s,'2026-01-31');assert.equal(before.paidCount,0);assert.equal(before.rows[0].documents[0].paidDate,null);
 const after=averagePayDetail(s,'2026-02-01');assert.equal(after.paidCount,1);assert.equal(after.averageDays,31);assert.equal(after.rows[0].documents[0].paidDate,'2026-02-01');
 const html=averagePayHtml(after);assert.match(html,/01\/02\/2026/);assert.match(html,/Lunas · Write-off/);assert.match(html,/31,00/);assert.equal(after.totalAmount,before.totalAmount);
});
