'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const victory=require('../../src/recommendation/boss_victory');
const {RecommendationPool}=require('../../src/infrastructure/workers/recommendation_pool');
const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');
const support=require('../helpers/air_support_fixture');

function target(wins,visits=[28,28],a=wins){
  const sum=values=>values[0]+values[1];
  return {id:'M',visits:sum(visits),sVictories:sum(wins),aOrBetter:sum(a),flagshipSunk:sum(a),
    encounters:['lineAhead','diamond'].map((enemyFormation,i)=>({enemyIds:[1579,1531],enemyFormation,share:.5,
      visits:visits[i],sVictories:wins[i],aOrBetter:a[i],flagshipSunk:a[i],
      residualSubmarine:visits[i]-wins[i],threeOrMoreSevere:i?0:1}))};
}
function setup(t,paths=[['M']],probability=1){
  t.mock.method(plans,'fleetPaths',()=>paths);
  t.mock.method(plans,'optionPlanning',()=>({chance:{probability}}));
  const fit=id=>({name:'fit'+id,row:{scheme:{fleet:1,ships:[{id,slots:[-1],ex:-1}]},route:{area:'5-5',target:'boss',probability}}});
  return (read,{rank='S',batches=16,count=2,...settings}={})=>{
    const fits=Array.from({length:count},(_,i)=>fit(i+1)),seeds=victory.victorySeeds(batches);
    const assess=({report,seed,samples})=>{
      const id=report.scheme.ships[0].id,value=read(id,seeds.indexOf(seed));
      if(!value)return null;
      return {diagnostics:value.branches?value:{journeys:{samples},target:value}};
    };
    return victory.choosePlan({}, {},fits,null,{rank,destination:'M'},{assess,batches,...settings}).questPlan;
  };
}

test('only a close, fully sampled matched rank can prefer the stronger worst common encounter',t=>{
  const run=setup(t),read=(id,i)=>id===1?target([5,25]):id===2?target([11,19-(i===0?2:0)]):target([14,16-(i===0?4:0)]);
  const plan=run(read,{count:3});
  assert.equal(plan.name,'fit2');assert.equal(plan.wins,478);assert.equal(plan.samples,1024);
  assert.equal(plan.encounterRisk.worstCommonWinRate,11/28);
  assert.deepEqual(plan.encounterRisk,plan.comparisons[1].encounterRisk);
  assert.equal(run(read,{batches:15}).name,'fit1');
  assert.equal(run((id,i)=>id===1?read(id,i):target([12,18-(i===0?3:0)])).name,'fit1');
  assert.equal(run((id,i)=>id===1?read(id,i):target([12,18],[28,28-(i===0?1:0)])).name,'fit2','same S count in fewer visits earns the higher primary score');
  assert.equal(run(id=>id===1?target([5,25]):target([6,24])).name,'fit1');
  assert.equal(run(id=>id===1?target([1,4],[7,49]):target([2,3],[7,49])).name,'fit1');
  const mixed=id=>id===1?target([6,6],[28,28],[6,24]):target([1,11],[28,28],[15,15]);
  assert.equal(run(mixed).name,'fit1');assert.equal(run(mixed,{rank:'A'}).name,'fit2');
});

test('incomplete, stale, mismatched or rare encounter pools retain ordinary scoring',t=>{
  const run=setup(t);
  for(const change of [x=>delete x.encounters,x=>x.encounters.pop(),x=>x.encounters[0].visits--,
    x=>x.encounters[1].enemyIds.reverse(),x=>x.encounters[1].enemyFormation='lineAhead',
    x=>x.encounters[0].residualSubmarine=-1,x=>x.encounters[0].threeOrMoreSevere=29]){
    const result=run((id,i)=>{
      const x=id===1?target([5,25]):target([12,18]);if(id===2&&i===7)change(x);return x;
    });
    assert.equal(result.name,'fit1');assert.equal(result.comparisons[1].encounterRisk,undefined);
    assert.equal(result.comparisons[1].wins,480);
  }
  const different=run(id=>{
    const x=id===1?target([5,25]):target([12,18]);if(id===2)x.encounters[1].enemyFormation='doubleLine';return x;
  });
  assert.equal(different.name,'fit1');assert(different.comparisons[1].encounterRisk);
  const rare=run(id=>{
    const x=id===1?target([5,25]):target([12,18]);x.encounters[0].share=.09;x.encounters[1].share=.91;return x;
  });
  assert.equal(rare.name,'fit1');assert.equal(rare.encounterRisk.worstCommonWinRate,null);
  assert.equal(run(id=>{const x=id===1?target([5,25]):target([12,20]);delete x.encounters;return x;}).name,'fit2');
});

