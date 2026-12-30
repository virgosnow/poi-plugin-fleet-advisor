'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const assessment=require('../../src/application/combat_assessment');
const {compareRouteDefense}=require('../../src/recommendation/loadout/smoke_refit');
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
  const winner=compareRouteDefense(args),escort=winner.scheme.ships[5];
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
  const {screens,reviews}=mock(t,{fit:scheme=>scheme.ships.flatMap(devices).length===3,s:24,a:35});
  const winner=compareRouteDefense(args);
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
  const equipped=compareRouteDefense(args).scheme.ships[5];
  assert(reading(store,equipped).opening);assert(reading(store,equipped).synergy>1);
  args.heldSlots.push({id:6,keep:{1:true}});assert.equal(compareRouteDefense(args),base);
});
test('held ASW and empty slots, missing evidence, weak gains and less-safe voyages retain the winner',t=>{
  const args=setup(),{base}=args,settings={safe:true};const {reviews,screens}=mock(t,settings);
  assert.equal(compareRouteDefense(args),base);assert.equal(screens.length,1);
  Object.assign(settings,{safe:false,plan:false});assert.equal(compareRouteDefense(args),base);assert.equal(reviews.length,0);
  Object.assign(settings,{plan:true,partial:true});assert.equal(compareRouteDefense(args),base);
  Object.assign(settings,{partial:false,s:21});assert.equal(compareRouteDefense(args),base);
  Object.assign(settings,{s:27,completed:39});assert.equal(compareRouteDefense(args),base);
  settings.completed=50;
  for(const scores of [{airRankingTier:2},{specialAttack:{bonus:0}},{openingAswCount:0}])
    assert.equal(compareRouteDefense({...args,makeTrial:scheme=>({...base,scheme,scores:{...base.scores,...scores}})}),base);
  args.heldSlots.push({id:5,keep:{1:true,2:true,3:true}},{id:6,keep:{0:true,1:true,2:true}});
  settings.fit=scheme=>scheme.ships.filter(e=>devices(e).length).length===2;
  const chosen=compareRouteDefense(args);assert.notEqual(chosen,base);
  assert.deepEqual(chosen.scheme.ships[5].slots.slice(0,3),[111,112,113]);assert.deepEqual(chosen.scheme.ships[4].slots.slice(1),[-1,-1,-1]);
  const count=screens.length;assert.equal(compareRouteDefense({...args,base:chosen}),chosen);assert.equal(screens.length,count);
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

function escortSetup(){
  const store=fixture(),area='6-3',option=plans.routeOptions(area).find(o=>o.key==='guide:6-3-03');
  [3,3,16,2,2,3].forEach((t,i)=>Object.assign(store.const.$ships[i+1],{api_stype:t,api_name:i?'测试舰'+i:'阿武隈改二'}));
  store.info.equips[116]={api_id:116,api_slotitem_id:115,api_level:0};
  const scheme={fleet:1,ships:[1,2,3,4,5,6].map(id=>({id,slots:id===1?[113,115,116,-1]:[-1,-1,-1,-1],ex:-1}))};
  const heldSlots=scheme.ships.map(e=>({...e,pin:true,keep:e.id===1?{0:true,3:true}:{0:true,1:true,2:true,3:true}}));
  const route=evaluateSearchRoute(store,{area,scheme}),profile=profileForRoute(area,route,[option.nodes]);
  const goal={rank:'A',destination:'J'},scores={openingTorpedoCount:1,openingAswCount:0};
  const base={scheme,route,profile,scores,questPlan:{...goal,winRate:30/64,arrivalRate:40/64,samples:1024,comparisons:[]}};
  return {store,base,goal,option,heldSlots,inventory:availableEquipment(store),makeTrial:scheme=>({...base,scheme})};
}
function escortMock(t,settings){
  const reviews=[];
  function result({report:{scheme},samples}){
    const escort=scheme.ships[0].slots.includes(111),smoked=scheme.ships.some(e=>devices(e).length);
    const unit=samples/64,completed=(escort?settings.completed??46:40)*unit;
    return {status:'estimated',refinementTimedOut:settings.timeout&&escort&&samples===64,diagnostics:{journeys:{samples,completed},
      nodes:[{kind:settings.kind||'asw',id:'C',visits:samples,severe:(settings.severe??12)*unit},
        {kind:'battle',id:'F',visits:50*unit,severe:9*unit,...smoked?{smoke:{rate:1}}:{}}],
      target:{id:'J',visits:completed,sVictories:(escort?settings.escortS??19:20)*unit,aOrBetter:(smoked?settings.smokeWins??35:escort?34:30)*unit}}};
  }
  t.mock.method(assessment,'assessComparison',result);
  t.mock.method(assessment,'assessVictorySeeds',(input,seeds)=>{
    reviews.push(input.report.scheme);assert.deepEqual(seeds,victorySeeds(16));return seeds.map(()=>result(input));
  });
  return reviews;
}
test('6-3 high-loss C compares a real opener even without smoke inventory; the A goal and route must survive',t=>{
  const args=escortSetup(),settings={},reviews=escortMock(t,settings);
  args.inventory=args.inventory.filter(e=>![527,528].includes(e.id));
  const before=structuredClone(args.base),winner=compareRouteDefense(args);
  assert.deepEqual(winner.scheme.ships[0].slots,[113,111,112,-1]);assert.deepEqual(args.base,before);
  assert.equal(winner.questPlan.winRate,34/64);assert.equal(winner.questPlan.name,'asw-escort');
  assert.equal(reviews.length,1);
  for(const change of [{severe:6},{kind:'battle'},{completed:39},{timeout:true}]){
    Object.assign(settings,change);assert.equal(compareRouteDefense(args),args.base);delete settings[Object.keys(change)[0]];
  }
  assert.equal(compareRouteDefense({...args,makeTrial:scheme=>({...args.base,scheme,scores:{openingTorpedoCount:0}})}),args.base);
  args.heldSlots[0].keep[1]=true;assert.equal(compareRouteDefense(args),args.base);
});
test('smoke must beat the refitted escort by two points, not the original baseline',t=>{
  const args=escortSetup(),settings={},reviews=escortMock(t,settings);
  args.heldSlots[1].keep={1:true,2:true,3:true};
  const weak=compareRouteDefense(args);assert.equal(weak.questPlan.name,'asw-escort');
  assert.equal(reviews.length,2);assert(reviews.every(s=>s.ships[0].slots.includes(111)));
  settings.smokeWins=36;
  const best=compareRouteDefense(args);assert.equal(best.questPlan.name,'smoke');
  assert.deepEqual(best.questPlan.comparisons.map(c=>c.name),['asw-escort','smoke']);
  assert.equal(best.questPlan.winRate,36/64);assert(best.scheme.ships[0].slots.includes(113));
});

test('assessment keeps the ASW winner before the smoke review and excludes the store',t=>{
  const {compareRouteDefenseSteps}=require('../../src/recommendation/loadout/smoke_refit');
  const {recommendationBatch}=require('../../src/recommendation/normal');
  const args=escortSetup();escortMock(t,{smokeWins:36});
  args.heldSlots[1].keep={1:true,2:true,3:true};
  const expected=compareRouteDefense(args),steps=compareRouteDefenseSteps(args);
  let step=steps.next(),count=0;
  while(!step.done){
    const batch=structuredClone(step.value);
    assert.equal(batch.kind,'assessment');assert(!('store' in batch.input));
    assert.deepEqual(batch.items,victorySeeds(16));
    assert(batch.input.report.scheme.ships[0].slots.includes(111));
    assert.equal(batch.input.report.scheme.ships.some(e=>devices(e).length>0),count++===1);
    step=steps.next(recommendationBatch(args.store,batch));
  }
  assert.equal(count,2);assert.deepEqual(step.value,expected);
});

test('independent defense reviews keep whole seed sequences and only advance resolved routes',async()=>{
  const {reviewRoutes}=require('../../src/recommendation/loadout/smoke_refit');
  const {recommendationBatch}=require('../../src/recommendation/normal');
  const {RecommendationPool}=require('../../src/infrastructure/workers/recommendation_pool');
  const {store,report,option,landBases}=require('../helpers/air_support_fixture')();
  function* route(seed){
    const input={report,option,landBases,samples:64,timeBudgetMs:1200};
    const readings=yield {kind:'assessment',args:{area:'6-5'},input,items:[seed,seed+1]};
    if(!seed)return readings;
    return [readings,yield {kind:'assessment',args:{area:'6-5'},input,items:[seed+2]}];
  }
  const pool=new RecommendationPool(store,{size:2});
  try{
    const jobs=reviewRoutes(store,[route(0),route(7)]),batch=jobs.next().value;
    assert.deepEqual(batch.items.map(x=>x.items),[[0,1],[7,8]]);
    assert.equal(await pool.run(batch,()=>42),42);
    pool.spawn();pool.spawn();
    const serial=recommendationBatch(store,batch);
    const result=await pool.run(batch,()=>assert.fail('warm group'));
    assert.deepEqual(result,serial);
    const next=jobs.next(result).value;
    assert.deepEqual(next.items,[9]);
    assert.deepEqual(jobs.next(['last']).value,[result[0],[result[1],['last']]]);
  }finally{await pool.dispose();}
});

test('a screen group and a review resume with their own ordered readings before a dependent second round',()=>{
  const {reviewRoutes}=require('../../src/recommendation/assessment_groups');
  const job=i=>({kind:'assessment',args:{area:'1-1'},items:[i]});
  function* screens(){
    const [a,b]=yield {kind:'assessment',grouped:true,items:[job(1),job(2)]};
    return yield {kind:'assessment',grouped:true,items:[job(a[0]+b[0])]};
  }
  function* review(){return yield job(3);}
  const steps=reviewRoutes({},[screens(),review()]);
  assert.deepEqual(steps.next().value.items.map(j=>j.items),[[1],[2],[3]]);
  assert.deepEqual(steps.next([[4],[5],[6]]).value.items.map(j=>j.items),[[9]]);
  assert.deepEqual(steps.next([[8]]).value,[[[8]],[6]]);
});

test('assessment splits long reviews on existing JS workers only, preserving all readings',async()=>{
  const {RecommendationPool}=require('../../src/infrastructure/workers/recommendation_pool');
  const {recommendationBatch}=require('../../src/recommendation/normal');
  const {store,report,option,landBases}=require('../helpers/air_support_fixture')();
  const pool=new RecommendationPool(store,{size:4});
  const input={report,option,landBases,samples:64,timeBudgetMs:1200};
  const batch={kind:'assessment',args:{area:'6-5'},input,items:victorySeeds(65)};
  try{
    assert.equal(await pool.run(batch,()=>42),42);assert.equal(pool.workers.length,0);
    pool.spawn();pool.spawn();
    assert.equal(await pool.run({...batch,items:victorySeeds(32)},()=>42),42);
    const expected=recommendationBatch(store,batch);
    assert(expected.every(r=>r.status==='estimated'&&r.diagnostics));
    assert.deepEqual(await pool.run(batch,()=>assert.fail()),expected);
    assert.equal(pool.workers.length,2);assert.equal(pool.nextId,2);
  }finally{await pool.dispose();}
});

test('6-3 final check accepts a proven third opener outside the seed escort budget, never a non-opener',()=>{
  const {guideReady,guidePolicy}=require('../../src/recommendation/strategies');
  const {store,base}=escortSetup(),{scheme,profile,route}=base;
  for(const [i,mid] of [[117,111],[118,111],[119,115],[120,115]])store.info.equips[i]={api_id:i,api_slotitem_id:mid,api_level:0};
  store.info.ships[1].api_taisen=[98,120];store.info.ships[5].api_taisen=[96,120];
  store.info.ships[4].api_taisen=[77,120];
  scheme.ships[0].slots=[113,115,116,117];scheme.ships[3].slots=[111,112,-1,-1];scheme.ships[4].slots=[119,120,118,-1];
  const rows=scheme.ships.map(e=>({id:e.id,stype:store.const.$ships[e.id].api_stype}));
  const check=verifyOpeners=>guideReady(guidePolicy('6-3'),'6-3',undefined,store,scheme,rows,route,profile,{verifyOpeners});
  assert(!check(false));assert(check(true));
  scheme.ships[3].slots=[111,-1,-1,-1];assert(!check(true));
});

test('6-3 one-click and fixed refit both compare a third opener for Bq2+Bq4, not an S-only downgrade',async t=>{
  const {store,base,option,heldSlots}=escortSetup();
  for(const id of [2,6]){
    store.info.ships[id].api_taisen=[100,125];store.const.$ships[id].api_name=id===2?'五十鈴改二':'龍田改二';
    const k=id+120;store.info.equips[k]={api_id:k,api_slotitem_id:111,api_level:0};heldSlots[id-1].slots[0]=k;
  }
  store.const.$equips[115].api_houg=14;delete store.info.equips[527];delete store.info.equips[528];
  const settings={},reviews=escortMock(t,settings),args={area:'6-3',routeKey:option.key,heldSlots},codes=['Bq2','Bq4'];
  const refit=()=>recommendNormalEquipment(store,{...args,scheme:base.scheme,refitQuestCodes:codes});
  const plain=recommendNormalEquipment(store,{...args,scheme:base.scheme});
  // More A victories alone cannot compensate for the loss of conditional S.
  assert.deepEqual(refit().scheme.ships[0].slots,plain.scheme.ships[0].slots);
  reviews.length=0;
  settings.escortS=23;
  const fixed=refit();
  let batches=0;
  const result=await recommendNormalFleetParallel(store,{...args,questCodes:codes},(batch,fallback)=>{
    if(batch.kind==='assessment')batches++;
    return fallback();
  });
  assert(batches>0);
  assert.deepEqual(plain.scheme.ships[0].slots,[113,115,116,-1]);
  for(const row of [fixed,result.recommendations[0]]){
    assert.deepEqual(row.scheme.ships[0].slots,[113,111,112,-1]);
    assert.equal(row.scheme.ships[1].slots[0],122);assert.equal(row.scheme.ships[5].slots[0],126);
  }
  assert.equal(reviews.length,4);
});

function mixedMock(t,settings={}){
  const reviews=[];
  function result({report:{scheme},samples,option}){
    const fitted=scheme.ships.some(e=>e.slots.includes(111)&&e.slots.includes(112));
    const scale=samples/64,visits=(fitted?settings.visits??48:48)*scale;
    const target={id:option.nodes.at(-1),visits,sVictories:(fitted?settings.wins??26:20)*scale,aOrBetter:32*scale,flagshipSunk:30*scale};
    if(settings.encounters)target.encounters=[{...target,share:1,enemyIds:[1,2],enemyFormation:'単縦',
      residualSubmarine:6*scale,threeOrMoreSevere:2*scale}];
    return {status:'estimated',diagnostics:{journeys:{samples,completed:visits},nodes:[],target}};
  }
  t.mock.method(assessment,'assessComparison',result);
  t.mock.method(assessment,'assessVictorySeeds',(input,seeds)=>{
    reviews.push({input,seeds});return seeds.map(()=>result(input));
  });
  return reviews;
}

test('late mixed S review works with existing smoke and no hotspot, on the winning dispatch, without stale encounter risk',t=>{
  const args=setup(),{base}=args,settings={},reviews=mixedMock(t,settings);
  base.scheme.ships[5].slots=[111,113,527,115];
  args.heldSlots.push({id:6,keep:{0:true,1:true}});
  const bases=[{targets:['P','S']}];
  base.questPlan={...args.goal,samples:2048,winRate:20/64,arrivalRate:48/64,proposal:{bases},
    encounterRisk:{old:true},targets:[['P','S']],comparisons:[]};
  const before=structuredClone(base),winner=compareRouteDefense(args);
  assert.deepEqual(base,before);assert.deepEqual(winner.scheme.ships[5].slots,[111,113,527,112]);
  assert.equal(winner.questPlan.name,'boss-asw');assert.equal(winner.questPlan.winRate,26/64);
  assert(!('encounterRisk' in winner.questPlan));assert(!('encounterRisk' in winner.questPlan.comparisons.at(-1)));
  assert.equal(reviews.length,1);assert.deepEqual(reviews[0].seeds,victorySeeds(32));assert.equal(reviews[0].input.landBases,bases);
  const prior=winner.questPlan.comparisons.at(-1);base.questPlan.comparisons=[prior];
  assert.equal(compareRouteDefense(args),base);assert.equal(reviews.length,1);
  base.questPlan.comparisons=[{...prior,ships:base.scheme.ships,winRate:27/64}];
  assert.equal(compareRouteDefense(args),base);
  base.questPlan.comparisons[0].targets=[['S','S']];settings.encounters=true;
  const fresh=compareRouteDefense(args).questPlan;
  assert.equal(fresh.encounterRisk.rows[0].weightedVisits,48*32);
  assert.equal(fresh.encounterRisk.rows[0].residualSubmarineRate,6/48);
  assert.equal(fresh.comparisons.at(-1).encounterRisk,fresh.encounterRisk);assert.equal(reviews.length,3);
  settings.visits=47;assert.equal(compareRouteDefense(args),base);
  settings.visits=48;delete base.questPlan;
  const fixed=compareRouteDefense(args);assert.deepEqual(fixed.scheme.ships[5].slots,[111,113,527,112]);
  assert(!fixed.questPlan);assert.deepEqual(reviews.at(-1).seeds,victorySeeds(16));
  args.goal.rank='A';assert.equal(compareRouteDefense(args),base);
});

test('fixed 4-4 refit distinguishes S from By4 A-rank even when no pure-ASW hotspot or smoke gear exists',t=>{
  const store=fixture(),reviews=mixedMock(t),area='4-4',routeKey='A>E>I>K';
  [5,5,5,3,2,2].forEach((type,i)=>Object.assign(store.const.$ships[i+1],{api_stype:type,api_name:'测试舰'+i}));
  store.info.equips[116]={api_id:116,api_slotitem_id:115,api_level:0};store.const.$equips[115].api_houg=20;
  delete store.info.equips[527];delete store.info.equips[528];
  const scheme={fleet:1,ships:[1,2,3,4,5,6].map(id=>({id,slots:id===4?[113,115,116,-1]:[-1,-1,-1,-1],ex:-1}))};
  const heldSlots=scheme.ships.map(e=>({...e,pin:true,keep:e.id===4?{0:true,3:true}:{0:true,1:true,2:true,3:true}}));
  // The two held sonars already meet the ordinary seed escort budget.
  for(const id of [5,6]){
    store.info.ships[id].api_taisen=[98,130];
    store.info.equips[id+120]={api_id:id+120,api_slotitem_id:111,api_level:0};heldSlots[id-1].slots[0]=id+120;
  }
  const args={scheme,area,routeKey,heldSlots};
  const a=recommendNormalEquipment(store,{...args,refitQuestCodes:['By4']});
  assert.deepEqual(a.scheme.ships[3].slots,[113,115,116,-1]);assert.equal(reviews.length,0);
  const s=recommendNormalEquipment(store,args);
  assert.deepEqual(s.scheme.ships[3].slots,[113,111,112,-1]);assert.equal(reviews.length,2);
});
