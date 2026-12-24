'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const combat=require('../../src/application/combat_assessment');
const {createLandBaseCombatSelector}=require('../../src/application/land_base_combat_choice');
const {runAssessmentBatch}=require('../../src/recommendation/assessment_batch');
const {recommendNormalFleetParallel,recommendationBatch}=require('../../src/recommendation/normal');
const {compareRouteDefense,compareRouteDefenseSteps}=require('../../src/recommendation/loadout/smoke_refit');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {victorySeeds}=require('../../src/recommendation/boss_victory');
const airSupport=require('../helpers/air_support_fixture');
const fixture=require('../helpers/workbench_fixture');
const plans=require('../../src/domain/routes/route_plans');
const {evaluateSearchRoute}=require('../../src/domain/routes/normal_routes');
const {profileForRoute}=require('../../src/domain/routes/sortie_profile');

// Serialize as a worker would, including cuts inside a candidate's series.
function calculate(store,batch){
  assert.equal(batch.kind,'assessment');
  assert(batch.items.length);
  let previous=-1;
  for(const [i,seed] of batch.items){
    const input=batch.inputs[i];
    assert(i===previous||i===previous+1);previous=i;
    assert.equal(input.report.route.area,batch.args.area);
    assert.equal(input.timeBudgetMs,1200);
    assert.equal(typeof input.conditionalTarget,'boolean');
    assert(!('store' in input));assert(Number.isInteger(seed));
  }
  const results=[];
  for(let i=0;i<batch.items.length;i+=7){
    const subset=structuredClone({...batch,items:batch.items.slice(i,i+7)});
    results.push(...recommendationBatch(store,subset));
  }
  return results;
}
function drive(store,steps,batches){
  let step=steps.next();
  while(!step.done){
    batches.push(step.value);
    step=steps.next(calculate(store,step.value));
  }
  return step.value;
}

test('mixed subsets return full JS readings in item order, not victory outcomes',t=>{
  t.mock.method(performance,'now',()=>0);
  const {store,report,option,landBases}=airSupport();
  const request={report,option,landBases,timeBudgetMs:1200,samples:64};
  const preview={...request,samples:32,conditionalTarget:true};
  const inputs=[null,{...request,mode:'series'},{...request,mode:'combat'},{...preview,mode:'comparison'}];
  const batch={kind:'assessment',args:{area:'6-5'},inputs,items:[[2,11],[1,4],[1,0xffffffff],[3,0],[1,8]]};
  const expected=[combat.assessCombat({store,...request,seed:11}),
    ...combat.assessVictorySeeds({store,...request},[4,0xffffffff],{comparison:true}),
    combat.assessComparison({store,...preview,seed:0}),
    ...combat.assessVictorySeeds({store,...request},[8],{comparison:true})];
  assert(expected.every(r=>r.status==='estimated'&&r.diagnostics));
  assert.deepEqual(runAssessmentBatch(store,structuredClone(batch)),expected);
  assert.deepEqual(runAssessmentBatch(store,{...batch,items:[]}),[]);
});

test('6-5 only explicit opt-in expands a single support plan; fixed-clock full JS recommendation matches',async t=>{
  t.mock.method(performance,'now',()=>0);
  const {store,report,option,landBases}=airSupport();
  const heldSlots=report.scheme.ships.map(ship=>({...ship,pin:true,keep:{0:true,1:true,2:true}}));
  const args={area:'6-5',routeKey:option.key,fleet:1,landBases,heldSlots};
  const waves=[];
  const run=batchAssessments=>recommendNormalFleetParallel(store,{...args,batchAssessments},(batch,fallback)=>{
    assert.notEqual(batch.kind,'base-plans');
    if(batch.kind!=='assessment')return fallback();
    assert.equal(batchAssessments,true);
    waves.push(batch.inputs.length);
    for(const input of batch.inputs){assert.equal(input.mode,'comparison');assert.equal(input.samples,32);}
    return calculate(store,batch);
  });
  const reference=await run(1),parallel=await run(true);
  assert.equal(reference.recommendations[0].questPlan.proposal.bases.length,2);
  assert.equal(waves[0],1);assert(waves.some(count=>count>1));
  assert.deepEqual(parallel,reference);
});

