'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
const {balancedCoverLoadouts,carrierCoverLoadouts}=require('../../src/recommendation/loadout/carrier_cover');
const {projectShip,airPower}=require('../../src/domain/fleet/fleet_metrics');
const {carrierModes}=require('../../src/domain/combat/jet_aviation');

function setup(){
  const store=fixture(),scheme={fleet:1,ships:[]};
  function gear(id,type,aa=0,scout=0){
    store.info.equips[id]={api_slotitem_id:id,api_level:0,api_alv:7};
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,type],api_tyku:aa,api_saku:scout};
    return id;
  }
  function add(stype,slots,sizes=[32,24,18,4]){
    const id=scheme.ships.length+1;
    store.const.$shipTypes[stype]={api_equip_type:{6:1,7:1,8:1,9:1,12:1,35:1,56:1,57:1}};
    Object.assign(store.const.$ships[id],{api_stype:stype,api_maxeq:sizes,api_slot_num:slots.length});
    Object.assign(store.info.ships[id],{api_onslot:sizes,api_slot:slots.slice()});
    scheme.ships.push({id,slots,ex:-1});
  }
  const types=entry=>entry.slots.map(id=>store.const.$equips[id]?.api_type[2]);
  const air=fit=>airPower(store,fit.ships.map(e=>projectShip(store,e.id,e))).min;
  return {store,scheme,gear,add,types,air};
}

test('three decks share real fighters, preserving FBA, scouts, noncarriers and input data',()=>{
  const {store,scheme,gear,add,types,air}=setup();
  for(const [i,stype] of [11,7,18].entries()){
    const n=1000+i*10;
    add(stype,[gear(n,8,1,4),gear(n+1,7),gear(n+2,7),gear(n+3,6,8)]);
    gear(n+4,6,11);
  }
  add(3,[gear(1100,12,0,8),gear(1101,9,0,9)],[3,2]);
  gear(1102,6,21);store.planningUnavailableEquipmentIds=[1102];
  const inventory=availableEquipment(store),before=structuredClone({store,scheme,inventory});
  assert.deepEqual(carrierCoverLoadouts(store,scheme,inventory),[]);
  const fits=balancedCoverLoadouts(store,scheme,inventory);
  assert.deepEqual({store,scheme,inventory},before);
  assert(fits.length>0&&fits.length<=3);
  assert.equal(new Set(fits.map(f=>JSON.stringify(f))).size,fits.length);
  for(const fit of fits){
    assert(air(fit)>air(scheme));
    const ids=fit.ships.flatMap(e=>e.slots);
    assert.equal(new Set(ids).size,ids.length);assert(!ids.includes(1102));
    assert.deepEqual(fit.ships[3],scheme.ships[3]);
    for(const e of fit.ships.slice(0,3))assert(types(e).some(t=>[7,8].includes(t)));
  }
  for(const e of fits[0].ships.slice(0,3)){
    assert(carrierModes(types(e)).includes('FBA'));
    assert.equal(types(e).filter(t=>t===6).length,2);
  }
});

test('a small fighter can exchange places with a strike or a scout without spare stock',()=>{
  const {store,scheme,gear,add,types,air}=setup();
  add(11,[gear(1000,8),gear(1001,7),gear(1002,9,0,9),gear(1003,6,12)],[32,24,18,12]);
  const inventory=availableEquipment(store);
  for(const [free,locked] of [[1,2],[2,1]]){
    const held=[null,{id:1,keep:{0:true,[locked]:true}}];
    const fits=balancedCoverLoadouts(store,scheme,inventory,held);
    assert(fits.length);
    for(const fit of fits){
      const e=fit.ships[0];assert(air(fit)>air(scheme));
      assert.equal(e.slots[free],1003);assert.equal(e.slots[3],scheme.ships[0].slots[free]);
      assert.equal(e.slots[0],1000);assert.equal(e.slots[locked],scheme.ships[0].slots[locked]);
      assert(carrierModes(types(e)).includes('FBA'));
    }
  }
  assert.deepEqual(balancedCoverLoadouts(store,scheme,inventory,[{id:1,keep:{3:true}}]),[]);
});

test('scout-sensitive three-carrier fits trade a zero-search bomber without stranding a strike in three planes',()=>{
  const {store,scheme,gear,add,air,types}=setup();
  add(11,[gear(1000,7,1),gear(1001,8,2,4),gear(1002,8,1,4),gear(1003,8,0,3),gear(1004,6,12,3)],[20,20,44,12,3]);
  store.info.equips[1004].api_level=10;
  add(18,[gear(1010,57,6,3),gear(1011,7,3),gear(1012,8,1,2),gear(1013,6,12)],[34,21,12,9]);
  add(11,[gear(1020,8,1,5),gear(1021,7,1,4),gear(1022,8,1,4),gear(1023,6,16,1)],[40,36,21,15]);
  gear(1100,6,11);gear(1101,6,11);
  const fits=balancedCoverLoadouts(store,scheme,availableEquipment(store));
  assert(fits.length>0&&fits.length<=3);
  assert(fits.some(f=>f.ships.every(e=>carrierModes(types(e)).includes('FBA'))));
  for(const fit of fits){
    assert.equal(types(fit.ships[0])[4],6);
    assert(carrierModes(types(fit.ships[1])).includes('FBA'),'the automatic jet needs a legal cut-in');
  }
  const scoutFit=fits.find(f=>!f.ships[0].slots.includes(1000));
  assert(scoutFit);assert(air(scoutFit)>air(scheme)+50);
  for(const entry of scheme.ships)for(const id of entry.slots){
    if(store.const.$equips[id].api_saku>0)assert(scoutFit.ships[entry.id-1].slots.includes(id));
  }
});

