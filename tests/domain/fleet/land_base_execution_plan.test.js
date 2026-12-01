'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {planLandBases}=require('../../../src/domain/fleet/land_base_execution_plan');
function fixture(){
  const store={airbaseSync:{complete:true,relocationsComplete:true},info:{ships:{},equips:{1:{api_slotitem_id:1},2:{api_slotitem_id:1},3:{api_slotitem_id:1}},
    airbase:[{api_area_id:6,api_rid:1,api_action_kind:0,api_plane_info:[1,2,3,4].map((n,i)=>({api_squadron_id:n,api_slotid:i===0?1:i===1?2:0,api_state:i<2?1:0}))}]},
    const:{$equips:{1:{api_type:[0,0,47]}}}};
  const base={areaId:6,rid:1,mode:1,modePlanned:true,slots:[2,1,3,0].map((itemId,i)=>({slotId:i+1,itemId}))};
  return {store,options:{area:'6-5',bases:[base]}};
}
test('plan preserves unchanged slots and uses a same-base swap before a stock assignment',()=>{
 const {store,options}=fixture(),before=JSON.stringify(store),plan=planLandBases(store,options);
 assert.deepEqual(plan.bases[0].operations,[{kind:'swap',slotId:1,sourceSlotId:2,itemId:2},{kind:'set',slotId:3,itemId:3,previousId:0}]);
 assert.equal(plan.bases[0].modeChange,true);assert.equal(plan.changed,3);assert.equal(JSON.stringify(store),before);
});
test('relocation, duplicate claims, foreign owners and incomplete data stop the plan',()=>{
 for(const mutate of [
  x=>x.store.info.airbaseRelocations=[{itemId:3}],
  x=>x.options.bases[0].slots[2].itemId=2,
  x=>x.store.info.ships={1:{api_slot:[3]}},
  x=>x.store.airbaseSync.complete=false,
  x=>x.store.airbaseSync.relocationsComplete=false,
  x=>x.store.info.airbase[0].api_plane_info[0].api_state=2,
 ]){const x=fixture();mutate(x);assert.throws(()=>planLandBases(x.store,x.options));}
});
test('replacement is executable but removal and unsafe reuse of a displaced plane are not',()=>{
 const {assertExecutable}=require('../../../src/domain/fleet/land_base_execution_plan');
 const replacement=fixture();replacement.options.bases[0].slots=[3,2,0,0].map((itemId,i)=>({slotId:i+1,itemId}));
 assert.doesNotThrow(()=>assertExecutable(planLandBases(replacement.store,replacement.options)));
 const removal=fixture();removal.options.bases[0].slots=[0,2,0,0].map((itemId,i)=>({slotId:i+1,itemId}));
 assert.throws(()=>assertExecutable(planLandBases(removal.store,removal.options)),/卸装/);
 assert.throws(()=>assertExecutable({bases:[{operations:[{kind:'set',itemId:3,previousId:1},{kind:'set',itemId:1,previousId:0}]}]}),/需要转场/);
});
test('move the existing plane before replacing its slot with stock',()=>{
 const {assertExecutable}=require('../../../src/domain/fleet/land_base_execution_plan');
 const {store,options}=fixture();store.info.equips[4]={api_slotitem_id:1};
 const slots=store.info.airbase[0].api_plane_info;
 slots[2].api_slotid=3;slots[2].api_state=1;slots[3].api_slotid=4;slots[3].api_state=1;
 store.info.equips[5]={api_slotitem_id:1};
 options.bases[0].slots=[1,2,5,3].map((itemId,i)=>({slotId:i+1,itemId}));
 const plan=planLandBases(store,options);
 assert.deepEqual(plan.bases[0].operations,[
  {kind:'swap',slotId:4,sourceSlotId:3,itemId:3},
  {kind:'set',slotId:3,itemId:5,previousId:4}]);
 assert.doesNotThrow(()=>assertExecutable(plan));
});
test('arrange a rotation and an empty destination before assigning stock',()=>{
 const {assertExecutable}=require('../../../src/domain/fleet/land_base_execution_plan');
 const {store,options}=fixture();store.info.equips[4]={api_slotitem_id:1};
 store.info.airbase[0].api_plane_info[2].api_slotid=3;
 store.info.airbase[0].api_plane_info[2].api_state=1;
 options.bases[0].slots=[4,3,2,1].map((itemId,i)=>({slotId:i+1,itemId}));
 const plan=planLandBases(store,options),operations=plan.bases[0].operations;
 assert.deepEqual(operations.map(op=>op.kind),['swap','swap','set']);
 const current=[1,2,3,0];for(const op of operations){
  if(op.kind==='swap')[current[op.slotId-1],current[op.sourceSlotId-1]]=[current[op.sourceSlotId-1],current[op.slotId-1]];
  else current[op.slotId-1]=op.itemId;
 }
 assert.deepEqual(current,[4,3,2,1]);assert.doesNotThrow(()=>assertExecutable(plan));
});
test('replanning retains a confirmed plane relocating in its exact destination but cannot move it',()=>{
 const {store,options}=fixture();const base=store.info.airbase[0];
 base.api_plane_info[2].api_slotid=3;base.api_plane_info[2].api_state=2;
 store.info.airbaseRelocations=[{itemId:3}];
 assert.deepEqual(planLandBases(store,options).bases[0].operations,[{kind:'swap',slotId:1,sourceSlotId:2,itemId:2}]);
 options.bases[0].slots=[2,3,1,0].map((itemId,i)=>({slotId:i+1,itemId}));
 assert.throws(()=>planLandBases(store,options),/转场|尚未就绪/);
});
