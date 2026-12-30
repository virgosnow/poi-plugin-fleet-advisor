'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {evaluateExpedition,listExpeditions}=require('../../src/domain/expeditions/expeditions');
const {supportType,withSupportGoal}=require('../../src/domain/expeditions/support');
const {recommendExpeditionFleet,recommendExpeditionEquipment}=require('../../src/recommendation/expedition');
const {missionIncome}=require('../../src/domain/expeditions/expedition_income');
function port(){
  const store=fixture();
  for(const [index,type] of [2,2,8,9,8,11,1,2].entries()){
    const id=index+1,m=store.const.$ships[id],s=store.info.ships[id];
    m.api_stype=type;m.api_maxeq=type===11?[30,20]:[0,0];s.api_cond=49;
    s.api_karyoku=[type===2?30:type===11?50:90,100];
    store.const.$shipTypes[type]={api_equip_type:{1:1,3:1,7:Number(type===11),12:1}};
  }
  for(const [id,type] of [[91,1],[92,3],[93,7],[94,12],[95,12],[96,24]]){
    store.const.$equips[id]={api_id:id,api_name:'test'+id,api_type:[0,0,type,0],api_houg:5,api_houm:2};
    store.info.equips[id]={api_id:id,api_slotitem_id:id};
  }
  return store;
}
test('Southern Area support models dispatch separately from arrivals and great success',()=>{
  const store=port(),scheme={fleet:2,ships:[1,2,3,4,5,6].map(id=>({id}))};
  for(const [id,target,base,full] of [[33,'route',51,91],[34,'boss',86,100]]){
    for(const s of Object.values(store.info.ships))s.api_cond=49;
    const evaluate=()=>evaluateExpedition(store,2,id,scheme);
    assert.deepEqual(listExpeditions(store).find(m=>m.missionId===id).support,{world:5,target});
    assert.deepEqual(evaluate().support,{world:5,target,type:'shelling',arrivalPercent:base,hullTypes:[2,2,8,9,8,11],patrolCrew:[]});
    assert.equal(evaluate().greatSuccess,null);assert.equal(missionIncome(store,scheme.ships,id),null);
    for(const s of Object.values(store.info.ships))s.api_cond=50;
    assert.equal(evaluate().support.arrivalPercent,full);
    delete store.info.ships[1].api_cond;assert.equal(evaluate().support.arrivalPercent,null);
  }
  assert.equal(supportType([2,1,8,9]),null);
  assert.equal(supportType([2,2,10,10]),'aviation');
  assert.equal(supportType([2,2,8,9,11,7]),'aviation');
  assert.equal(supportType([2,2,8,6,6,5]),'shelling');
  assert.equal(supportType([2,2]),'torpedo');
});

test('standard boss shelling support sparkles only the flagship and preserves pre-cap power',()=>{
  const {standardBossSupport:standard,standardRouteSupport:road}=require('../../src/domain/expeditions/support_damage');
  assert.equal(road.arrivalPercent,66);
  assert.equal(road.target,'route');
  assert.deepEqual(road.shots,standard.shots);
  const {evadeTerm,hitRate}=require('../../src/domain/combat/combat_hit');
  assert.equal(standard.target,'boss');
  assert.equal(standard.type,'shelling');
  assert.equal(standard.arrivalPercent,100);
  const {shots}=standard;
  assert.deepEqual(shots.map(s=>s.stype),[9,9,9,11,2,2]);
  assert.deepEqual(shots.map(s=>s.sparkled),[true,false,false,false,false,false]);
  assert.deepEqual(shots.slice(0,4).map(s=>s.power),[171,171,171,171]);
  // Equal-weight, fully modernized support destroyers (THIRD_PARTY.md).
  const fire=[74,76,66,67,69,69,69];
  const mean=fire.reduce((a,b)=>a+b,0)/fire.length;
  assert.equal(mean,70);
  assert.deepEqual(shots.slice(4).map(s=>s.power),[mean+4,mean+4]);
  assert.deepEqual(shots.map(s=>s.term),[121,101,101,106,108,108]);
  assert(shots.every(s=>!('masterId' in s||'name' in s||'equipmentIds' in s)));
  const hitAgainst=(evasion,luck)=>shots.map(s=>hitRate(s.term,evadeTerm(evasion,luck,'diamond')));
  assert.deepEqual(hitAgainst(50,30),[.68,.48,.48,.53,.55,.55]);
  assert.deepEqual(hitAgainst(78,70),[.56,.36,.36,.41,.43,.43]);
  assert.throws(()=>{shots[1].sparkled=true;},TypeError);
});

