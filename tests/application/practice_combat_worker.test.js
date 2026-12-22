'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Worker}=require('node:worker_threads');
const {RecommendationWorker}=require('../../src/infrastructure/workers/recommendation_worker');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
const {practiceForecastKey,practiceCombatStore}=require('../../src/application/practice_combat');
const {opponentProfile}=require('../../src/recommendation/practice');
const forecast=require('../../src/domain/combat/practice_forecast');
const experience=require('../../src/domain/combat/practice_experience');
const fixture=require('../helpers/workbench_fixture');

function battle(){
  const store=fixture(),ids=[1,2,3,4,5,6];store.info.basic.api_member_id=123;
  for(const ship of Object.values(store.info.ships))Object.assign(ship,{api_nowhp:30,api_maxhp:30,api_karyoku:[70,70],
    api_soukou:[45,45],api_kyouka:[0,0,0,0,0],api_lucky:[20,99]});
  for(const master of Object.values(store.const.$ships))Object.assign(master,{api_stype:2,api_ctype:1,api_aftershipid:'0',api_taik:[30,40],api_houg:[10,20],
    api_raig:[10,40],api_souk:[10,25],api_leng:1});
  store.const.$equips[3]={api_id:3,api_name:'测试炮',api_type:[0,0,1,1],api_houg:3};
  store.const.$shipTypes[2]={api_equip_type:{1:1}};
  const opponent={id:10,level:90,name:'private',ships:ids.map(masterId=>({masterId,level:50}))};
  const scheme={fleet:1,ships:ids.map(id=>({id,slots:[-1,-1],ex:-1}))};
  return {store,scheme,opponent,ownFormation:'doubleLine'};
}

function setup(t){
  const service=Object.create(FleetAdvisorService.prototype),jobs=[];
  const runner=service.recommendations=new RecommendationWorker({getDiagnostics:()=>null,createWorker:(file,options)=>{
    jobs.push(options.workerData);return new Worker(file,options);
  }});
  t.after(()=>runner.dispose());return {service,runner,jobs};
}

test('practice worker captures a narrow immutable snapshot, preserving 1024 results, formation, air and XP',async t=>{
  const {service,runner,jobs}=setup(t),input=battle(),{store,scheme,opponent,ownFormation}=input;
  store.const.$ships[7].api_aftershipid='2';
  for(const id of [11,12,13,14,99])store.info.equips[id]={api_id:id,api_slotitem_id:3,api_level:0};
  store.info.ships[1].api_slot[0]=11;store.info.ships[1].api_slot_ex=12;
  scheme.ships[0].slots[0]=13;scheme.ships[0].ex=14;
  const {xpScenarios,...expected}=forecast.estimate(store,scheme,opponentProfile(store,opponent),{ownFormation});
  assert.equal(expected.status,'estimated',expected.reason);assert.equal(xpScenarios.length,1024);
  const expectedXp=experience.estimateForecast(store,scheme,opponent,expected),fingerprint=practiceForecastKey(store,scheme.ships,opponent);
  expectedXp.expectedPerShip=experience.estimateFromScenarios(store,scheme,opponent,xpScenarios).expectedPerShip;
  const flagshipExpectedXp=expectedXp.expectedPerShip[0];
  let release;const blocked=runner.enqueue(()=>new Promise(resolve=>{release=resolve;}));
  await new Promise(resolve=>setImmediate(resolve));
  const job=service.assessPracticeCombat(input,()=>true);
  let current=true;
  const skipped=assert.rejects(service.assessPracticeCombat(input,()=>current),{code:'RECOMMENDATION_CANCELLED'});
  current=false;store.info.ships[1].api_nowhp=1;scheme.ships[0].slots[0]=-1;opponent.ships[0].level=1;
  let ticks=0;const timer=setInterval(()=>ticks++,1);t.after(()=>clearInterval(timer));
  release();await blocked;const result=await job;await skipped;
  assert(ticks>0);assert.equal(jobs.length,1);assert.equal(jobs[0].method,'assessPracticeCombat');
  const {store:snapshot,args}=jobs[0];assert.equal(snapshot.info.basic.api_level,120);assert.equal(args.opponent.level,90);
  assert.equal(args.opponent.name,undefined);assert.equal(snapshot.info.ships[7],undefined);
  assert.equal(snapshot.const.$ships[7].api_aftershipid,'2');assert.deepEqual(Object.keys(snapshot.info.equips),['11','12','13','14']);
  assert.equal(result.forecast.samples,1024);assert.equal(result.forecast.xpScenarios,undefined);
  assert.deepEqual(result.forecast,expected);assert.equal(result.experience.status,'estimated');
  const count=fn=>xpScenarios.filter(fn).length/xpScenarios.length;
  assert.deepEqual(result.training,{samples:1024,flagshipId:scheme.ships[0].id,
    winRate:count(s=>['SS','S','A','B'].includes(s.rank)),saRate:count(s=>['SS','S','A'].includes(s.rank)),
    flagshipMvpRate:count(s=>s.ownHp[0]>0&&s.mvpIndex===0),
    flagshipExpectedXp});
  assert.deepEqual(result.experience,expectedXp);assert.equal(result.fingerprint,fingerprint);
});

