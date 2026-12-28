'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const progress=require('../../src/recommendation/boss_progress');
const victory=require('../../src/recommendation/boss_victory');
const plans=require('../../src/domain/routes/route_plans');
const {betterResult}=require('../../src/recommendation/route_groups');
const {routeNeighbor}=require('../../src/application/route_ranking');

const goal=victory.objective([],'3-5',null,'K');
const basis={paths:[['K']],probability:1};
const target=(visits,wins,kills,flagshipDamage,fleetDamage)=>({
  id:'K',visits,sVictories:wins,aOrBetter:wins,flagshipSunk:kills,flagshipDamage,fleetDamage});
const reading=t=>({journeys:{samples:64,completed:t.visits},target:t});
const stable=target(44,5,9,.6,.8),fragile=target(18,13,14,.9,.96);
const row=id=>({scheme:{fleet:1,ships:[{id,slots:[10+id],ex:-1}]},route:{area:'3-5',probability:1}});
const candidates=[fragile,stable].map((t,i)=>({name:i?'stable':'fragile',row:row(i+1)}));

test('ordinary Boss pilots and finals reward damage per departure while explicit quests still require their rank',t=>{
  t.mock.method(plans,'fleetPaths',()=>basis.paths);
  t.mock.method(plans,'optionPlanning',()=>({chance:{probability:1}}));
  const assess=({report})=>({status:'estimated',diagnostics:reading(report.scheme.ships[0].id===2?stable:fragile)});
  const fits=[...candidates,...[3,4,5].map(id=>({name:'extra',row:row(id)}))];
  const run=objective=>victory.choosePlan({}, {},fits,null,objective,{assess,pilotBatches:2,batches:4}).questPlan;
  const chosen=run(goal);
  assert.equal(chosen.name,'stable');
  assert.equal(chosen.winRate,5/64);
  assert.equal(chosen.arrivalRate,44/64);
  assert.equal(chosen.progress.damage,44*.6/64);
  assert.equal(chosen.progress.fleetDamage,44*.8/64);
  assert.equal(progress.value(chosen.progress,chosen.winRate),(5+44*.6+44*.8)/192);
  for(const rank of ['S','A']){
    const task=run({...goal,code:'task',rank});
    assert.equal(task.name,'fragile');
    assert.equal(task.progress,undefined);
  }
});

test('branch weights, diversions and zero visits count once in every component',()=>{
  const branches=[{path:['B','K'],weight:.75,probability:.375,...reading(stable)},
    {path:['D','K'],weight:.25,probability:.125,...reading(target(0,0,0,null,null))}];
  const b={paths:branches.map(r=>r.path),probability:.5,probabilities:{'B>K':.375,'D>K':.125}};
  const result=victory.sampleOutcome({branches},b,goal);
  assert.equal(result.wins,5*.375);
  assert.equal(result.arrivals,44*.375);
  assert(Math.abs(result.progress.damage-.375*(44*.6))<1e-9);
  assert(Math.abs(result.progress.fleetDamage-.375*(44*.8))<1e-9);
  const score=progress.value(progress.extend({},[result],'balanced'),result.wins);
  assert(Math.abs(score-(5+44*.6+44*.8)*.375/3)<1e-9);
  assert.equal(progress.layoutValue({branches,journeys:{samples:64}},'balanced',5*.75/64),score/32);
});

test('a missing damage reading cannot be filled with zero or carried over from a prefix',()=>{
  const sample=t=>victory.sampleOutcome(reading(t),basis,goal);
  const first=progress.extend({},[sample(stable)],'balanced');
  const prefix={progress:first,batches:1};
  const next=progress.extend(prefix,[sample({...stable,fleetDamage:null})],'balanced');
  assert.equal(next.fleetDamage,null);
  assert.equal(progress.value(next,10),10);
  assert.equal(first.fleetDamage,44*.8);
  assert.equal(progress.extend(prefix,[{...sample(stable),incomplete:true}],'balanced'),null);
  assert.equal(progress.extend(prefix,[{...sample(stable),unmatched:true}],'balanced'),null);
  assert.equal(progress.extend(prefix,[{...sample(stable),incomplete:true,combinedS:true}],'balanced').fleetDamage,88*.8);
});

test('a missing reading keeps its S rate without changing the order of fully measured plans',()=>{
  const good={wins:5,arrivals:44,progress:{mode:'balanced',damage:26,fleetDamage:35}};
  const partial={wins:10,arrivals:32};
  const risky={wins:13,arrivals:18,progress:{mode:'balanced',damage:16,fleetDamage:17}};
  for(const field of [[good,partial,risky],[partial,risky,good],[risky,good,partial]])
    assert.deepEqual(field.sort(progress.rank),[good,risky,partial]);
  assert.equal(progress.layoutValue({journeys:{samples:64}},'balanced',10/64),10/64);
});

test('fleet selection and route picker apply the same comparison across different sample counts',()=>{
  function entry(key,t,batches){
    const r=victory.sampleOutcome(reading(t),basis,goal);
    const stats=progress.extend({},Array(batches).fill(r),'balanced');
    return {key,row:{questPlan:{...goal,samples:64*batches,progress:progress.rates({progress:stats,batches}),
      winRate:r.wins/64,arrivalRate:r.arrivals/64}}};
  }
  const a=entry('fragile',fragile,32),b=entry('stable',stable,16);
  assert(betterResult(b.row,a.row));
  assert(!betterResult(a.row,b.row));
  assert.equal(routeNeighbor([a,b],'','',1),'stable');
  assert.equal(routeNeighbor([b,a],'','',1),'stable');
  const empty=entry('no-damage',target(64,0,0,0,0),32);
  assert(betterResult(a.row,empty.row),'arrival alone cannot win');
  for(const option of [a,b])option.row.questPlan.progress.mode='kill';
  assert(betterResult(a.row,b.row));
  assert.equal(routeNeighbor([b,a],'','',1),'fragile');
});
