'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {carrierStrikeOrder}=require('../../src/recommendation/loadout/guide_presets');

test('carrier strike preset keeps original hulls, fixed positions and stable escort order',()=>{
  const rows=[2,3,2,18,11,6].map((stype,i)=>({id:i+1,stype}));
  const ids=arr=>arr.map(r=>r.id);
  assert.deepEqual(ids(carrierStrikeOrder(rows)),[4,6,2,1,3,5]);
  assert.deepEqual(ids(carrierStrikeOrder(rows,new Map([[0,1],[4,5]]))),[1,4,6,2,5,3]);
  assert.deepEqual(carrierStrikeOrder(rows,new Map(rows.map((r,i)=>[i,r.id]))),rows);
  assert.equal(carrierStrikeOrder(rows,new Map([[0,4]])),null);
  assert.equal(carrierStrikeOrder(rows.filter(r=>r.stype!==11)),null);
  assert.deepEqual(ids(rows),[1,2,3,4,5,6]);
});
