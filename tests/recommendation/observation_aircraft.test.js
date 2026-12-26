'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
const {observationAircraftGroups}=require('../../src/recommendation/loadout/observation_aircraft');

function setup(){
  const store=fixture();
  store.const.$shipTypes[10]={api_equip_type:{3:1,10:1,11:1,45:1}};
  Object.assign(store.const.$ships[1],{api_stype:10,api_slot_num:5,api_maxeq:[0,0,8,22,2]});
  Object.assign(store.info.ships[1],{api_slot:[101,102,103,104,105],api_onslot:[0,0,8,22,2]});
  for(const [id,type] of [[101,3],[102,3],[103,45],[104,45],[105,11],[106,10],[107,10]]){
    store.info.equips[id]={api_slotitem_id:id,api_level:0};
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,type],api_saku:id===106?8:5};
  }
  const scheme={fleet:1,ships:[{id:1,slots:[101,102,103,104,105],ex:-1}]};
  return {store,scheme,inventory:availableEquipment(store)};
}
test('compares both larger fighter slots and a recon replacement without changing unrelated equipment',()=>{
  const {store,scheme,inventory}=setup(),before=structuredClone(scheme);
  const groups=observationAircraftGroups(store,scheme,inventory);
  assert.equal(groups.length,1);
  assert.deepEqual(groups[0].candidates.map(c=>c.scheme.ships[0].slots),[
    [101,102,103,105,104],[101,102,105,104,103],[101,102,103,104,106]]);
  assert.deepEqual(scheme,before);
});
test('locked slots and borrowed or already allocated aircraft cannot be reused',()=>{
  const {store,scheme,inventory}=setup();
  assert.deepEqual(observationAircraftGroups(store,scheme,inventory,[{id:1,keep:{4:true}}]),[]);
  const locked=observationAircraftGroups(store,scheme,inventory,[{id:1,keep:{3:true}}])[0].candidates;
  assert.deepEqual(locked.map(c=>c.scheme.ships[0].slots),[[101,102,105,104,103],[101,102,103,104,106]]);
  inventory.find(i=>i.id===106).sourceShipId=7;inventory.find(i=>i.id===106).sourceFleetShip=true;
  const restricted=equipmentForFleet(inventory,scheme.ships,{borrowIdleShips:false,borrowFleetShips:false});
  assert.equal(observationAircraftGroups(store,scheme,restricted)[0].candidates.at(-1).scheme.ships[0].slots[4],107);
  const other={id:2,slots:[107,-1],ex:-1};scheme.ships.push(other);
  assert(observationAircraftGroups(store,scheme,restricted)[0].candidates.every(c=>c.scheme.ships[0].slots[4]!==107));
});

test('previously reviewed carriers of observation planes keep their gear reserved',()=>{
  const {store,scheme,inventory}=setup();
  assert.deepEqual(observationAircraftGroups(store,scheme,inventory,[],false,new Set([1])),[]);
  assert.deepEqual(observationAircraftGroups(store,scheme,inventory,[],false,new Set([2])),
    observationAircraftGroups(store,scheme,inventory));
});
