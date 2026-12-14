'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const {fleetFits,choosePlanSteps}=require('../../src/recommendation/boss_victory');
const {hasRedundantCargo}=require('../../src/recommendation/loadout/boss_fitting');

function fixture(){
  const store=require('../helpers/workbench_fixture')();
  for(const [id,type,name] of [[75,30,'ドラム缶(輸送用)'],[68,24,'大発動艇'],[166,24,'特大発動艇'],
    [11,2,'主砲'],[12,2,'主砲'],[13,22,'甲標的'],[14,12,'電探'],[15,5,'魚雷'],[16,39,'水雷戦隊熟練見張員']]){
    store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,type]};
    store.info.equips[id]={api_slotitem_id:id};
  }
  for(const id of [1,2]){
    Object.assign(store.const.$ships[id],{api_slot_num:3,api_maxeq:[0,0,0]});
    Object.assign(store.info.ships[id],{api_slot:[75,12,13],api_onslot:[0,0,0]});
  }
  store.info.fleets[0].api_ship[0]=1;
  return store;
}
const lower={nodes:['C','E','K']};
const schemeOf=(slots,id=1)=>({fleet:1,ships:[{id,slots,ex:-1}]});
const route={area:'2-2',ships:[{instanceId:1,stype:3,name:'由良改二',drumEquipped:true}]};

test('2-2 Boss comparison cannot restore an idle drum from the equipped fleet or a single slot',()=>{
  const store=fixture(),winner={scheme:schemeOf([11,12,13])};
  const alternatives=check=>[...fleetFits(store,{fleet:1},[],{},winner,[],check)];
  const restored=alternatives(()=>true).filter(f=>f.scheme.ships[0].slots[0]===75);
  assert.deepEqual(restored.map(f=>f.name),['equipped','search-single-slot']);
  const eligible=scheme=>!hasRedundantCargo(store,{scheme,route},lower);
  assert.ok(eligible(winner.scheme));
  assert.deepEqual(alternatives(eligible),[]);
  assert.deepEqual(store.info.ships[1].api_slot,[75,12,13]);
});

test('keep required carriers on the 2-5 B branch, without crediting a third carrier or a duplicate drum',()=>{
  const store=fixture(),option={nodes:['B']};
  const row={scheme:schemeOf([75,12,13]),route:{area:'2-5',ships:[1,2,3].map(id=>
    ({instanceId:id,stype:5,drumEquipped:id!==3,name:'CA'+id}))}};
  assert.equal(hasRedundantCargo(store,row,option),false);
  assert.equal(row.route.ships[0].drumEquipped,true);
  row.route.ships[2].drumEquipped=true;
  assert.equal(hasRedundantCargo(store,row,option),true);
  row.route.ships[2].drumEquipped=false;
  store.info.equips[76]={api_slotitem_id:75};
  assert.equal(hasRedundantCargo(store,{...row,scheme:schemeOf([75,76,13])},option),true);
});

test('respect slot holds, actual quest requirements, night attacks and landing craft for installations',()=>{
  const store=fixture(),row={scheme:schemeOf([75,12,13]),route};
  assert.equal(hasRedundantCargo(store,row,lower,[{id:1,keep:{0:true}}]),false);
  assert.equal(hasRedundantCargo(store,row,lower,[],s=>s.ships[0].slots.includes(75)),false);
  assert.equal(hasRedundantCargo(store,row,lower,[],()=>true),true);
  assert.equal(row.scheme.ships[0].slots[0],75);
  assert.equal(hasRedundantCargo(store,{route,scheme:schemeOf([75,15,16],2)},lower),false);
  assert.equal(hasRedundantCargo(store,{route,scheme:schemeOf([166,12,13])},lower),false);
  const barge={route,scheme:schemeOf([68,12,13])};
  assert.equal(hasRedundantCargo(store,barge,lower),true);
  const profile={examples:[lower.nodes],mapPreview:{nodes:[{id:'K',kind:'battle',enemies:[{name:'砲台小鬼'}]}]}};
  assert.equal(hasRedundantCargo(store,{...barge,profile},lower),false);
});

test('one marginal arrival per 2048 cannot trade away a night double or opening attack',t=>{
  t.mock.method(plans,'fleetPaths',()=>[lower.nodes]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const store=fixture(),scores={openingTorpedoCount:1,strengthProxy:100,neededAswShips:1,openingAswCount:1};
  const fit=(name,slots,extra)=>({name,row:{scheme:schemeOf(slots),route:{probability:1},scores:{...scores,...extra}}});
  function compare(slots,extra={},wins=0,arrivals=1,zero=false){
    const candidates=[fit('search',[11,12,13]),fit('refit',slots,extra)];
    const steps=choosePlanSteps(store,lower,candidates,null,{rank:'S',destination:'K'},{batches:32});
    const batch=steps.next().value;
    assert.equal(batch.items.length,64);
    const result=steps.next(batch.items.map(([index],i)=>{
      const count=i%32===0?48:64,changed=index===1&&i%32===0;
      return {wins:(zero?0:count)+(changed?wins:0),arrivals:count+(changed?arrivals:0)};
    }));
    assert.equal(result.done,true);
    assert.equal(result.value.questPlan.samples,2048);
    return result.value.questPlan.name;
  }
  assert.equal(compare([14,12,13],{strengthProxy:110}),'search');
  assert.equal(compare([11,12,14],{openingTorpedoCount:0}),'search');
  assert.equal(compare([12,11,13],{openingAswCount:0}),'search');
  assert.equal(compare([12,11,13],{strengthProxy:99},1),'search');
  assert.equal(compare([12,11,13],{strengthProxy:101}),'refit');
  assert.equal(compare([14,12,13],{},2,2),'refit');
  assert.equal(compare([14,12,13],{},0,2),'refit');
  assert.equal(compare([14,12,13],{},1,1,true),'refit');
});
