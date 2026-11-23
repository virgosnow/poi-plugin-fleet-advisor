'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const policy=require('../../src/recommendation/dual_target_farming');
const {recommendedOptions}=require('../../src/domain/routes/route_plans');
const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');
const {recommendNormalFleet}=require('../../src/recommendation/normal');

const reading=(cost,overrides={})=>({cost,rawRank:100,airTier:2,combat:{samples:32,completed:32,severe:1,
  carrier:1,transport:1,...overrides}});
test('2-1 compares both targets and route safety before repeat-sortie costs',()=>{
  const strong=reading(250),light=reading(100,{carrier:31/32,transport:31/32}),
    missedCarrier=reading(20,{carrier:20/32}),missedTransport=reading(10,{transport:20/32}),
    retreat=reading(5,{completed:20}),damage=reading(4,{severe:12});
  const chosen=policy.choose([strong,light,missedCarrier,missedTransport,retreat,damage]);
  assert.equal(chosen[0],light);assert(!chosen.includes(missedCarrier));assert(!chosen.includes(missedTransport));
  assert(!chosen.includes(retreat));assert(!chosen.includes(damage));
  assert.equal(policy.choose([strong,{...light,combat:null}]),null,'unknown combat must not be treated as safe');
  assert(!policy.choose([strong,{...light,airTier:1}]).some(row=>row.airTier===1),'do not downgrade the air goal');
});
test('2-1 cost uses two combats, aircraft exposure and repair burden, without 2-2 fuel recovery',()=>{
  const store=fixture(),option=recommendedOptions('2-1','A').find(row=>row.id==='2-1-dual-carriers');
  store.const.$ships[1].api_fuel_max=100;store.const.$ships[1].api_bull_max=90;
  const route={area:'2-1',airControl:{fleetAirPower:{status:'range',slots:[]}}};
  const scheme={fleet:1,ships:[{id:1,slots:[-1,-1],ex:-1}]};
  const result=policy.cost(store,scheme,route,option,{});
  assert(Math.abs(result.supply.fuel-40)<1e-8);assert(Math.abs(result.supply.ammo-36)<1e-8);
  assert.equal(result.repair,46);assert.equal(result.aircraftLoss,0);
  assert.equal(policy.applies({id:'2-2-transport-carriers'}),false);
  assert.deepEqual(policy.templates(option).map(row=>row.length),[3,4,5,6,4,5,6]);
});
function fleetFixture(){
  const store=fixture(),types=[11,11,18,7,7,7,13,14];
  for(const [i,stype] of types.entries()){
    const id=i+1,ship=store.info.ships[id],master=store.const.$ships[id];
    Object.assign(master,{api_stype:stype,api_ctype:100+id,api_aftershipid:'0',api_fuel_max:stype===7?35:stype>=13&&stype<=14?10:100,
      api_bull_max:stype===7?35:stype>=13&&stype<=14?10:100,api_maxeq:stype===7?[18,12]:stype>=13&&stype<=14?[0,0]:[36,24]});
    Object.assign(ship,{api_fuel:master.api_fuel_max,api_bull:master.api_bull_max,api_karyoku:stype===7?[40,40]:[80,80]});
    store.const.$shipTypes[stype]={api_equip_type:{1:1,5:1,6:1,8:1}};
  }
  store.const.$equips[501]={api_id:501,api_name:'艦上攻撃機',api_type:[0,0,8,8],api_raig:8,api_tyku:1};
  for(let id=101;id<125;id++)store.info.equips[id]={api_id:id,api_slotitem_id:501,api_level:0,api_alv:7};
  return store;
}
test('2-1 dual route searches economical carrier shapes and respects a fixed flagship',()=>{
  const store=fleetFixture(),before=JSON.stringify(store),previous=policy.combatReference;
  // The small fixture lacks live enemy masters; isolate the selection gate.
  policy.combatReference=()=>({samples:32,completed:32,severe:0,carrier:1,transport:1});
  try{
    const args={area:'2-1',target:'A',routeKey:'guide:2-1-dual-carriers',airGoal:'ignore'};
    const result=recommendNormalFleet(store,args),row=result.recommendations.find(item=>item.routeKey===args.routeKey);
    assert(row,JSON.stringify(result.reason));assert.equal(row.pathChance.probability,1);
    assert(row.route.ships.filter(ship=>ship.stype===7).length>=2,JSON.stringify(row.route.ships));
    assert.equal(row.scheme.ships.length,3,'comparable economical three-carrier candidate');
    const pinned=recommendNormalFleet(store,{...args,heldSlots:[{id:1,pin:true,keep:{},slots:[null,null],ex:null}]});
    const fixed=pinned.recommendations.find(item=>item.routeKey===args.routeKey);assert(fixed,JSON.stringify(pinned.reason));
    assert.equal(fixed.scheme.ships[0].id,1);
    assert.equal(evaluateNormalRoute(store,{area:'2-1',target:'A',scheme:fixed.scheme}).probability,1);
    assert.equal(JSON.stringify(store),before);
  }finally{policy.combatReference=previous;}
});
test('stronger light-carrier escorts survive the shortlist even when cheaper hulls are unsafe',()=>{
  const store=fleetFixture();
  for(const id of [6,7,8]){
    const master=store.const.$ships[id];Object.assign(master,{api_stype:4,api_fuel_max:25,api_bull_max:25,api_maxeq:[0,0]});
    Object.assign(store.info.ships[id],{api_fuel:25,api_bull:25,api_karyoku:[60,60],api_raisou:[80,80]});
  }
  store.const.$shipTypes[4]={api_equip_type:{1:1,5:1}};
  const previous=policy.combatReference;
  policy.combatReference=(_store,scheme)=>{
    const escorts=scheme.ships.filter(row=>store.const.$ships[store.info.ships[row.id].api_ship_id].api_stype===4).length;
    return {samples:32,completed:32,severe:0,carrier:escorts>=2?1:.5,transport:escorts>=2?1:.5};
  };
  try{
    const result=recommendNormalFleet(store,{area:'2-1',target:'A',routeKey:'guide:2-1-dual-carriers',airGoal:'ignore'});
    const row=result.recommendations[0];assert(row,JSON.stringify(result.reason));
    assert(row.route.ships.filter(ship=>ship.stype===4).length>=2,'retain capable light escorts in bounded combat comparison');
    assert.equal(row.pathChance.probability,1);
  }finally{policy.combatReference=previous;}
});
test('aviation-battleship route retains economical hulls and capable opening escorts',()=>{
  const store=fleetFixture(),types=[10,10,10,7,7,4,4,3];
  for(const [index,stype] of types.entries()){
    const id=index+1,master=store.const.$ships[id],ship=store.info.ships[id];
    Object.assign(master,{api_stype:stype,api_fuel_max:id===1?300:stype===10?100:stype===7?35:25,
      api_bull_max:id===1?400:stype===10?140:stype===7?35:25,api_maxeq:stype===10?[2,2]:stype===7?[18,12]:[0,0]});
    Object.assign(ship,{api_fuel:master.api_fuel_max,api_bull:master.api_bull_max,
      api_karyoku:stype===10?[100,100]:[60,60],api_raisou:stype===4?[80,80]:[20,20]});
    store.const.$shipTypes[stype]={api_equip_type:{1:1,5:1,6:1,8:1,11:1}};
  }
  const previous=policy.combatReference;
  policy.combatReference=(_store,scheme)=>{
    const escorts=scheme.ships.filter(row=>[3,4].includes(store.const.$ships[store.info.ships[row.id].api_ship_id].api_stype)).length;
    const strong=escorts>=2;
    return {samples:32,completed:32,severe:0,carrier:strong?1:.5,transport:strong?1:.5};
  };
  try{
    const args={area:'2-1',target:'A',routeKey:'guide:2-1-dual-aviation-battleships',airGoal:'ignore'};
    const row=recommendNormalFleet(store,args).recommendations[0];assert(row);
    assert.equal(row.route.ships.filter(ship=>ship.stype===10).length,2);
    assert(row.route.ships.filter(ship=>[3,4].includes(ship.stype)).length>=2);
    assert(!row.scheme.ships.some(ship=>ship.id===1),'avoid the unusually expensive hull when comparable fleets exist');
    assert.equal(row.pathChance.probability,1);
    const fixed=recommendNormalFleet(store,{...args,heldSlots:[{id:1,pin:true,keep:{},slots:[null,null],ex:null}]}).recommendations[0];
    assert(fixed);assert.equal(fixed.scheme.ships[0].id,1,'a manually fixed heavy flagship stays fixed');
    assert.equal(evaluateNormalRoute(store,{area:'2-1',target:'A',scheme:fixed.scheme}).probability,1);
  }finally{policy.combatReference=previous;}
});
