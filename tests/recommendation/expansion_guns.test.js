'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {expansionGunFits}=require('../../src/recommendation/loadout/expansion_guns');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
const {canEquip}=require('../../src/domain/fleet/equipment_rules');
const {projectShip}=require('../../src/domain/fleet/fleet_metrics');
const {surfaceModes}=require('../../src/domain/combat/night_cutin');
const spotting=require('../../src/domain/combat/day_spotting');
const {createContext}=require('../../src/domain/combat/carrier_cutin');

function setup(slots=[1001,1010,1022,1045],stype=3){
  const store=fixture(),entry={id:1,slots,ex:1039},scheme={fleet:1,ships:[entry]};
  function gear(id,t,stats={},level=0,mid=id){
    store.const.$equips[mid]={api_id:mid,api_type:[0,0,t,t],...stats};
    store.info.equips[id]={api_id:id,api_slotitem_id:mid,api_level:level};return id;
  }
  Object.assign(store.const.$ships[1],{api_name:'矢矧改二乙',api_ctype:41,api_stype:stype,api_slot_num:4,api_maxeq:[1,3,2,2]});
  Object.assign(store.info.ships[1],{api_slot:slots.slice(),api_onslot:[1,3,2,2],api_slot_ex:1039});
  store.const.$shipTypes[stype]={api_equip_type:{1:1,2:1,4:1,5:1,10:1,11:1,12:1,19:1,21:1,22:1,39:1,45:1,54:1}};
  store.const.$exslotEquips=[21,39,54];
  gear(1001,2,{api_houg:9});gear(1002,2,{api_houg:5});gear(1004,4,{api_houg:2});gear(1005,4,{api_houg:30});
  store.const.$exslotEquipShips[1004]={api_stypes:{3:1,6:1}};
  gear(1010,10,{api_saku:9});gear(1011,10,{api_saku:5,api_type:[0,0,10,50]});
  gear(1022,22,{api_name:'甲標的 甲型',api_raig:12});gear(1039,39);gear(1045,45,{api_tyku:7});
  const high={api_type:[0,0,1,16],api_houg:3};
  gear(1050,1,high,6);gear(1051,1,high,7,1050);
  store.const.$exslotEquipShips[1050]={api_ctypes:{41:1},api_req_level:7};
  gear(1052,1,{api_name:'10cm連装高角砲改',api_houg:99});
  store.const.$exslotEquipShips[1052]={api_ship_ids:{1:1}};
  const run=(holds=[],stock=availableEquipment(store))=>expansionGunFits(store,scheme,stock,holds);
  return {store,scheme,entry,gear,run};
}

function verify(store,fit){
  const all=fit.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0);
  assert.equal(new Set(all).size,all.length);
  const e=fit.ships[0],target=projectShip(store,e.id,e);
  for(const [k,id] of [...e.slots.entries(),['ex',e.ex]])if(id>0)assert(canEquip(store,e.id,id,k));
  assert.deepEqual(surfaceModes(target).map(m=>m.id),['doubleAttack']);
  assert(spotting.hasSpottingGuns(store,e));
  return spotting.read(target,store,true,createContext(store,[target])).attacks.map(m=>m.id);
}

test('a single main gains night doubles and actual day main-secondary CI or double-main observation',()=>{
  const {store,scheme,entry,run}=setup(),stock=availableEquipment(store);
  const before=structuredClone({store,scheme,stock}),fits=run([],stock);
  assert.deepEqual({store,scheme,stock},before);
  assert.deepEqual(new Set(fits.map(f=>f.ships[0].ex)),new Set([1004,1051]));
  for(const fit of fits){
    assert.deepEqual(fit.ships[0].slots,entry.slots);
    assert.deepEqual(verify(store,fit),[fit.ships[0].ex===1004?'mainSecondary':'doubleAttack']);
  }
  store.info.equips[1051].api_level=6;
  assert.deepEqual(run().map(f=>f.ships[0].ex),[1004]);
  store.const.$ships[1].api_ctype=42;store.info.equips[1051].api_level=10;
  delete store.const.$exslotEquipShips[1004];assert.deepEqual(run(),[]);
});