test('merged journeys pool weighted numerators and denominators, not rates or conservative rows',t=>{
  const paths=[['A','M'],['B','M']],run=setup(t,paths,.8);
  const read=(id,mismatch=false)=>({branches:paths.map((path,i)=>{
    const weight=mismatch&&id===2?.5:i?.25:.75;
    return {path,weight,probability:weight*.8,journeys:{samples:64},
      target:id===1?(i?target([4,24],[20,28]):target([6,22])):(i?target([12,16],[20,28]):target([14,14]))};
  })});
  const plan=run(id=>read(id)),row=plan.comparisons[0].encounterRisk.rows[0];
  assert.equal(plan.name,'fit2');assert.equal(plan.samples,2048);assert.equal(plan.wins,undefined);
  assert.equal(row.weightedVisits,26*16);assert.equal(row.arrivalRate,26*.8/64);
  assert.equal(row.sVictoryRate,5.5/26);assert.equal(row.residualSubmarineRate,20.5/26);
  assert.equal(row.threeOrMoreSevereRate,1/26);
  // Preserve the same conditional S rate while changing branch weights.
  const mismatched=run(id=>{
    const value=read(id,true);
    value.branches[1].target=id===2?target([12,16]):target([4,24]);
    return value;
  });
  assert.equal(mismatched.name,'fit1');
  const partial=run(id=>{const value=read(id);if(id===2)delete value.branches[1].target.encounters;return value;});
  assert.equal(partial.name,'fit1');assert.equal(partial.comparisons[1].encounterRisk,undefined);
});

test('a missing pilot seed cannot leave partial counts in a reintroduced sibling',t=>{
  const run=setup(t),calls=[];
  const result=run((id,i)=>{
    if(id===5){calls.push(i);if(calls.length===2)return null;return target([13,17]);}
    return target([5,25]);
  },{count:5,pilotBatches:3,slotGroups:function*(){yield [{name:'fit5',row:{scheme:{ships:[{id:5,slots:[-1],ex:-1}]}}}];}});
  assert.deepEqual(calls,[0,1,2,...Array.from({length:16},(_,i)=>i)]);
  assert.equal(result.name,'fit5');assert.equal(result.encounterRisk.rows[0].weightedVisits,28*16);
});

test('real workers and serial seed batches return identical sampled encounter counts',async()=>{
  const {store,report:{scheme}}=support(),area='6-4';
  for(const [i,name] of ['水上レーダ― Mark.I','水上レーダ― Mark.II'].entries())
    store.const.$equips[2000+i]={api_id:2000+i,api_name:name,api_type:[0,0,12,11],api_baku:0,api_raig:0,api_tyku:0};
  store.info.maps={64:{api_cleared:1}};
  const route=evaluateNormalRoute(store,{area,scheme}),option=plans.recommendedOptions(area).find(o=>o.fallback);
  const steps=victory.choosePlanSteps(store,option,[{row:{scheme,route},name:'search'}],null,{rank:'S',destination:'N'},{batches:24});
  const batch=steps.next().value,pool=new RecommendationPool(store,{size:2});
  try{
    const serial=victory.runVictoryBatch(store,batch);
    assert(serial.every(row=>row?.encounters?.[0].pool.length>1));
    const parallel=await pool.run(batch,()=>assert.fail('worker job ran locally'));
    assert.deepEqual(parallel,serial);
    const plan=steps.next(parallel).value.questPlan;
    assert.equal(plan.encounterRisk.rows.reduce((n,row)=>n+row.weightedVisits,0),plan.arrivals);
  }finally{await pool.dispose();}
});