test('fitted battleships and carriers keep excess power under the same soft cap',()=>{
  const {projectedPower,shellPower}=require('../../src/domain/expeditions/support_damage');
  const {projectShip}=require('../../src/domain/fleet/fleet_metrics');
  const store=port();
  for(const [id,fire,bomb,raw] of [[3,170,0,174],[6,80,8,188]]){
    const ship=store.info.ships[id];
    ship.api_karyoku=[fire];
    ship.api_raisou=[0];
    Object.assign(store.const.$equips[93],{api_houg:0,api_baku:bomb,api_raig:0});
    const target=projectShip(store,id,{slots:[bomb?93:-1,-1],ex:-1});
    assert.equal(projectedPower(store,target).power,raw);
    assert.equal(shellPower(store,target).power,170+Math.floor(Math.sqrt(raw-170)));
  }
});

test('support goals require the selected attack and respect locked aircraft across the worker boundary',async()=>{
  const {runRecommendation}=require('../../src/infrastructure/workers/recommendation_worker');
  const store=port();
  for(const id of [3,4]){
    store.const.$ships[id].api_stype=7;store.const.$ships[id].api_maxeq=[20,15];
  }
  store.const.$shipTypes[7]={api_equip_type:{7:1,25:1}};
  for(const id of [97,98]){
    store.const.$equips[id]={api_id:id,api_name:'test'+id,api_type:[0,0,25,0],api_tais:9};
    store.info.equips[id]={api_id:id,api_slotitem_id:id};
  }
  for(const missionId of [33,34])for(const goal of ['aviation','asw','torpedo']){
    const args={missionId,goal,fleet:2,limit:1,heldSlots:[{id:1,pin:true,slots:[-1,-1],keep:{0:true}}]};
    const reply=await runRecommendation({method:'recommendExpeditionFleet',store,args});
    assert(reply.ok,reply.error?.message);
    const row=reply.result.recommendations[0];assert(row,goal);
    assert.equal(row.scheme.ships[0].id,1);
    const check=evaluateExpedition(store,2,missionId,row.scheme).support;
    const inspected=withSupportGoal(evaluateExpedition(store,2,missionId,row.scheme),goal);
    assert.deepEqual(row.evaluation.checks,inspected.checks);
    assert(inspected.checks.filter(c=>c.goal===goal).every(c=>c.sat));
    if(goal==='asw')assert.equal(check.aswReady,true);
    else if(goal==='aviation')assert(check.strikeSlots>0);
    else assert.equal(check.type,'torpedo');
  }
  delete store.info.equips[98];
  assert.equal(recommendExpeditionFleet(store,{missionId:33,goal:'asw'}).recommendations.length,0);
  delete store.info.equips[93];
  assert.equal(recommendExpeditionFleet(store,{missionId:33,goal:'aviation'}).recommendations.length,0);
});
test('changing the support goal replaces its checks and respects formation priority',()=>{
  const store=port(),scheme={fleet:2,ships:[1,2,3,4,5,6].map(id=>({id}))};
  const base=evaluateExpedition(store,2,33,scheme),shelling=withSupportGoal(base,'shelling');
  assert.equal(shelling.eligible,true);
  const aviation=withSupportGoal(shelling,'aviation');
  assert.equal(aviation.eligible,false);
  assert.deepEqual(aviation.checks.filter(c=>c.goal).map(c=>[c.goal,c.type,c.sat]),[
    ['aviation','supportFormation',false],['aviation','supportLoadout',false]]);
  assert.equal(base.checks.some(c=>c.goal),false);
  assert.equal(supportType([2,2,5,6,6,6]),'shelling');
  assert.equal(supportType([2,2,6,6,6,6]),'aviation');
  assert.equal(supportType([2,2,16,22]),'torpedo');
});
test('alternative counts use actual hulls and reserve one armed light carrier per patrol alternative',()=>{
  const store=port(),scheme={fleet:2,ships:[{id:1},{id:3},{id:7}]};
  store.const.$ships[3].api_stype=7;store.const.$ships[3].api_maxeq=[18,0];
  store.info.ships[3].api_slot=[98,-1];store.info.ships[3].api_onslot=[8,0];
  store.info.equips[98]={api_id:98,api_slotitem_id:98};
  store.const.$equips[98]={api_id:98,api_type:[0,0,25,0],api_tais:10};
  const rows=()=>withSupportGoal(evaluateExpedition(store,2,33,scheme),'asw').checks.filter(c=>c.goal);
  const counts=check=>check.detail.map(group=>group.parts.map(p=>[p.actual,p.need]));
  assert.deepEqual(counts(rows()[1]),[[[1,1],[0,1]],[[1,1],[1,2]]]);
  assert.equal(rows()[0].sat,false,'one destroyer is insufficient');
  scheme.ships[1].slots=[-1,-1];
  assert.deepEqual(counts(rows()[1])[0],[[0,1],[0,1]]);
  delete scheme.ships[1].slots;store.info.ships[3].api_onslot[0]=0;
  assert.deepEqual(counts(rows()[1])[0],[[0,1],[0,1]]);
  scheme.ships.push({id:4});
  assert.deepEqual(counts(rows()[0])[1],[[1,1],[1,0]]);
});
test('support shows pre-armor power and reference hit rate from draft gear and morale',()=>{
  const {forecastSupport,aircraftPowers}=require('../../src/domain/expeditions/support_damage');
  const store=port(),scheme={fleet:2,ships:[1,2,3,4].map(id=>({id}))};
  const forecast=goal=>forecastSupport(store,scheme,goal,evaluateExpedition(store,2,33,scheme).support);
  const ship=store.info.ships[3],entry=scheme.ships[2],shell=()=>forecast('shelling').rows[2];
  assert.equal(shell().hitPercent,null,'unknown luck');
  ship.api_lucky=[16,80];
  assert.deepEqual(shell(),{name:'测试舰3',powers:[94],hitPercent:35});
  const range=forecast('shelling').ranges[2];
  assert.equal(shell().hitPercent,range.median);
  const boss=forecastSupport(store,scheme,'shelling',evaluateExpedition(store,2,34,scheme).support);
  assert.equal(boss.rows[2].hitPercent,33);
  assert(range.count>1&&range.min<range.median&&range.median<range.max);
  entry.slots=[92,-1];assert.deepEqual(shell(),{name:'测试舰3',powers:[99],hitPercent:37});
  entry.ex=94;assert.equal(shell().hitPercent,39);
  store.info.equips[92].api_level=10;assert.equal(shell().hitPercent,39,'improvement is excluded');
  for(const [cond,hit] of [[50,56],[30,39],[29,21],[19,11]]){
    ship.api_cond=cond;assert.equal(shell().hitPercent,hit);
  }
  delete ship.api_cond;assert.equal(shell().hitPercent,null);
  ship.api_cond=50;store.const.$equips[94].api_houm=100;assert.equal(shell().hitPercent,97);
  scheme.ships.splice(2);assert.deepEqual(forecast('torpedo'),{rows:[],torpedo:true});
  assert.deepEqual(forecast('shelling').rows,[]);
  assert.deepEqual(aircraftPowers('aviation',{api_type:[0,0,8],api_raig:10},16),[45,86]);
  const powers=aircraftPowers('asw',{api_tais:10},18);assert.deepEqual(powers.map(p=>+p.toFixed(1)),[58.8,73.5,98]);
  scheme.ships.push({id:6});store.const.$equips[93].api_baku=10;
  store.info.ships[6].api_slot=[93,-1];store.info.ships[6].api_onslot=[4,0];
  const air=()=>forecast('aviation').rows.at(-1);
  assert.deepEqual(air().powers,[31]);assert.equal(air().hitPercent,36);
  store.info.equips[103]={api_slotitem_id:93};store.info.ships[6].api_slot[1]=103;store.info.ships[6].api_onslot[1]=9;
  assert.deepEqual(air().powers,[31,44]);
  assert.deepEqual(air().attacks.map(a=>[a.slot,a.count,a.powers]),[[1,4,[31]],[2,9,[44]]]);
  assert.deepEqual(forecast('aviation').rows[0].attacks,[]);
  store.const.$equips[93].api_type[2]=8;store.const.$equips[93].api_raig=10;
  assert.deepEqual(air().powers,[24,66]);
  assert.deepEqual(air().attacks.map(a=>a.powers),[[24,45],[35,66]]);
  store.info.ships[6].api_onslot[1]=0;
  assert.equal(air().attacks.length,1);
  store.const.$equips[93].api_houm=20;store.info.ships[6].api_cond=15;assert.equal(air().hitPercent,36);
  store.info.ships[6].api_onslot[0]=0;assert.deepEqual(forecast('aviation').rows,[]);
  for(const id of [3,6]){
    store.const.$ships[id].api_stype=7;store.const.$ships[id].api_maxeq=[18,0];
    const eq=100+id;
    store.info.equips[eq]={api_slotitem_id:eq};store.const.$equips[eq]={api_type:[0,0,25],api_tais:10};
    store.info.ships[id].api_slot=[eq,-1];store.info.ships[id].api_onslot=[18,0];
  }
  scheme.ships.push({id:3});
  const patrol=forecast('asw').rows;assert.equal(patrol.length,4);
  assert.deepEqual(patrol.map(row=>[row.powers,row.hitPercent]),[[[0],null],[[0],null],[[58,98],25.5],[[58,98],25.5]]);
  assert.deepEqual(patrol.at(-1).attacks[0].powers,[58,73,98]);
});
test('shelling completion reaches projected power before spending free slots on the most accurate radar',()=>{
  const store=port(),scheme={fleet:2,ships:[3,4,1,2].map(id=>({id}))};
  const fit=heldSlots=>recommendExpeditionEquipment(store,{scheme,missionId:33,goal:'shelling',heldSlots}).scheme.ships[0];
  const gear=(id,type,fire,accuracy)=>{
    store.info.equips[id]={api_id:id,api_level:0,api_slotitem_id:id};
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,0],api_houg:fire,api_houm:accuracy};
  };
  gear(110,3,80,0);gear(111,3,10,1);gear(112,12,0,4);gear(113,12,0,10);gear(114,3,10,10);
  const s=store.info.ships[3];s.api_karyoku=[158,190];
  // The gun with accuracy 10 reaches the target, then the radar wins the tie with another gun.
  assert.deepEqual(fit().slots,[114,113]);
  s.api_karyoku=[167,190];assert.deepEqual(fit().slots,[113,114]);
  // A locked gun already provides enough power, including in an unlocked expansion slot.
  store.const.$exslotEquips=[3];s.api_slot_ex=-1;s.api_karyoku=[90,190];
  const locked=fit([{id:3,ex:110,keep:{ex:true}}]);assert.equal(locked.ex,110);assert.equal(locked.slots[0],113);
  store.const.$ships[3].api_stype=11;store.const.$ships[3].api_maxeq=[20,10];
  s.api_karyoku=[60,110];s.api_raisou=[10,60];s.api_slot_ex=0;gear(93,7,0,0);store.const.$equips[93].api_baku=10;
  const cv=fit();assert.deepEqual(cv.slots,[93,113],'an armed carrier uses the carrier formula to reach the target');
});
test('refitting support clears irrelevant ordinary and expansion gear, keeping manual locks',()=>{
  const store=port();
  store.const.$shipTypes[2].api_equip_type[24]=1;
  store.info.ships[1].api_slot=[96,-1];store.info.ships[2].api_slot_ex=95;
  const fit=(ids,goal,heldSlots=[])=>recommendExpeditionEquipment(store,{missionId:33,goal,scheme:{fleet:2,ships:ids.map(id=>({id}))},heldSlots}).scheme;
  const torpedo=fit([1,2],'torpedo');assert(torpedo.ships.every(s=>s.slots.every(id=>id===-1)&&s.ex===-1));
  const held=[{id:1,slots:[96,-1],keep:{0:true}}];
  assert.equal(fit([1,2],'torpedo',held).ships[0].slots[0],96);
  const air=fit([1,2,6],'aviation');
  assert(air.ships[0].slots.every(id=>id===-1));assert.equal(air.ships[1].ex,-1);
  assert(air.ships[2].slots.includes(93));
  store.const.$ships[6].api_maxeq=[2,30];store.const.$shipTypes[11].api_equip_type[6]=1;
  store.const.$equips[93].api_baku=10;
  store.const.$equips[97]={api_id:97,api_type:[0,0,6,0],api_tyku:10};
  store.info.equips[97]={api_id:97,api_slotitem_id:97};
  assert.deepEqual(fit([1,2,6],'aviation').ships[2].slots,[97,93]);
  assert.deepEqual(store.info.ships[1].api_slot,[96,-1]);
});
test('33 and 34 recommend shelling, respect flagship, slot and borrowing constraints',()=>{
  const store=port();store.info.ships[1].api_cond=70;
  store.info.ships[7].api_slot=[95,-1];store.info.fleets[0].api_ship=[7,-1,-1,-1,-1,-1];
  const heldSlots=[{id:1,pin:true,keep:{0:true},slots:[-1,-1]}];
  for(const missionId of [33,34]){
    const args={missionId,heldSlots,fixedFlagshipId:1,limit:1,fleet:2,
      excludedShipIds:[8],automaticFilters:{borrowFleetShips:false}};
    const result=recommendExpeditionFleet(store,args).recommendations[0];
    assert.equal(result.evaluation.support.type,'shelling');
    assert.equal(result.evaluation.support.arrivalPercent,missionId===33?66:100);
    assert.equal(result.scheme.ships[0].id,1);assert.equal(result.scheme.ships[0].slots[0],-1);
    const gear=result.scheme.ships.flatMap(s=>s.slots).filter(id=>id>0);
    assert(gear.includes(93));assert(!gear.includes(95));assert(!gear.includes(96));
    assert.equal(new Set(gear).size,gear.length);
    const refit=recommendExpeditionEquipment(store,{...args,scheme:result.scheme});
    assert.deepEqual(refit.scheme,result.scheme);
    assert.equal(result.evaluation.greatSuccess,null);
    assert.equal(recommendExpeditionFleet(store,{...args,excludedShipIds:[3,4,5,8]}).recommendations.length,0);
  }
});