test('both expansion roles enter the ordinary and quest Boss review with the incumbent seeds',t=>{
  const {store,scheme}=setup();
  const plans=require('../../src/domain/routes/route_plans');
  const {expansionFits}=require('../../src/recommendation/loadout/boss_continuity');
  const {choosePlan}=require('../../src/recommendation/boss_victory');
  const option={key:'surface',nodes:['Q']};
  t.mock.method(plans,'fleetPaths',()=>[option.nodes]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const fit=({name,scheme})=>({name,row:{scheme,route:{area:'5-3',probability:1},profile:{counts:{surface:{maximum:1}}},
    scores:{rank:1,openingTorpedoCount:1,airRankingTier:3,airGoalTier:3,strengthProxy:10}}});
  const inventory=availableEquipment(store),base=fit({name:'base',scheme});
  const gunFits=best=>expansionFits(store,best.row,{inventory,option,fit});
  for(const [rank,expected] of [['S',1004],['A',1051]]){
    const seen=new Map();
    const assess=({report,samples,seed})=>{
      const ex=report.scheme.ships[0].ex;
      if(!seen.has(ex))seen.set(ex,[]);seen.get(ex).push(seed);
      return {diagnostics:{journeys:{samples},target:{id:'Q',visits:55,sVictories:ex===1004?35:29,aOrBetter:ex===1051?48:43}}};
    };
    const result=choosePlan(store,option,[base],null,{rank,destination:'Q'},{assess,gunFits,batches:32});
    assert.equal(result.scheme.ships[0].ex,expected);
    assert.equal(seen.size,3);assert.deepEqual(seen.get(1004),seen.get(1039));assert.deepEqual(seen.get(1051),seen.get(1039));
  }
});

test('two mains release only one gun for a live day/night scout, fighter or opening torpedo',()=>{
  const {store,entry,run}=setup([1001,1002,1022,1045],6);
  store.const.$ships[1].api_name='航巡';store.const.$ships[1].api_maxeq[0]=0;
  const fits=run();assert(fits.length<=6);
  for(const id of [1010,1011])for(const ex of [1004,1051]){
    const fit=fits.find(f=>f.ships[0].ex===ex&&f.ships[0].slots[1]===id);assert(fit);
    assert.deepEqual(fit.ships[0].slots,[1001,id,1022,1045]);
    assert.deepEqual(verify(store,fit),[ex===1004?'mainSecondary':'doubleAttack']);
  }
  entry.slots=[1001,1002,1010,1045];
  const utility=run();
  for(const id of [1022,1011])assert(utility.some(f=>f.ships[0].slots.includes(id)));
  for(const f of utility){verify(store,f);assert.deepEqual(f.ships[0].slots.slice(2),[1010,1045]);}
  entry.slots=[1001,1002,1010,1022];assert(run().some(f=>f.ships[0].slots[1]===1045));
});

test('only one hull changes per distinct bounded candidate, preserving order, cargo and the stronger gun',()=>{
  const {store,scheme,gear,run}=setup([1001,1002,1101,1102]);
  gear(1101,54);gear(1102,54);store.const.$equips[1002].api_houg=9;store.info.equips[1002].api_level=10;
  Object.assign(store.const.$ships[2],{api_stype:3,api_ctype:41,api_slot_num:2,api_maxeq:[1,1]});
  store.info.ships[2].api_slot_ex=-1;
  scheme.ships.push({id:2,slots:[gear(1111,2),gear(1112,10)],ex:-1});
  const fits=run();assert(fits.length>1&&fits.length<=6);
  assert.equal(new Set(fits.map(f=>JSON.stringify(f))).size,fits.length);
  assert(fits.some(f=>f.ships[1].ex===1004));
  assert(fits.some(f=>f.ships[0].slots[0]===1011));
  for(const fit of fits){
    assert.deepEqual(fit.ships.map(e=>e.id),[1,2]);
    assert.equal(fit.ships.filter(e=>e.ex===1004||e.ex===1051).length,1);
    assert.deepEqual(fit.ships[0].slots.slice(2),[1101,1102]);
    if(fit.ships[0].slots.includes(1011))assert.equal(fit.ships[0].slots[1],1002);
  }
});

test('an eligible main already in a normal slot can move to expansion, but cannot be copied or unlocked',()=>{
  const {store,entry,run}=setup([1001,1051,1022,1045]);
  delete store.const.$exslotEquipShips[1004];
  const holds=[null,{id:1,keep:{0:true,2:true,3:true}}],before=structuredClone(holds);
  const fits=run(holds);assert(fits.length);assert.deepEqual(holds,before);
  for(const f of fits){assert.equal(f.ships[0].ex,1051);assert.equal(f.ships[0].slots[0],1001);verify(store,f);}
  assert.deepEqual(run([{id:1,keep:{1:true}}]),[]);
  assert.deepEqual(run([{id:1,keep:{ex:true}}]),[]);
  entry.ex=-1;assert.deepEqual(run([{id:1,keep:{ex:true}}]),[]);
  store.info.ships[1].api_slot_ex=0;assert.deepEqual(run(),[]);
});

test('borrowing, occupied instances, missing eligibility and protected expansion gear block proposals',()=>{
  const {store,scheme,entry,gear,run}=setup();
  store.info.ships[8].api_slot=[1004,1051];
  const scoped=equipmentForFleet(availableEquipment(store),scheme.ships,{allowEquipmentBorrowing:false});
  assert.deepEqual(run([],scoped),[]);assert(run().length);
  scheme.ships.push({id:8,slots:[1004,1051],ex:-1});assert.deepEqual(run(),[]);scheme.ships.pop();
  for(const ex of [gear(1060,54),gear(1061,21,{api_name:'12cm30連装噴進砲改二'}),gear(1062,12)]){
    entry.ex=ex;assert.deepEqual(run(),[]);
  }
  entry.ex=-1;delete store.const.$exslotEquipLimits;assert.deepEqual(run(),[]);
});

test('no third gun, torpedo cut-in loss, zero-slot observation, or sacrifice of AP, night Zuiun and AA combos',()=>{
  const {store,entry,gear,run}=setup([1001,1002,1022,1045]);
  store.const.$ships[1].api_maxeq=[0,0,2,2];assert.deepEqual(run(),[]);
  entry.slots=[1001,1010,gear(1060,5),1045];assert.deepEqual(run(),[]);
  entry.slots=[1001,1004,1010,1022];assert.deepEqual(run(),[]);
  store.const.$ships[1].api_maxeq=[1,3,2,2];
  for(const extra of [gear(1061,19),gear(1062,11,{api_name:'試製 夜間瑞雲(攻撃装備)'})]){
    entry.slots=[1001,1002,1010,extra];const fits=run();assert(fits.length);
    for(const f of fits){assert.equal(f.ships[0].ex,1051);verify(store,f);}
  }
  for(const id of [1001,1002])Object.assign(store.const.$equips[id],{api_type:[0,0,1,16],api_tyku:10});
  entry.slots=[1001,1002,1010,gear(1063,12,{api_tyku:6})];assert.deepEqual(run(),[]);
});
