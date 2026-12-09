'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
const {fillFinalistEmptySlots}=require('../../src/recommendation/loadout/finalist_empty_slots');

function setup(){
  const store=fixture();
  for(const [id,stype,slots] of [[1,9,[101,-1,-1]],[2,2,[102,-1,-1]],[3,13,[103,-1,-1]]]){
    Object.assign(store.const.$ships[id],{api_stype:stype,api_slot_num:3,api_maxeq:[0,0,0]});
    Object.assign(store.info.ships[id],{api_slot:slots.slice(),api_onslot:[0,0,0],api_slot_ex:0});
    store.const.$shipTypes[stype]={api_equip_type:Object.fromEntries([1,3,5,12,13,51].map(t=>[t,1]))};
  }
  for(const [id,type] of [[101,3],[102,1],[103,5],[104,3],[105,1],[106,5],[107,12],[108,13]]){
    store.info.equips[id]={api_slotitem_id:id,api_level:0};
    store.const.$equips[id]={api_id:id,api_name:'test',api_type:[0,0,type,type],api_houg:5,api_raig:5,api_houm:3};
  }
  const scheme={fleet:1,ships:[1,2,3].map(id=>({id,slots:store.info.ships[id].api_slot.slice(),ex:-1}))};
  return {store,scheme,inventory:availableEquipment(store)};
}

test('finalists fill battleship, destroyer and submarine gaps using combat fitting without moving existing gear',()=>{
  const {store,scheme,inventory}=setup(),before=structuredClone(scheme);
  const result=fillFinalistEmptySlots(store,scheme,inventory,{area:'6-5'});
  assert(result);
  for(const [i,entry] of result.ships.entries()){
    assert.equal(entry.slots[0],before.ships[i].slots[0]);
    assert(entry.slots[1]>0,`ship ${entry.id} still has an avoidable gap`);
    assert.equal(entry.ex,-1);
  }
  const ids=result.ships.flatMap(entry=>entry.slots).filter(id=>id>0);
  assert.equal(new Set(ids).size,ids.length);
  assert.deepEqual(scheme,before);
});

test('held empty slots, borrowing restrictions and per-ship fallback remain respected',()=>{
  const {store,scheme,inventory}=setup();
  const held=[{id:1,keep:{1:true,2:true}},{id:3,keep:{2:true}}];
  const fit=fillFinalistEmptySlots(store,scheme,inventory,{area:'6-5',heldSlots:held,shipId:3});
  assert(fit);assert.deepEqual(fit.ships[0],scheme.ships[0]);assert.deepEqual(fit.ships[1],scheme.ships[1]);
  assert(fit.ships[2].slots[1]>0);assert.equal(fit.ships[2].slots[2],-1);
  const noSpare=inventory.filter(item=>item.id<=103);
  assert.equal(fillFinalistEmptySlots(store,scheme,noSpare,{area:'6-5'}),null);
  const other=inventory.find(item=>item.id===106);other.sourceShipId=7;other.sourceFleetShip=true;
  const scoped=equipmentForFleet(inventory,scheme.ships,{borrowIdleShips:false,borrowFleetShips:false});
  assert(!scoped.some(item=>item.id===106));
  const restricted=fillFinalistEmptySlots(store,scheme,scoped,{area:'6-5',shipId:3});
  assert(!restricted||restricted.ships[2].slots[1]!==106);
});
