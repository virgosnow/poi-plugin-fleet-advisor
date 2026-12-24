'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {surfaceCoverFits}=require('../../src/recommendation/loadout/surface_cover_fits');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
const {canEquip}=require('../../src/domain/fleet/equipment_rules');
const {airPower,projectShip}=require('../../src/domain/fleet/fleet_metrics');
const {surfaceModes}=require('../../src/domain/combat/night_cutin');

function setup(heavy=false){
  const store=fixture(),scheme={fleet:1,ships:[]};
  function gear(id,type,stats={},rank=0,master=id){
    store.const.$equips[master]={api_id:master,api_type:[0,0,type,type],...stats};
    store.info.equips[id]={api_id:id,api_slotitem_id:master,api_level:0,api_alv:rank};return id;
  }
  function add(stype,slots,sizes,ex=0){
    const id=scheme.ships.length+1;
    store.const.$shipTypes[stype]={api_equip_type:{2:1,4:1,10:1,11:1,19:1,22:1,39:1,45:1,54:1}};
    Object.assign(store.const.$ships[id],{api_stype:stype,api_maxeq:sizes,api_slot_num:slots.length});
    Object.assign(store.info.ships[id],{api_slot:slots.slice(),api_onslot:sizes.slice(),api_slot_ex:ex});
    scheme.ships.push({id,slots,ex:ex||-1});
  }
  store.const.$exslotEquips=[39,54];
  for(const id of [1001,1002,1003,1004])gear(id,2,{api_houg:8});
  for(const id of [1011,1012])gear(id,22,{api_name:'甲標的',api_raig:12});
  for(const id of [1021,1022])gear(id,11,{api_tyku:3},7);
  for(const id of [1031,1032])gear(id,39);
  for(const id of [1041,1042]){
    gear(id,4,{api_houg:2});store.const.$exslotEquipShips[id]={api_stypes:{3:1,6:1}};
  }
  gear(1043,4,{api_houg:12}); // stronger, not legal in expansion
  gear(1051,10,{api_saku:8});gear(1052,10,{api_saku:5});gear(1053,10,{api_saku:20,api_type:[0,0,10,50]});
  gear(1060,45,{api_tyku:10},0);
  gear(1061,45,{api_tyku:5},7);store.info.equips[1061].api_level=10;
  for(const id of [1062,1063,1064,1065])gear(id,45,{api_tyku:4},7,1062);
  add(9,[gear(1100,2),gear(1101,2),gear(1102,10)],[3,3,3]);
  add(8,[gear(1110,2),gear(1111,2),gear(1112,11)],[4,4,4]);
  add(3,heavy?[1001,1011,1061,1062]:[1011,1001,1002,1021],[1,1,2,2],1031);
  add(6,heavy?[1063,1003,1064,1065]:[1012,1003,1022,1004],[2,2,7,3],1032);
  add(2,[gear(1120,2),gear(1121,2)],[0,0]);add(2,[gear(1130,2),gear(1131,2)],[0,0]);
  const type=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type[2];
  const count=(fit,t)=>fit.ships.flatMap(e=>e.slots).filter(id=>type(id)===t).length;
  const doubles=fit=>fit.ships.slice(2,4).filter(e=>surfaceModes(projectShip(store,e.id,e)).some(m=>m.id==='doubleAttack')).length;
  const risk={slots:[{shipId:3,slot:3,type:11,risk:.5},{shipId:4,slot:2,type:11,risk:.1}]};
  const run=(holds=[],stock=availableEquipment(store))=>surfaceCoverFits(store,scheme,stock,holds,risk);
  return {store,scheme,gear,count,doubles,run,risk};
}

for(const heavy of [false,true])test(`surface cover restores spotting and double attacks from ${heavy?'five fighters':'two bombers'}`,()=>{
  const {store,scheme,count,doubles,run,risk}=setup(heavy),stock=availableEquipment(store);
  const before=structuredClone({store,scheme,stock,risk}),fits=run([],stock);
  assert.deepEqual({store,scheme,stock,risk},before);
  assert(fits.length<=15);assert.equal(new Set(fits.map(f=>JSON.stringify(f))).size,fits.length);
  assert.deepEqual(new Set(fits.map(f=>count(f,45))),new Set([1,2,3,4,5]));
  for(const fit of fits){
    assert.deepEqual(fit.ships.map(e=>e.id),scheme.ships.map(e=>e.id));
    for(const i of [0,1,4,5])assert.deepEqual(fit.ships[i],scheme.ships[i]);
    const ids=fit.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0);
    assert.equal(ids.length,new Set(ids).size);assert(!ids.includes(1053));
    for(const e of fit.ships)for(const [k,id] of [...e.slots.entries(),['ex',e.ex]])if(id>0)assert(canEquip(store,e.id,id,k));
  }
  const fit=fits.find(f=>count(f,45)===2&&count(f,22)===2&&doubles(f)===2&&f.ships[2].slots[3]===1051&&f.ships[3].slots[2]===1061);
  assert(fit);const [light,aviation]=fit.ships.slice(2,4);
  assert.equal(light.ex,1031);assert.equal(aviation.slots[0],1012);assert.equal(aviation.slots[1],1003);
  assert([1062,1063,1064,1065].includes(aviation.slots[3]));assert([1041,1042].includes(aviation.ex));
  assert.equal(airPower(store,[projectShip(store,aviation.id,aviation)]).min,75);
  assert(fits.some(f=>count(f,45)===3&&count(f,22)===2&&doubles(f)===2&&
    f.ships[2].slots.some(id=>[1051,1052].includes(id))&&[1041,1042].includes(f.ships[2].ex)),'a scout and a fighter alongside the gun pair');
  assert(fits.some(f=>count(f,45)===5&&count(f,22)===1&&doubles(f)===2));
  assert(fits.some(f=>count(f,45)===5&&count(f,22)===2&&doubles(f)===1));
});