test('a scout-preserving fit is available even when another choice offers more cover',()=>{
  const {store,scheme,gear,add}=setup();
  add(11,[gear(1000,8,1,4),gear(1001,7,0,6),gear(1002,7),gear(1003,9,0,10)]);
  gear(1100,6,11);
  const fits=balancedCoverLoadouts(store,scheme,availableEquipment(store));
  assert(fits.some(f=>f.ships[0].slots.join(',')==='1000,1001,1100,1003'));
  assert(fits.every(f=>f.ships[0].slots.includes(1003)));
});

test('borrowing and capacity limits, held empty slots and the last live strike are respected',()=>{
  const {store,scheme,gear,add}=setup();
  add(7,[gear(1000,8),gear(1001,35),gear(1002,7),-1],[18,12,0,6]);
  store.info.ships[8].api_slot=[gear(1100,6,13),-1];
  const held=[{id:1,keep:{3:true}}],inventory=availableEquipment(store);
  const local=equipmentForFleet(inventory,scheme.ships,{allowEquipmentBorrowing:false});
  assert.deepEqual(balancedCoverLoadouts(store,scheme,local,held),[]);
  const fits=balancedCoverLoadouts(store,scheme,inventory,held);
  assert.equal(fits.length,1);assert.deepEqual(fits[0].ships[0].slots,[1000,1100,1002,-1]);
  assert.deepEqual(balancedCoverLoadouts(store,scheme,inventory,[{id:1,keep:{1:true,3:true}}]),[]);
  store.const.$shipTypes[7].api_equip_type[6]=0;
  assert.deepEqual(balancedCoverLoadouts(store,scheme,inventory,held),[]);
});

test('the extra-cover trade cannot strip all three FBA decks even with ample stock',()=>{
  const {store,scheme,gear,add,types}=setup();
  for(const n of [1000,1010,1020]){
    add(11,[gear(n,8,0,5),gear(n+1,7),gear(n+2,6,12)],[30,24,3]);
    gear(n+3,6,11);
  }
  const fits=balancedCoverLoadouts(store,scheme,availableEquipment(store));
  assert.equal(fits.length,1);
  assert.equal(fits[0].ships.filter(e=>carrierModes(types(e)).includes('FBA')).length,1);
  assert(fits[0].ships.every(e=>types(e)[0]===8&&types(e)[2]===6));
});

test('manual refit stock omits reserved aircraft and expansions without losing their roles',()=>{
  const {store,scheme,gear,add,types}=setup();
  add(11,[gear(1000,8),gear(1001,7),gear(1002,7),gear(1003,6,8)]);
  const ex=gear(1004,35);scheme.ships[0].ex=ex;store.info.ships[1].api_slot_ex=ex;
  store.const.$exslotEquips=[35];
  gear(1100,6,11);gear(1101,6,10);
  const held=[{...scheme.ships[0],keep:{0:true,3:true,ex:true}}];
  const stock=availableEquipment(store).filter(item=>![1000,1003,ex].includes(item.id));
  const fits=balancedCoverLoadouts(store,scheme,stock,held);
  assert(fits.length);assert(carrierModes(types(fits[0].ships[0])).includes('FBA'));
  for(const {ships:[entry]} of fits){
    assert.equal(entry.slots[0],1000);assert.equal(entry.slots[3],1003);assert.equal(entry.ex,ex);
  }
});

test('both sides of a swap need permission; expansion items are never spare fighters',()=>{
  const {store,scheme,gear,add}=setup();
  add(11,[gear(1000,8),gear(1001,9),gear(1002,6,10)],[32,18,3]);
  const ex=gear(1100,6,16);
  store.const.$exslotEquips=[6];store.info.ships[1].api_slot_ex=ex;scheme.ships[0].ex=ex;
  const inventory=availableEquipment(store),held=[{id:1,keep:{0:true,ex:true}}];
  const fits=balancedCoverLoadouts(store,scheme,inventory,held);
  assert.equal(fits.length,1);assert.deepEqual(fits[0].ships[0],{id:1,slots:[1000,1002,1001],ex});
  store.selectorTables={...require('../../data/equipment_rules.json'),slotExclusions:[{shipMstIds:[1],slot:2,exclude:[9]}]};
  assert.deepEqual(balancedCoverLoadouts(store,scheme,inventory,held),[]);
});