test('practice prediction inputs track account, levels, selected permissions and jet steel only when fitted',()=>{
  const input=battle(),key=({store,scheme,opponent})=>practiceForecastKey(store,scheme.ships,opponent);
  const base=key(input);
  for(const change of [x=>x.store.info.basic.api_member_id++,x=>x.store.info.basic.api_level++,x=>x.opponent.level++,
    x=>x.opponent.ships[1].level++,x=>x.store.const.$shipTypes[2].api_equip_type[1]=0,
    x=>x.store.const.$equipShip[1]={api_equip_type:{1:null}},x=>x.store.info.ships[2].api_cond=29,
    x=>x.scheme.ships[0].slots[0]=11,x=>x.store.const.$equips[3].api_houg++]){
    const next=structuredClone(input);change(next);assert.notEqual(key(next),base,change.toString());
  }
  const {store,scheme,opponent}=input;store.info.resources=[1,2,3,4];store.info.ships[7].api_cond--;
  Object.assign(store.info.ships[2],{api_cond:46,api_fuel:2,api_bull:0,api_locked:0,api_exp:[100,20]});
  opponent.comment='test';opponent.fleetUpdatedAt=123;assert.equal(key(input),base);
  assert.equal(practiceCombatStore(store,scheme,opponent).info.ships[2].api_cond,46,'the worker still gets the actual morale');
  store.info.equips[99]={api_id:99,api_slotitem_id:199,api_level:0};
  store.const.$equips[199]={api_type:[0,0,57,57],api_id:199};scheme.ships[0].slots[0]=99;
  const jetKey=key(input);assert.equal(practiceCombatStore(store,scheme,opponent).info.resources.steel,3);
  store.info.resources[2]=0;assert.notEqual(key(input),jetKey);
});

test('completion and refit carry one final prediction in their original worker without changing plain recommendations',async t=>{
  const {service,jobs}=setup(t),{store,scheme,opponent}=battle();
  service.snapshots={get:()=>({store})};
  const args={snapshotId:'fixture',fleet:1,opponent,capacity:6,slots:scheme.ships.map(ship=>({...ship,pin:true}))};
  const plain=await service.recommendPracticeFleet(args);assert.equal(plain.practiceCombat,undefined);
  const full=await service.recommendPracticeFleet({...args,includeForecast:true});
  assert.deepEqual(full.scheme,plain.scheme);assert.equal(full.practiceCombat.ownFormation,'lineAhead');
  const refit=await service.recommendPracticeFleet({...args,equipmentOnly:true,includeForecast:true,ownFormation:'doubleLine'});
  assert.equal(refit.practiceCombat.ownFormation,'doubleLine');
  for(const result of [full,refit]){
    assert.equal(result.practiceCombat.forecast.samples,1024);assert.equal(result.practiceCombat.experience.status,'estimated');
    assert.equal(result.practiceCombat.fingerprint,practiceForecastKey(store,result.scheme.ships,opponent));
  }
  assert.deepEqual(jobs.map(j=>j.method),Array(3).fill('recommendPracticeFleet'));
});

test('practice cleanup only targets its own invalidated request, never other workbench or MCP jobs',async t=>{
  const {EventEmitter}=require('node:events');let worker,kills=0;
  const service=Object.create(FleetAdvisorService.prototype);
  const runner=service.recommendations=new RecommendationWorker({createWorker:()=>{
    worker=new EventEmitter();worker.terminate=async()=>{kills++;};return worker;
  }});t.after(()=>runner.dispose());
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  let current=true;const practice=()=>current,other=()=>current;
  const started=service.assessPracticeCombat(battle(),practice);await tick();
  const cancelled=assert.rejects(started,{code:'RECOMMENDATION_CANCELLED'});current=false;
  assert.equal(await service.cancelStaleWorkbenchRecommendation(other),false);assert.equal(kills,0);
  assert.equal(await service.cancelStaleWorkbenchRecommendation(practice),true);await cancelled;
  for(const check of [other,undefined]){
    current=true;const next=runner.run('recommendNormalFleet',{},{},undefined,check);await tick();current=false;
    assert.equal(await service.cancelStaleWorkbenchRecommendation(practice),false);
    worker.emit('message',{ok:true,result:42});assert.equal(await next,42);
  }
});
