'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {assessCombat}=require('../../src/application/combat_assessment');
const {createRouteCombatAssessor}=require('../../src/application/route_combat_assessments');
const {createLandBaseCombatSelector,supportScore}=require('../../src/application/land_base_combat_choice');
const {routeNeighbor}=require('../../src/application/route_ranking');
const plans=require('../../src/domain/routes/route_plans');
const {key}=require('../../src/application/workbench_combat_cache');
const reading=(n,s,cost=1000)=>({status:'estimated',samples:1024,diagnostics:{journeys:{samples:1024,completed:n},
  cost:{fuel:cost*1024,ammo:0,steel:0,repairFuel:0,buckets:0},
  target:{id:'M',visits:n,sVictories:s,aOrBetter:n,flagshipSunk:s}}});

test('dispatch ranks the whole outcome, with quest rank and target locks preserved',t=>{
  const args=require('../helpers/air_support_fixture')();
  const initial=args.landBases,split=structuredClone(initial);
  split[1].targets=['F','I'];
  t.mock.method(require('../../src/recommendation/land_base'),'validatePlan',()=>({valid:true}));
  const select=createLandBaseCombatSelector({prioritize:()=>({changed:false}),now:()=>0,aircraft:()=>[],
    assess:({landBases})=>landBases[1].targets[0]==='M'?reading(560,390,1576):reading(670,310,1764)});
  const run=(questRank,bases)=>select({...args,option:{...args.option,questRank},proposal:{bases}});
  assert.deepEqual(run(undefined,split).proposal.bases[1].targets,['M','M']);
  assert.deepEqual(run('A',split).proposal.bases[1].targets,['M','M']);
  assert.deepEqual(run('S',split).proposal.bases[1].targets,['M','M']);
  split[1].targetsLocked=true;
  assert.deepEqual(run(undefined,split).proposal.bases[1].targets,['F','I']);
  assert.equal(supportScore({diagnostics:{...reading(80,60).diagnostics,branchUncertain:true}},1),null);
});

test('completed forecasts override a different pilot ordering only within the same objective',()=>{
  const options=[.8,.6].map((s,index)=>({key:String(index),row:{questPlan:{objectiveKey:'same',winRate:s,arrivalRate:1,
    progress:{mode:'balanced',s,arrivals:1}}},combat:{status:'estimated',sortieScore:{value:1-s}}}));
  assert.equal(routeNeighbor(options,'','',1),'1');
  options[1].combat.refinementTimedOut=true;
  assert.equal(routeNeighbor(options,'','',1),'0');
});

test('support review compares only the leading matched pair before publication and never switches on a timeout',async t=>{
  t.mock.method(plans,'optionPlanning',()=>({chance:{probability:1}}));
  const options=[.3,.62,.55].map((arrivalRate,i)=>({key:String(i),arrivalMode:'boss',row:{
    scheme:{ships:[{id:i+1}]},questPlan:{objectiveKey:'M',arrivalRate,winRate:arrivalRate*[.96,.5,.4][i],
      progress:{mode:'balanced',arrivals:arrivalRate}}}}));
  const run=createRouteCombatAssessor({merge:(_s,_slots,scheme)=>scheme,inspect:()=>({valid:true,route:{}}),
    assess:()=>reading(100,10),yieldControl:async()=>{}});
  async function check(extra,timeout){
    const seen=[];
    const results=await run({options,awaitingDispatch:true,...extra,reviewBases:async o=>{
      seen.push(o.key);return {proposal:{bases:[]},assessment:o.key==='0'?reading(300,270):reading(600,510),incomplete:timeout&&o.key==='1'};
    }});
    return [seen,routeNeighbor(options.map(o=>({...o,combat:results[o.key]})),'','',1)];
  }
  assert.deepEqual(await check({}),[['0','1'],'1']);
  assert.deepEqual(await check({},true),[['0','1'],'0']);
  assert.deepEqual(await check({priorityKey:'0'}),[[],'0']);
  Object.assign(options[1].row.questPlan,{arrivalRate:.4,winRate:.32,progress:{mode:'balanced',arrivals:.4}});
  assert.deepEqual(await check({}),[['0','2'],'2']);
  options[0].row.questPlan.arrivalRate=.65;
  assert.deepEqual(await check({}),[[],'0']);
});

test('sortie badge follows the 262 weights with different outcomes for a sinking gauge and quest on identical combat samples, including the cache key',()=>{
  const input={...require('../helpers/air_support_fixture')(),samples:256,timeBudgetMs:2500};
  input.report.route.encounterStage='before';
  const quest={...input,option:{...input.option,questRank:'S'}};
  assert.notEqual(key(input),key(quest));
  const a=assessCombat(input),b=assessCombat(quest);
  assert.equal(a.status,'estimated');assert.equal(b.status,'estimated');
  assert.deepEqual(a.diagnostics.target,b.diagnostics.target);
  assert.equal(a.sortieScore.mode,'kill');
  assert.equal(b.sortieScore.mode,'balanced');
  for(const r of [a,b]){
    const {visits,sVictories,flagshipSunk}=r.diagnostics.target;
    const outcome=(r===a?flagshipSunk:sVictories)/visits;
    assert.equal(r.sortieScore.outcome,outcome);
    const p=require('../../src/domain/combat/sortie_summary').balancedScore(visits/r.samples,outcome,r.sortieScore.cost);
    assert(Math.abs(r.balance.ratio-(p+.05)/(1.05-p))<1e-9);
  }
});
