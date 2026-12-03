import test from 'node:test';
import assert from 'node:assert/strict';
import {arAgingHtml} from './public/ar-aging-report.js';
import {arAgingSummary} from '../src/ar-aging-model.js';
test('AR aging table presents signed historical balances and reconciled totals in reference format',()=>{
 const state={invoices:[{id:'A',customer:'Toko <A>',date:'2026-08-01',dueDate:'2026-08-01',total:1000,letterhead:'B'},{id:'B',customer:'Toko B',date:'2026-12-01',dueDate:'2026-12-15',total:4000,letterhead:'B'}],payments:[{sourceId:'A',type:'customer',date:'2026-12-02',amount:'1500'}],credits:[],writeOffs:[]};
 const report=arAgingSummary(state,'2026-12-03');const html=arAgingHtml(report);
 assert.match(html,/As of December 3, 2026/);assert.match(html,/Toko &lt;A&gt;/);assert(!html.includes('Toko <A>'));assert.match(html,/-500,00/);assert.match(html,/4\.000,00/);assert.match(html,/<tfoot>.*3\.500,00/s);
 assert.match(html,/Current.*1 - 30.*31 - 60.*61 - 90.*&gt; 90|Current.*1 - 30.*31 - 60.*61 - 90.*> 90/s);assert.equal((html.match(/scope="col"/g)??[]).length,7);assert(!html.includes('Rp'));
});
test('empty reports show zero totals and very large integer amounts retain exact digits',()=>{
 const empty=arAgingHtml({asOf:'2026-12-03',rows:[],totals:[0,0,0,0,0],total:0,missingDueDates:0});assert.match(empty,/Tidak ada saldo piutang/);assert.match(empty,/<tfoot>.*0,00/s);
 const large=arAgingHtml({asOf:'2026-12-03',rows:[{name:'A',buckets:['9007199254740993',0,0,0,0],total:'9007199254740993'}],totals:['9007199254740993',0,0,0,0],total:'9007199254740993',missingDueDates:1});assert.match(large,/9\.007\.199\.254\.740\.993,00/);assert.match(large,/belum memiliki tanggal jatuh tempo/);
});
