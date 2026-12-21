'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const assessment=require('../../src/application/combat_assessment');
const {compareSmoke}=require('../../src/recommendation/loadout/smoke_refit');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {recommendNormalEquipment,recommendNormalFleetParallel}=require('../../src/recommendation/normal');
const {victorySeeds}=require('../../src/recommendation/boss_victory');
const {reading}=require('../../src/domain/combat/asw_combat');
const plans=require('../../src/domain/routes/route_plans');
const {evaluateSearchRoute}=require('../../src/domain/routes/normal_routes');
const {profileForRoute}=require('../../src/domain/routes/sortie_profile');
const devices=row=>row.slots.filter(id=>[527,528,529].includes(id));
function fixture(){
  const store=require('../helpers/workbench_fixture')();
  store.info.basic.api_level=1;
  for(const [i,ship] of Object.values(store.info.ships).entries()){
    const id=i+1;Object.assign(ship,{api_lucky:[30,80],api_sakuteki:[220,240],api_lv:99,api_nowhp:45,api_maxhp:45,
      api_slot:[-1,-1,-1,-1],api_onslot:[0,0,0,0],api_taisen:[82,100],api_kaihi:[80,100],api_kyouka:[0,0,0,0,0]});
    Object.assign(store.const.$ships[id],{api_ctype:999,api_slot_num:4,api_maxeq:[0,0,0,0],api_aftershipid:'0'});
    store.const.$equipShip[id]={api_equip_type:{1:null,12:null,14:null,15:null,22:null,54:null}};
  }
  for(const [id,name,kind,stats] of [[527,'発煙装置(煙幕)',54],[528,'発煙装置改(煙幕)',54],
    [111,'声呐',14,{api_tais:13}],[112,'爆雷投射机',15,{api_tais:11}],[113,'甲標的 甲',22,{api_raig:12}],
    [114,'电探',12,{api_saku:4}],[115,'主炮',1,{api_houg:3}]]){
    store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,kind,kind],...stats};
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
  }
  return store;
}
function setup(){
  const store=fixture();
  ['大和改二重','武蔵改二','翔鶴改二甲','瑞鶴改二甲','最上改二特','矢矧改二乙'].forEach((name,i)=>
    Object.assign(store.const.$ships[i+1],{api_name:name,api_stype:[10,9,18,18,6,3][i]}));
  const scheme={fleet:1,ships:[1,2,3,4,5,6].map(id=>({id,slots:id===6?[111,112,113,115]:id===5?[114,-1,-1,-1]:[-1,-1,-1,-1],ex:-1}))};
  const area='5-5',option=plans.routeOptions(area,'boss').find(o=>o.key==='B>K>P>S');
  const route=evaluateSearchRoute(store,{area,target:'boss',scheme});
  const scores={openingAswCount:1,specialAttack:{label:'touch',bonus:1,participants:[{id:1},{id:2}]},airRankingTier:3,airGoalShortfall:0};
  const base={scheme,scores,route,profile:profileForRoute(area,route,[option.nodes])};
  const heldSlots=[3,4].map(id=>({id,keep:{0:true,1:true,2:true,3:true}}));
  return {store,option,base,goal:{rank:'S',destination:'S'},heldSlots,inventory:availableEquipment(store),makeTrial:scheme=>({...base,scheme})};
}
function mock(t,settings={}){
  const screens=[],reviews=[];
  function evaluate({report:{scheme},option,samples},review){
    const fitted=scheme.ships.some(e=>devices(e).length),arrival=option.nodes.at(-1)==='N';
    const success=fitted&&(settings.fit?.(scheme)??true),enabled=fitted&&settings.plan!==false;
    const completed=success?settings.completed??50:40;
    return {status:'estimated',path:option.nodes,diagnostics:{journeys:{samples:review&&settings.partial?32:samples,completed},
      nodes:[{id:arrival?'E':'P',kind:'battle',visits:60*samples/64,severe:(settings.safe?1:19)*samples/64,...(enabled?{smoke:{rate:1}}:{})}],
      target:arrival?null:{id:'S',visits:completed,sVictories:success?settings.s??28:20,aOrBetter:success?settings.a??32:30}}};
  }
  t.mock.method(assessment,'assessComparison',input=>{screens.push(input);return evaluate(input,false);});
  t.mock.method(assessment,'assessVictorySeeds',(input,seeds)=>{
    reviews.push({input,seeds});return seeds.map(()=>evaluate(input,true));
  });
  return {screens,reviews};
}
test('5-5: compare a two-device ASW escort and a split fit against the exact winning Boss dispatch and seed prefix',t=>{
  const args=setup(),{base}=args,bases=[{targets:['P','P']}];
  base.questPlan={...args.goal,proposal:{bases},name:'search',samples:2048,wins:640,arrivals:1280,winRate:20/64,arrivalRate:40/64,
    hulls:base.scheme.ships.map(e=>e.id),comparisons:[{name:'search'}]};
  const before=structuredClone(base),{screens,reviews}=mock(t,{fit:scheme=>devices(scheme.ships[5]).length===2});
  const winner=compareSmoke(args),escort=winner.scheme.ships[5];
  assert.deepEqual(devices(escort).sort(),[527,528]);assert(reading(args.store,escort).opening);assert(reading(args.store,escort).synergy>1);
  assert.deepEqual(winner.scheme.ships.slice(0,5),base.scheme.ships.slice(0,5));assert.deepEqual(base,before);
  assert(screens.some(({report})=>report.scheme.ships.filter(e=>devices(e).length).length===2));
  assert(screens.length<=5&&reviews.length<=2);assert(reviews.length>0);
  for(const {input,seeds} of reviews){assert.equal(input.landBases,bases);assert.deepEqual(seeds,victorySeeds(32));}
  assert.equal(winner.questPlan.winRate,28/64);assert.equal(winner.questPlan.wins,28*32);
  assert.equal(winner.questPlan.comparisons.at(-1).ships,winner.scheme.ships);assert.equal(winner.questPlan.proposal.bases,bases);
});
test('a three-device fit has its own pilot, then only the leading A-rank contender gets the long matched review',t=>{
  const args=setup(),{base,store}=args;
  args.goal.rank='A';base.questPlan={...args.goal,samples:512*64,winRate:30/64,arrivalRate:40/64};
  store.info.equips[529]={api_id:529,api_slotitem_id:527,api_level:10};
  args.inventory=availableEquipment(store);
  const {screens,reviews}=mock(t,{fit:scheme=>scheme.ships.flatMap(devices).length===3,s:19,a:35});
  const winner=compareSmoke(args);
  assert.deepEqual(winner.scheme.ships.flatMap(devices).sort(),[527,528,529]);
  assert.equal(winner.questPlan.winRate,35/64);assert.equal(winner.questPlan.comparisons.length,1);
  assert.deepEqual(screens.map(r=>r.report.scheme.ships.flatMap(devices).length).sort(),[0,1,2,2,3]);
  assert.equal(reviews.length,1);assert.deepEqual(reviews[0].seeds,victorySeeds(512));
});
test('a single-sonar escort can add a synergistic second ASW weapon without consuming a held slot',t=>{
  const args=setup(),{base,store}=args;
  const escort=base.scheme.ships[5];escort.slots=[111,113,115,-1];
  const settings={fit:scheme=>devices(scheme.ships[5]).length===2&&scheme.ships[5].slots.includes(112)};
  mock(t,settings);
  const equipped=compareSmoke(args).scheme.ships[5];
  assert(reading(store,equipped).opening);assert(reading(store,equipped).synergy>1);
  args.heldSlots.push({id:6,keep:{1:true}});assert.equal(compareSmoke(args),base);
});
test('held ASW and empty slots, missing evidence, weak gains and less-safe voyages retain the winner',t=>{
  const args=setup(),{base}=args,settings={safe:true};const {reviews,screens}=mock(t,settings);
  assert.equal(compareSmoke(args),base);assert.equal(screens.length,1);
  Object.assign(settings,{safe:false,plan:false});assert.equal(compareSmoke(args),base);assert.equal(reviews.length,0);
  Object.assign(settings,{plan:true,partial:true});assert.equal(compareSmoke(args),base);
  Object.assign(settings,{partial:false,s:21});assert.equal(compareSmoke(args),base);
  Object.assign(settings,{s:27,completed:39});assert.equal(compareSmoke(args),base);
  settings.completed=50;
  for(const scores of [{airRankingTier:2},{specialAttack:{bonus:0}},{openingAswCount:0}])
    assert.equal(compareSmoke({...args,makeTrial:scheme=>({...base,scheme,scores:{...base.scores,...scores}})}),base);
  args.heldSlots.push({id:5,keep:{1:true,2:true,3:true}},{id:6,keep:{0:true,1:true,2:true}});
  settings.fit=scheme=>scheme.ships.filter(e=>devices(e).length).length===2;
  const chosen=compareSmoke(args);assert.notEqual(chosen,base);
  assert.deepEqual(chosen.scheme.ships[5].slots.slice(0,3),[111,112,113]);assert.deepEqual(chosen.scheme.ships[4].slots.slice(1),[-1,-1,-1]);
  const count=screens.length;assert.equal(compareSmoke({...args,base:chosen}),chosen);assert.equal(screens.length,count);
});
test('fixed hull and one-click arrival recommendations respect held items and borrowing even with no Boss target',async t=>{
  const store=fixture(),{reviews}=mock(t),area='1-6',target='N',routeKey='A>E>G>F>B>N';
  store.info.ships[8].api_slot[0]=528;
  delete store.info.equips[111];delete store.info.equips[112];delete store.info.equips[113];
  const scheme={fleet:1,ships:[1,2,3,4,5,6].map(id=>({id,slots:id===1?[115,-1,-1,-1]:[-1,-1,-1,-1],ex:-1}))};
  const heldSlots=scheme.ships.map(e=>({...e,pin:true,keep:e.id===1?{0:true,3:true}:{0:true,1:true,2:true,3:true}}));
  const args={scheme,area,target,routeKey,heldSlots},before=structuredClone(store);
  const locked=recommendNormalEquipment(store,{...args,automaticFilters:{allowEquipmentBorrowing:false}});
  assert(!locked.scheme.ships.some(e=>devices(e).length));
  const fixed=recommendNormalEquipment(store,args);
  const result=await recommendNormalFleetParallel(store,{area,target,routeKey,heldSlots},(_,fallback)=>fallback());
  const first=result.recommendations[0];assert(first);
  for(const row of [fixed,first]){
    assert.equal(row.scheme.ships[0].slots[0],115);assert.equal(row.scheme.ships[0].slots[3],-1);
    assert.deepEqual(devices(row.scheme.ships[0]).sort(),[527,528]);assert.deepEqual(row.scheme.ships.slice(1),scheme.ships.slice(1));
  }
  assert.deepEqual(first.donorShipIds,[8]);assert.deepEqual(store,before);
  assert(reviews.length>=4);for(const {seeds} of reviews)assert.deepEqual(seeds,victorySeeds(16));
});
