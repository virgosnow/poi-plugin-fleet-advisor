'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {planCrossBaseSwaps}=require('../../../src/domain/fleet/land_base_cross_plan');
function fixture(){
 const slots=items=>items.map((item,i)=>({api_squadron_id:i+1,api_slotid:item,api_state:item?1:0}));
 const store={airbaseSync:{complete:true,relocationsComplete:true},info:{airbaseRelocations:[],airbase:[
  {api_area_id:6,api_rid:1,api_plane_info:slots([1,2,3,4])},
  {api_area_id:6,api_rid:2,api_plane_info:slots([5,6,7,8])}]}};
 const draft=(rid,items)=>({areaId:6,rid,slots:items.map((itemId,i)=>({slotId:i+1,itemId}))});
 return {store,options:{area:'6-4',bases:[draft(1,[2,1,3,5]),draft(2,[4,6,7,8])]}};
}
test('cross-team exchange uses exact instances even when final slots are reordered',()=>{
 const {store,options}=fixture(),before=JSON.stringify({store,options}),plan=planCrossBaseSwaps(store,options);
 assert.deepEqual(plan.operations,[{kind:'crossSwap',areaId:6,base:1,slotId:4,itemId:5,previousId:4,sourceBase:2,sourceSlotId:1}]);
 assert.equal(plan.inventory[0].slots[3].item,5);assert.equal(plan.inventory[1].slots[0].item,4);
 assert.equal(JSON.stringify({store,options}),before);
});
test('cross-team exchange refuses missing reciprocation, ambiguity and aircraft in transit',()=>{
 for(const change of [
  x=>x.options.bases.pop(),
  x=>{x.options.bases[1].slots[0].itemId=0;},
  x=>{x.store.info.airbase[1].api_plane_info[0].api_state=2;},
  x=>{x.store.info.airbaseRelocations=[{itemId:5}];},
  x=>{x.options.bases[1].slots[1].itemId=5;},
  x=>{x.store.info.airbase[1].api_plane_info[1].api_slotid=5;},
  x=>{x.store.airbaseSync.relocationsComplete=false;},
 ]){const x=fixture();change(x);assert.throws(()=>planCrossBaseSwaps(x.store,x.options));}
});
test('two distinct reciprocal exchanges are planned without reusing planes',()=>{
 const {store,options}=fixture();options.bases[0].slots[2].itemId=6;options.bases[1].slots[1].itemId=3;
 const plan=planCrossBaseSwaps(store,options);
 assert.equal(plan.operations.length,2);
 assert.deepEqual(plan.operations.map(op=>[op.itemId,op.previousId]),[[6,3],[5,4]]);
});
