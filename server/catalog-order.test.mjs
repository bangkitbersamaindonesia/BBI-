import test from 'node:test';import assert from 'node:assert/strict';
import {catalogueDraftLines} from './public/catalog-order.js';
test('catalogue selections produce unique one-pcs draft lines without posting or retaining prices',()=>{
 const products=[{sku:'A',sellingPrice:100,purchasePrice:50},{sku:'B',sellingPrice:200}],before=structuredClone(products);
 assert.deepEqual(catalogueDraftLines(['A','B','A'],products),[{sku:'A',qty:1,unit:'pcs'},{sku:'B',qty:1,unit:'pcs'}]);assert.deepEqual(products,before);
 assert.throws(()=>catalogueDraftLines([],products));assert.throws(()=>catalogueDraftLines(['DELETED'],products));
});

test('edited quantity and pack unit survive draft handoff and validate canonical pcs bounds',()=>{
 const products=[{sku:'A'},{sku:'B'},{sku:'C'},{sku:'D'}];
 const selections=[{sku:'A',qty:'2',unit:'lusin'},{sku:'B',qty:'3',unit:'kodi'},{sku:'C',qty:'1',unit:'gros'},{sku:'D',qty:'7',unit:'pcs'}];
 const draft=catalogueDraftLines(selections,products);assert.deepEqual(draft,selections.map(l=>({...l,qty:Number(l.qty)})));assert.deepEqual(catalogueDraftLines(draft,products),draft);
 for(const invalid of [{qty:0,unit:'pcs'},{qty:-1,unit:'pcs'},{qty:'',unit:'pcs'},{qty:1.5,unit:'pcs'},{qty:1,unit:'box'},{qty:Number.MAX_SAFE_INTEGER,unit:'gros'}])assert.throws(()=>catalogueDraftLines([{sku:'A',...invalid}],products));
});