test('B143 screens fleets before matching the eight independent Boss seeds, without land bases',async t=>{
  t.mock.method(performance,'now',()=>0);
  const store=fixture();
  for(const [i,name] of ['武蔵改二','朧改','秋雲改','瑞鶴改二甲','翔鶴改二甲','鈴谷改二','矢矧改二乙','夕張改二'].entries()){
    const id=i+1,type=[9,2,2,11,11,6,3,3][i],planes=type===11?[34,24,12,9]:[0,0,0];
    Object.assign(store.const.$ships[id],{api_name:name,api_stype:type,api_slot_num:planes.length,api_maxeq:planes});
    Object.assign(store.info.ships[id],{api_lv:99,api_slot:planes.map(()=>-1),api_onslot:planes.slice(),api_sakuteki:[100,100],
      api_nowhp:50,api_maxhp:50,api_kaihi:[70,100],api_lucky:[30,40]});
    store.const.$shipTypes[type]={api_equip_type:{1:1,12:1,6:1,10:1}};
  }
  for(let id=101;id<121;id++){
    const type=id<111?6:10;
    store.info.equips[id]={api_slotitem_id:id,api_level:0};
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,type],api_name:type===6?'烈風':'零式水上偵察機',
      api_tyku:type===6?12:0,api_saku:type===10?8:0};
  }
  let first;
  function reading({report,seed}){
    const key=JSON.stringify(report.scheme);first??=key;
    // Keep both a baseline and an independently superior challenger.
    return {status:'estimated',diagnostics:{journeys:{samples:64,completed:32},
      target:{id:'M',visits:32,sVictories:key===first?2:seed?7:5}}};
  }
  t.mock.method(combat,'assessCombat',reading);
  t.mock.method(combat,'assessVictorySeeds',(input,seeds,{comparison})=>{
    assert.equal(comparison,true);return seeds.map(seed=>reading({...input,seed}));
  });
  const args={area:'6-5',routeKey:'guide:6-5-06',fleet:1,questCodes:['B143'],airGoal:'superiority',
    automaticFilters:{minLevel:0,excludeUnremodeled:false,excludeFatigued:false}};
  const waves=[];
  const run=batchAssessments=>recommendNormalFleetParallel(store,{...args,batchAssessments},(batch,fallback)=>{
    if(batch.kind!=='assessment')return fallback();
    assert.equal(batchAssessments,true);waves.push(batch);
    return calculate(store,batch);
  });
  const reference=await run(),parallel=await run(true);
  assert.deepEqual(parallel,reference);
  assert(waves[0].inputs.length>1&&waves[0].inputs.every(i=>i.mode==='combat'&&i.samples===64));
  const finals=waves.find(b=>b.inputs[0].mode==='series');assert(finals?.inputs.length>1);
  const seeds=Array.from({length:8},(_,i)=>Math.imul(i+1,0x9e3779b1)>>>0);
  assert.deepEqual(finals.items,finals.inputs.flatMap((_,index)=>seeds.map(seed=>[index,seed])));
});

