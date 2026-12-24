'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createCombatAssessment,assessCombat,assessVictorySeeds}=require('../../src/application/combat_assessment');

test('paired 6-5 dispatches reuse the unchanged opening and recompute after the first wave',t=>{
  const battle=require('../../src/domain/combat/combat_battle');
  const run=t.mock.method(battle,'runScenario');
  const input={...require('../helpers/air_support_fixture')(),samples:64,timeBudgetMs:2500};
  const seeds=[14,231],prefix=new Map();
  const original=assessVictorySeeds(input,seeds,{prefix});
  const changed={...input,landBases:structuredClone(input.landBases)};
  changed.landBases[0].targets=['I','I'];
  run.mock.resetCalls();
  const paired=assessVictorySeeds(changed,seeds,{prefix});
  const count=run.mock.callCount();
  run.mock.resetCalls();
  const independent=assessVictorySeeds(changed,seeds);
  assert(count>0&&count<run.mock.callCount());
  assert(paired.every(r=>r.status==='estimated'));
  const readings=list=>list.map(({elapsedMs,...result})=>result);
  assert.deepEqual(readings(paired),readings(independent));
  assert.notDeepEqual(original[0].diagnostics,paired[0].diagnostics);
  // The result from a different seed or different initial HP must never leak.
  const damaged={...changed,store:structuredClone(changed.store)};
  damaged.store.info.ships[changed.report.scheme.ships[0].id].api_nowhp--;
  assert.deepEqual(readings(assessVictorySeeds(damaged,[14,53],{prefix})),readings(assessVictorySeeds(damaged,[14,53])));
});

test('6-5 seed series shares battle preparation while preserving independent air losses and outcomes',t=>{
  const battle=require('../../src/domain/combat/combat_battle');
  const input={...require('../helpers/air_support_fixture')(),samples:64,timeBudgetMs:2500};
  const seeds=[345,1902,345,17];
  const prepare=t.mock.method(battle,'prepareBattle');
  const series=assessVictorySeeds(input,seeds);
  assert.equal(series.length,seeds.length);
  const sharedCalls=prepare.mock.callCount();
  assert(sharedCalls>0);
  assert.notStrictEqual(series[0].diagnostics.target,series[2].diagnostics.target);
  assert.notDeepEqual(series[0].diagnostics.nodes,series[1].diagnostics.nodes);
  prepare.mock.resetCalls();
  for(const [index,seed] of seeds.entries()){
    const independent=assessCombat({...input,seed,bypassCache:true});
    assert.equal(series[index].status,'estimated');
    assert.deepEqual(series[index].diagnostics,independent.diagnostics);
    assert.deepEqual(series[index].balance,independent.balance);
  }
  assert(prepare.mock.callCount()>sharedCalls);
  const invalid=assessVictorySeeds({...input,report:{...input.report,valid:false}},seeds);
  assert.deepEqual(invalid.map(r=>r.status),seeds.map(()=>'unknown'));
});

test('without land bases the eight fleet-review seeds retain independent combat diagnostics',()=>{
  const input={...require('../helpers/air_support_fixture')(),landBases:undefined,samples:64,timeBudgetMs:1200};
  const seeds=Array.from({length:8},(_,i)=>Math.imul(i+1,0x9e3779b1)>>>0);
  const reviews=assessVictorySeeds(input,seeds,{comparison:true});
  assert.equal(reviews.length,seeds.length);
  for(const [i,seed] of seeds.entries()){
    const single=assessCombat({...input,seed,bypassCache:true});
    assert.equal(reviews[i].status,'estimated');
    assert.deepEqual(reviews[i].diagnostics,single.diagnostics);
  }
});