test('scoped inventory, held fighters, empty slots, closed and locked expansions are respected',()=>{
  const {store,scheme,run,count}=setup(true);
  store.info.ships[8].api_slot=[1060,1012];
  store.info.ships[3].api_slot_ex=0;scheme.ships[2].ex=-1;
  scheme.ships[2].slots[3]=-1;
  const holds=[null,{id:3,keep:{2:true,3:true}},{id:4,keep:{ex:true}}];
  const stock=equipmentForFleet(availableEquipment(store),scheme.ships,{allowEquipmentBorrowing:false}).filter(i=>i.id!==1061);
  const before=structuredClone(holds),fits=run(holds,stock);assert(fits.length);
  for(const fit of fits){
    assert.deepEqual(fit.ships[2].slots.slice(2),[1061,-1]);assert.equal(fit.ships[2].ex,-1);
    assert.equal(fit.ships[3].ex,1032);assert(!fit.ships.some(e=>e.slots.includes(1012)));
    assert(count(fit,22)<=1);
  }
  assert.deepEqual(holds,before);
  assert.deepEqual(run(holds,stock.filter(i=>i.id!==1001)),[]);
});

test('a fighter displacing the improved main gun moves it to the retained gun slot, unless held',()=>{
  const {store,run,count,doubles}=setup();
  Object.assign(store.info.equips[1004],{api_slotitem_id:1003,api_level:2});
  const hybrid=f=>count(f,45)===2&&count(f,22)===2&&doubles(f)===2&&f.ships[3].slots[2]===1061&&f.ships[3].ex!==1032;
  assert.equal(run().find(hybrid)?.ships[3].slots[1],1004);
  assert.equal(run([{id:4,keep:{1:true}}]).find(hybrid)?.ships[3].slots[1],1003);
});

test('a shared fighter is reserved for the only hull that cannot use the other copy',()=>{
  const {store,run,count}=setup();
  store.const.$equipShip[3]={api_equip_type:{2:null,11:null,22:null,39:null,45:[1061]}};
  store.planningUnavailableEquipmentIds=[1060,1063,1064,1065];
  const fits=run([{id:3,keep:{0:true,1:true,2:true}},{id:4,keep:{0:true,1:true,3:true}}]);
  const fit=fits.find(f=>count(f,45)===2);
  assert.equal(fit?.ships[2].slots[3],1061);assert.equal(fit.ships[3].slots[2],1062);
});

test('a second main gun shortage can use two distinct expansion secondaries',()=>{
  const {store,run,count,doubles}=setup(true);
  store.planningUnavailableEquipmentIds=[1002,1004];
  const fits=run();
  assert(fits.some(f=>count(f,45)===2&&count(f,22)===2&&doubles(f)===2&&f.ships[2].slots.some(id=>[1051,1052].includes(id))&&
    new Set(f.ships.slice(2,4).map(e=>e.ex)).size===2));
});

test('night scouts, smoke and propulsion stay fixed, and a zero-capacity slot cannot host a fighter',()=>{
  const {store,scheme,gear,run}=setup();
  const light=scheme.ships[2];light.slots[3]=1053;light.slots[2]=gear(1091,19,{},0,87);light.ex=gear(1092,54,{},0,527);
  light.slots[1]=gear(1093,11,{api_type:[0,0,11,51]});
  store.const.$ships[4].api_maxeq[3]=0;store.info.ships[4].api_onslot[3]=0;
  const fits=run();assert(fits.length);
  for(const fit of fits){
    assert.deepEqual(fit.ships[2].slots.slice(1),[1093,1091,1053]);assert.equal(fit.ships[2].ex,1092);
    assert(!(fit.ships[3].slots[3]>=1060&&fit.ships[3].slots[3]<=1065));
  }
  store.const.$shipTypes[3].api_equip_type[45]=0;store.const.$shipTypes[6].api_equip_type[45]=0;
  assert.deepEqual(run(),[]);
});
