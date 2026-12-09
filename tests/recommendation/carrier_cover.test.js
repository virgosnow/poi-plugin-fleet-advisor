'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {carrierCoverLoadouts}=require('../../src/recommendation/loadout/carrier_cover');
const {fillCarrierEmptySlots}=require('../../src/recommendation/loadout/carrier_empty_slots');

function setup(){
  const store=fixture();
  const scheme={fleet:1,ships:[]};
  for(const [id,stype,slots] of [[1,11,[101,103,104,105]],[2,18,[102,106,107,108]],[3,6,[121,122,123,124]]]){
    const size=[34,21,12,9];
    store.const.$shipTypes[stype]={api_equip_type:Object.fromEntries([2,6,7,8,10,12,45].map(type=>[type,1]))};
    Object.assign(store.const.$ships[id],{api_stype:stype,api_maxeq:size,api_slot_num:4});
    Object.assign(store.info.ships[id],{api_slot:slots.slice(),api_onslot:size});
    scheme.ships.push({id,slots:slots.slice(),ex:-1});
  }
  for(const [id,type] of [[101,8],[102,8],[103,7],[104,7],[105,6],[106,7],[107,7],[108,6],
    [109,6],[110,6],[111,6],[112,6],[113,6],[121,2],[122,2],[123,10],[124,12],[125,45]]){
    store.info.equips[id]={api_slotitem_id:id,api_level:0,api_alv:7};
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,type],api_tyku:id===113?20:8};
  }
  store.planningUnavailableEquipmentIds=[113];
  return {store,scheme,inventory:availableEquipment(store)};
}
test('two carriers each retain one strike slot with six distinct available fighters and optional cruiser cover',()=>{
  const {store,scheme,inventory}=setup(),before=structuredClone(scheme);
  const [deck,water]=carrierCoverLoadouts(store,scheme,inventory);
  assert.deepEqual(scheme,before);
  for(const fit of [deck,water]){
    const all=fit.ships.flatMap(sh=>sh.slots);
    assert.equal(new Set(all).size,all.length);
    assert(!all.includes(113));
    for(const ship of fit.ships.slice(0,2))assert.deepEqual(ship.slots.map(id=>store.const.$equips[id].api_type[2]),[8,6,6,6]);
  }
  assert.deepEqual(deck.ships[2].slots,before.ships[2].slots);
  assert.deepEqual(water.ships[2].slots,[121,122,123,125]);
});
test('held gear and insufficient or reserved planes limit cover alternatives',()=>{
  const {store,scheme,inventory}=setup();
  const fits=carrierCoverLoadouts(store,scheme,inventory,[{id:1,keep:{1:true}},{id:3,keep:{3:true}}]);
  assert.equal(fits.length,1);
  assert.equal(fits[0].ships[0].slots[1],103);
  assert.deepEqual(carrierCoverLoadouts(store,scheme,inventory,[{id:1,keep:{0:true,1:true}}]),[]);
  assert.deepEqual(carrierCoverLoadouts(store,scheme,inventory.filter(item=>item.id!==112)),[]);
});

test('a single light carrier can try fighter cover and keeps the equipment in its zero-capacity slot',()=>{
  const {store,scheme,inventory}=setup();scheme.ships.splice(1,1);
  store.const.$shipTypes[7]=store.const.$shipTypes[11];
  Object.assign(store.const.$ships[1],{api_stype:7,api_maxeq:[18,12,6,0]});
  const [deck]=carrierCoverLoadouts(store,scheme,inventory);
  assert.deepEqual(deck.ships[0].slots.slice(0,3).map(id=>store.const.$equips[id].api_type[2]),[8,6,6]);
  assert.equal(deck.ships[0].slots[3],scheme.ships[0].slots[3]);
});

test('an unlocked carrier gap is filled without replacing equipment, stealing occupied planes, or changing a locked empty slot',()=>{
  const {store,scheme,inventory}=setup();scheme.ships[0].slots[3]=-1;scheme.ships[1].slots[3]=-1;
  const before=structuredClone(scheme),result=fillCarrierEmptySlots(store,scheme,inventory,[{id:2,keep:{3:true}}]);
  assert(result);assert(result.ships[0].slots[3]>0);assert.equal(result.ships[1].slots[3],-1);
  assert.equal(store.const.$equips[store.info.equips[result.ships[0].slots[3]].api_slotitem_id].api_type[2],6);
  assert.deepEqual(result.ships[0].slots.slice(0,3),scheme.ships[0].slots.slice(0,3));
  const all=result.ships.flatMap(ship=>ship.slots).filter(id=>id>0);assert.equal(new Set(all).size,all.length);
  assert(!all.includes(113));assert.deepEqual(scheme,before);
  assert.equal(fillCarrierEmptySlots(store,scheme,[],[]),null);
  store.const.$ships[1].api_maxeq[3]=0;
  assert.equal(fillCarrierEmptySlots(store,scheme,inventory,[{id:2,keep:{3:true}}]),null);
});
