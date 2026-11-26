'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createLandBaseRecoveryGuard}=require('../../src/execution/land_base_recovery');
const {baseInventory}=require('../../src/domain/fleet/land_base_inventory');
function fixture(){return {airbaseSync:{relocationsComplete:true},info:{ships:{},fleets:[],equips:{7:{api_slotitem_id:1},8:{api_slotitem_id:1}},airbaseRelocations:[],
  airbase:[{api_area_id:6,api_rid:1,api_action_kind:0,api_name:'第一队',api_plane_info:[1,2,3,4].map(n=>({api_squadron_id:n,api_slotid:n===1?7:0,api_state:n===1?1:0}))}]},const:{$ships:{},$equips:{1:{api_type:[0,0,47]}}}};}
test('verified replacement advances only the expected slot and displaced relocation',()=>{
  const store=fixture(),guard=createLandBaseRecoveryGuard(()=>store),slot=store.info.airbase[0].api_plane_info[0];
  slot.api_slotid=8;slot.api_state=2;store.info.airbaseRelocations.push({itemId:7},{itemId:8});
  guard.checkpoint({inventory:baseInventory(store.info),operation:{kind:'set',slotId:1,itemId:8,previousId:7},area:6,base:1});
  assert.doesNotThrow(()=>guard.validate());
  store.info.airbaseRelocations.push({itemId:99});assert.throws(()=>guard.validate(),{code:'LAND_BASE_RECOVERY_STATE'});
});
test('unrelated relocation, mode, name and equipment changes cannot become a checkpoint',()=>{
  for(const mutate of [s=>s.info.airbaseRelocations.push({itemId:99}),s=>s.info.airbase[0].api_action_kind=2,
    s=>s.info.airbase[0].api_name='外部改名',s=>s.info.equips[7].api_level=2]){
    const store=fixture(),guard=createLandBaseRecoveryGuard(()=>store);mutate(store);
    assert.throws(()=>guard.checkpoint({inventory:baseInventory(store.info),operation:{kind:'set',slotId:1,itemId:7,previousId:0},area:6,base:1}));
  }
});
test('fleet validation preserves six-slot ships while detecting changes to their equipment',()=>{
  const store=fixture();store.info.ships[11]={api_ship_id:11,api_slot:[-1,-1,-1,-1,-1,-1],api_slot_ex:-1};
  const guard=createLandBaseRecoveryGuard(()=>store);assert.doesNotThrow(()=>guard.validate());
  store.info.ships[11].api_slot[5]=7;assert.throws(()=>guard.validate(),/舰队或装备状态已变化/);
});
test('late relocation updates are accepted only for the previously verified placement',()=>{
  const store=fixture(),guard=createLandBaseRecoveryGuard(()=>store),slot=store.info.airbase[0].api_plane_info[0];
  slot.api_slotid=8;slot.api_state=2;
  guard.checkpoint({inventory:baseInventory(store.info),operation:{kind:'set',slotId:1,itemId:8,previousId:7},area:6,base:1});
  store.info.airbaseRelocations.push({itemId:8});assert.doesNotThrow(()=>guard.validate());
  store.info.airbaseRelocations.push({itemId:7});assert.doesNotThrow(()=>guard.validate());
  store.info.airbaseRelocations.push({itemId:99});assert.throws(()=>guard.validate(),{code:'LAND_BASE_RECOVERY_STATE'});
});
