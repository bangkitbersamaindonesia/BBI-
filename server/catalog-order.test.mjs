import test from 'node:test';import assert from 'node:assert/strict';
import {catalogueDraftLines} from './public/catalog-order.js';
test('catalogue selections produce unique one-pcs draft lines without posting or retaining prices',()=>{
 const products=[{sku:'A',sellingPrice:100,purchasePrice:50},{sku:'B',sellingPrice:200}],before=structuredClone(products);
 assert.deepEqual(catalogueDraftLines(['A','B','A'],products),[{sku:'A',qty:1,unit:'pcs'},{sku:'B',qty:1,unit:'pcs'}]);assert.deepEqual(products,before);
 assert.throws(()=>catalogueDraftLines([],products));assert.throws(()=>catalogueDraftLines(['DELETED'],products));
});