test('6-3 ASW review precedes smoke screens and both retain the same 16-seed dispatch',t=>{
  t.mock.method(performance,'now',()=>0);
  const store=fixture(),area='6-3',option=plans.routeOptions(area).find(o=>o.key==='guide:6-3-03');
  store.info.basic.api_level=1;
  for(const [i,type] of [3,3,16,2,2,3].entries()){
    const id=i+1;
    Object.assign(store.info.ships[id],{api_lucky:[30,80],api_sakuteki:[220,240],api_lv:99,api_nowhp:45,api_maxhp:45,
      api_slot:[-1,-1,-1,-1],api_onslot:[0,0,0,0],api_taisen:[82,100],api_kaihi:[80,100],api_kyouka:[0,0,0,0,0]});
    Object.assign(store.const.$ships[id],{api_stype:type,api_name:i?'测试舰'+i:'阿武隈改二',api_ctype:999,
      api_slot_num:4,api_maxeq:[0,0,0,0],api_aftershipid:'0'});
    store.const.$equipShip[id]={api_equip_type:{1:null,14:null,15:null,22:null,54:null}};
  }
  for(const [id,name,type,stats] of [[527,'発煙装置(煙幕)',54],[528,'発煙装置改(煙幕)',54],
    [111,'声呐',14,{api_tais:13}],[112,'爆雷投射机',15,{api_tais:11}],[113,'甲標的 甲',22,{api_raig:12}],
    [115,'主炮',1,{api_houg:3}],[116,'主炮',1,{api_houg:3}]]){
    store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,type],...stats};
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
  }
  const scheme={fleet:1,ships:[1,2,3,4,5,6].map(id=>({id,slots:id===1?[113,115,116,-1]:[-1,-1,-1,-1],ex:-1}))};
  const heldSlots=scheme.ships.map(e=>({...e,pin:true,keep:e.id===1?{0:true,3:true}:e.id===2?{1:true,2:true,3:true}:{0:true,1:true,2:true,3:true}}));
  const route=evaluateSearchRoute(store,{area,scheme}),profile=profileForRoute(area,route,[option.nodes]);
  const goal={rank:'A',destination:'J'},scores={openingTorpedoCount:1,openingAswCount:0};
  const base={scheme,route,profile,scores,questPlan:{...goal,winRate:30/64,arrivalRate:40/64,samples:1024,comparisons:[]}};
  const args={store,base,goal,option,heldSlots,inventory:availableEquipment(store),makeTrial:scheme=>({...base,scheme})};
  let timeout=false;
  const read=({report:{scheme},samples})=>{
    const escort=scheme.ships[0].slots.includes(111),smoked=scheme.ships.some(e=>e.slots.includes(528));
    const unit=samples/64,completed=(escort?46:40)*unit;
    return {status:'estimated',refinementTimedOut:timeout&&smoked,diagnostics:{journeys:{samples,completed},
      nodes:[{kind:'asw',id:'C',visits:samples,severe:12*unit},
        {kind:'battle',id:'F',visits:50*unit,severe:9*unit,...smoked?{smoke:{rate:1}}:{}}],
      target:{id:'J',visits:completed,sVictories:19*unit,aOrBetter:(smoked?36:escort?34:30)*unit}}};
  };
  t.mock.method(combat,'assessComparison',read);
  t.mock.method(combat,'assessVictorySeeds',(input,seeds)=>seeds.map(()=>read(input)));
  const waves=[];
  const result=drive(store,compareRouteDefenseSteps(args),waves);
  assert.deepEqual(result,compareRouteDefense(args));
  assert.deepEqual(result.questPlan.comparisons.map(row=>row.name),['asw-escort','smoke']);
  assert.equal(waves[0].inputs[0].samples,256);
  const reviews=waves.filter(batch=>batch.inputs[0].mode==='series');assert.equal(reviews.length,2);
  for(const batch of reviews){
    assert.deepEqual(batch.items,batch.inputs.flatMap((_,i)=>victorySeeds(16).map(seed=>[i,seed])));
    assert(batch.inputs.every(i=>i.samples===64&&i.report.scheme.ships[0].slots.includes(111)));
  }
  timeout=true;
  assert.equal(drive(store,compareRouteDefenseSteps(args),[]).questPlan.name,'asw-escort');
});

function baseFixture(){
  const bases=id=>[{rid:1,targets:['P','P'],slots:[id]}];
  const input={store:fixture(),option:{nodes:['C','P']},report:{scheme:{ships:[{id:1}]},route:{area:'7-4'}},
    proposal:{bases:bases(1),warnings:[]}};
  const settings={paths:{fleetPaths:()=>[['C','P']],orderedPathNodes:p=>p[0]},prioritize:()=>({changed:false}),
    aircraft:(_store,{bases:plan})=>({1:[bases(2),bases(2),bases(3)],2:[bases(4),bases(5)]}[plan[0].slots[0]]||[])};
  const read=({landBases,conditionalTarget})=>{
    const id=landBases[0].slots[0],visits=conditionalTarget?32:0;
    return {status:'estimated',diagnostics:{journeys:{samples:32,completed:visits},target:{id:'P',visits,sVictories:0,
      flagshipSunk:conditionalTarget?[0,2,8,8,9,10][id]:0}}};
  };
  return {input,settings,read};
}

test('7-4 conditional waves preserve ties and refit only the first winner',t=>{
  const {input,settings,read}=baseFixture(),batches=[];
  t.mock.method(combat,'assessComparison',read);
  const make=()=>createLandBaseCombatSelector({...settings,assess:read,now:()=>0});
  const reference=make()(input),choice=drive(input.store,make().steps(input),batches);
  assert.deepEqual(choice,reference);assert.equal(choice.proposal.bases[0].slots[0],5);
  assert.deepEqual(batches.map(b=>b.inputs.map(i=>(i.conditionalTarget?-1:1)*i.landBases[0].slots[0])),
    [[1],[-1],[2,3],[-2,-3],[4,5],[-4,-5]]);
});

test('aircraft deadline rejects an entire unfinished wave and does not cache a timeout',t=>{
  const {input,settings,read}=baseFixture();let now=0;
  t.mock.method(combat,'assessComparison',args=>{
    if(args.landBases[0].slots[0]===2)now=20;
    return read(args);
  });
  const select=createLandBaseCombatSelector({...settings,now:()=>now,budgetMs:20,assess:combat.assessComparison});
  const reference=select(input);now=0;
  for(let i=0;i<2;i++){
    const waves=[];const choice=drive(input.store,select.steps(input),waves);
    assert.deepEqual(choice,reference);assert.equal(choice.incomplete,true);
    assert.deepEqual(waves.map(batch=>batch.items.length),[1,1,2]);now=0;
  }
});
