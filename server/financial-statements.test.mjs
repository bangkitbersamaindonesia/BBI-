import test from 'node:test';
import assert from 'node:assert/strict';
import {financialStatement} from './financial-statements.mjs';
const state=()=>({accounts:[{id:'BANK',name:'PT 3636'},{id:'EXP',name:'Write Off'},{id:'INC',name:'Write Off Supplier'}],financialOpenings:[{id:'O',date:'2026-01-01',amount:1000}],bills:[{id:'B',date:'2026-10-10',total:2000,ppnAmount:220}],invoices:[{id:'I',date:'2026-11-02',total:1500,costTotal:900,letterhead:'A'}],credits:[],payments:[{id:'P',date:'2026-11-03',type:'customer',sourceId:'I',accountId:'BANK',amount:'1000'}],writeOffs:[{id:'W',date:'2026-11-04',type:'customer',sourceId:'I',accountId:'EXP',amount:'100'},{id:'V',date:'2026-11-05',type:'supplier',sourceId:'B',accountId:'INC',amount:'200'}],checks:[]});
const read=(r,label)=>r.rows.find(row=>row.label===label);
test('balance sheet uses cumulative balances, named bank accounts and balanced subtotals for both periods',()=>{
 const r=financialStatement(state(),'balance-sheet','month','2026-11-12',{});
 assert.equal(r.title,'Balance Sheet');assert.equal(r.period.previousEnd,'2026-10-31');assert.equal(read(r,'PT 3636').current,1000n);assert.equal(read(r,'Piutang Usaha').current,565n);assert.equal(read(r,'Persediaan Barang').current,2100n);assert.equal(read(r,'Utang Usaha').current,2020n);
 for(const key of ['current','previous']){assert.equal(read(r,'TOTAL ASET')[key],read(r,'TOTAL LIABILITAS DAN EKUITAS')[key]);assert.equal(read(r,'Selisih Neraca')[key],0n);}
});
test('P&L separates period revenue, cost, expenses and supplier writeoff income; payments never become revenue',()=>{
 const r=financialStatement(state(),'profit-loss','month','2026-11-12',{});
 assert.equal(read(r,'Penjualan Bersih').current,1500n);assert.equal(read(r,'LABA KOTOR').current,600n);assert.equal(read(r,'Write Off').current,100n);assert.equal(read(r,'Write Off Supplier').current,200n);assert.equal(read(r,'LABA / (RUGI) BERSIH').current,700n);assert.equal(read(r,'LABA / (RUGI) BERSIH').previous,0n);
 assert(!r.rows.some(row=>row.label==='PT 3636'));assert.throws(()=>financialStatement(state(),'other','month','2026-11-12',{}));
});