test('an invalid inspected fleet is not reported as still calculating',()=>{
  const assess=createCombatAssessment({plans:{optionPaths:()=>[]},profileForRoute:()=>{},evaluate:()=>{}});
  const reading=assess({store:{},option:{key:'route'},report:{valid:false,scheme:{ships:[{id:1}]},error:'装备资料尚未同步'}});
  assert.equal(reading.status,'unknown');assert.deepEqual(reading.reasons,['装备资料尚未同步']);
});
function fixture(){
  let calls=0,inspectedPaths;
  const store={info:{},const:{}},report={valid:true,scheme:{ships:[{id:1}]},route:{area:'1-4',phase:''},profile:{area:'1-4'}};
  const option={key:'selected',nodes:['A','B']};
  const assess=createCombatAssessment({plans:{optionPaths:o=>[o.nodes],fleetPaths:()=>[['A','B']]},
    profileForRoute:(area,route,paths)=>{inspectedPaths=paths;return {status:'known',routePaths:paths.map(nodes=>({nodes}))};},
    evaluate:(_store,_scheme,profile)=>{calls++;return {status:'ready',path:profile.routePaths[0].nodes};}});
  return {store,report,option,assess,calls:()=>calls,paths:()=>inspectedPaths};
}
test('only a current inspection and selected fleet paths are assessed',()=>{
  const f=fixture(),args={store:f.store,report:f.report,option:f.option};
  assert.equal(f.assess({...args,option:null}).status,'unselected');
  assert.equal(f.assess({...args,report:{...f.report,scheme:{ships:[]}}}).status,'empty');
  assert.equal(f.assess({...args,dirty:true}).status,'pending');
  assert.equal(f.calls(),0);
  assert.equal(f.assess(args).status,'ready');assert.deepEqual(f.paths(),[['A','B']]);
  assert.equal(f.calls(),1);
});
test('cache is scoped to inspection, route and immutable store references',()=>{
  const f=fixture(),args={store:f.store,report:f.report,option:f.option};
  f.assess(args);f.assess(args);assert.equal(f.calls(),1);
  f.assess({...args,option:{...f.option,key:'other'}});assert.equal(f.calls(),2);
  f.assess({...args,store:{...f.store,info:{}}});assert.equal(f.calls(),3);
  f.assess({...args,report:{...f.report}});assert.equal(f.calls(),4);
});
test('the refined scenario population does not reuse the first-pass cache',()=>{
  const f=fixture(),args={store:f.store,report:f.report,option:f.option};
  f.assess(args);f.assess({...args,samples:64});f.assess({...args,samples:64});
  assert.equal(f.calls(),2);
});
test('conditional target comparison keeps its own cache and leaves the route forecast intact',()=>{
  const f=fixture(),args={store:f.store,report:f.report,option:f.option};
  assert.deepEqual(f.assess(args).path,['A','B']);
  assert.deepEqual(f.assess({...args,conditionalTarget:true}).path,['B']);
  assert.deepEqual(f.assess(args).path,['A','B']);assert.equal(f.calls(),2);
});
test('base aircraft and wave targets invalidate the battle reference without changing the fleet',t=>{
  const planner=require('../../src/recommendation/land_base');
  const check=t.mock.method(planner,'validatePlan',()=>({valid:true,issues:[]}));
  const f=fixture(),args={store:f.store,report:f.report,option:f.option};
  const base={rid:1,targets:['A','A'],slots:[{itemId:11}]};
  f.assess({...args,landBases:[base]});f.assess({...args,landBases:[base]});assert.equal(f.calls(),1);
  f.assess({...args,landBases:[{...base,targets:['B','B']}]});assert.equal(f.calls(),2);
  f.assess({...args,landBases:[{...base,slots:[{itemId:12}]}]});assert.equal(f.calls(),3);
  assert.equal(check.mock.callCount(),3);
  check.mock.mockImplementation(()=>({valid:false,issues:['第 1 航空队航程不足']}));
  const result=f.assess({...args,landBases:[{...base,targets:['B','']}]});
  assert.equal(result.status,'unknown');assert.match(result.reasons[0],/航程不足/);assert.equal(f.calls(),3);
});
test('an unreachable or stage-mismatched route never reuses a previously valid assessment',()=>{
  const f=fixture(),args={store:f.store,report:f.report,option:f.option};
  f.assess(args);
  assert.equal(f.assess({...args,option:{...f.option,phase:'gauge2'}}).status,'pending');
  const unavailable=createCombatAssessment({plans:{fleetPaths:()=>[],optionPaths:()=>[]},
    profileForRoute:()=>{throw Error('must not evaluate')},evaluate:()=>{throw Error('must not evaluate')}});
  assert.equal(unavailable(args).status,'unreachable');
});
test('unrelated incomplete graph branches do not hide a fully resolved selected path',()=>{
  const f=fixture(),args={store:f.store,report:f.report,option:f.option};
  let seen;
  const assess=createCombatAssessment({plans:{optionPaths:o=>[o.nodes],fleetPaths:()=>[['A','B']]},
    profileForRoute:()=>({status:'possible',incomplete:true,truncated:true,routePaths:[{nodes:['A','B'],uncertain:true}]}),
    evaluate:(_s,_c,p)=>{seen=p;return {status:'estimated'};}});
  assert.equal(assess(args).status,'estimated');assert.equal(seen.incomplete,false);
  assert.equal(seen.truncated,false);assert.equal(seen.routePaths[0].uncertain,true);
});
test('missing any selected fleet path prevents calculation',()=>{
  const f=fixture(),args={store:f.store,report:f.report,option:f.option};
  const assess=createCombatAssessment({plans:{optionPaths:o=>[o.nodes],fleetPaths:()=>[['A','B'],['C','B']]},
    profileForRoute:()=>({status:'possible',routePaths:[{nodes:['A','B']}]}),
    evaluate:()=>{throw Error('must not calculate with a missing selected path');}});
  assert.equal(assess(args).status,'unknown');
});
test('invalid or unexpected enemy data does not crash the workbench',()=>{
  const f=fixture(),args={store:f.store,report:f.report,option:f.option};
  const assess=createCombatAssessment({plans:{optionPaths:o=>[o.nodes],fleetPaths:()=>[['A','B']]},
    profileForRoute:()=>({status:'known',routePaths:[{nodes:['A','B']}]}),
    evaluate:()=>{throw Error('invalid data');}});
  const result=assess(args);assert.equal(result.status,'unknown');assert.match(result.reasons[0],/无法计算/);
});
test('real inspected 1-1 draft passes only its fleet-checked path to the evaluator',()=>{
  const fixture=require('../helpers/workbench_fixture'),W=require('../../src/ui/workbench/workbench_model');
  const {Controller}=require('../../src/application/controller');
  const plans=require('../../src/domain/routes/route_plans'),profileForRoute=require('../../src/domain/routes/sortie_profile').profileForRoute;
  const store=fixture(),slots=[W.entry(store,1)],settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  const report=W.inspect(new Controller({getStore:()=>store}),store,slots,settings),option=plans.recommendedOptions('1-1')[0];
  let actual;
  const assess=createCombatAssessment({plans,profileForRoute,evaluate:(_store,_scheme,profile)=>{actual=profile;return {status:'estimated'};}});
  assert.equal(assess({store,report,option}).status,'estimated');
  assert.deepEqual(actual.routePaths.map(p=>p.nodes),[['A','C']]);
  assert.equal(actual.referenceOnly,undefined);
  assert.equal(actual.selectedPathsVerified,true);
});
test('inspected 1-1 draft reaches the real comparison renderer and stale edits do not',()=>{
  const fixture=require('../helpers/workbench_fixture'),W=require('../../src/ui/workbench/workbench_model');
  const {Controller}=require('../../src/application/controller'),plans=require('../../src/domain/routes/route_plans');
  const {evaluateRoute}=require('../../src/domain/combat/route_estimate'),render=require('../../src/ui/components/combat_balance');
  const assessCombat=createCombatAssessment({plans,profileForRoute:require('../../src/domain/routes/sortie_profile').profileForRoute,
    evaluate:(store,scheme,profile,options)=>evaluateRoute(store,scheme,profile,{...options,now:()=>0})});
  const store=fixture(),ship=store.info.ships[1],master=store.const.$ships[1];
  Object.assign(ship,{api_nowhp:30,api_maxhp:30,api_soukou:[12,12],api_karyoku:[35,35],api_raisou:[30,30],api_kyouka:[0,0,0,0],api_lucky:[20,20],api_kaihi:[60,60]});
  Object.assign(master,{api_houg:[35,35],api_raig:[30,30],api_leng:2});
  const slots=[W.entry(store,1)],settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  const report=W.inspect(new Controller({getStore:()=>store}),store,slots,settings),option=plans.recommendedOptions('1-1')[0];
  const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
  const result=assessCombat({store,report,option});
  assert.equal(result.status,'estimated');
  assert.equal(render(h,result).props.className,'paa-combat-balance');
  const stale=assessCombat({store,report,option,dirty:true});
  assert.equal(stale.status,'pending');assert.equal(render(h,stale).props.className,'paa-balance-pending');
});
