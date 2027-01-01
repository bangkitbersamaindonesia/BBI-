import test from 'node:test';
import assert from 'node:assert/strict';
import {filterLossReport} from './public/loss-sales-filter.js';
test('loss report filters combine sales, customer and SKU and recompute money/quantity without changing source',()=>{
 const report={records:[{salesperson:'Doni',customer:'Maju',sku:'A',quantityPcs:2,potentialRevenue:'20000'},{salesperson:'Doni',customer:'Jaya',sku:'B',quantityPcs:3,potentialRevenue:'90000'},{salesperson:'Lutfi',customer:'Maju',sku:'A',quantityPcs:1,potentialRevenue:'10000'}]};const before=structuredClone(report);
 assert.equal(filterLossReport(report,{salesperson:'Doni'}).potentialRevenue,'110000');assert.equal(filterLossReport(report,{customer:'Maju'}).quantityPcs,'3');assert.equal(filterLossReport(report,{sku:'A'}).records.length,2);
 const both=filterLossReport(report,{salesperson:'doni',customer:'Maju',sku:'A'});assert.equal(both.quantityPcs,'2');assert.equal(both.potentialRevenue,'20000');assert.equal(both.groups.length,1);
 const none=filterLossReport(report,{salesperson:'Doni',sku:'C'});assert.equal(none.quantityPcs,'0');assert.equal(none.potentialRevenue,'0');assert.deepEqual(none.groups,[]);assert.equal(filterLossReport(report).potentialRevenue,'120000');assert.deepEqual(report,before);
});
