'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const plans=require('../../src/domain/routes/route_plans');
const victory=require('../../src/recommendation/boss_victory');
const resource=require('../../src/recommendation/resource_routes');
const land=require('../../src/recommendation/land_base');

function setup(t){
  const store=fixture(),option={key:'guide:4-4-01',nodes:['A','E','I','K']},goal=victory.objective([],'4-4',null,'K');
  const seen=new Map();
  t.mock.method(plans,'fleetPaths',route=>route.paths||[option.nodes]);
  t.mock.method(plans,'optionPlanning',route=>({chance:{probability:route.probability},losShortfall:route.shortfall||0,
    branches:(route.paths||[option.nodes]).map((nodes,i)=>({nodes,chance:{probability:route.probabilities?.[i]??route.probability}}))}));
  function fit(id,cost=100,name='search'){
    Object.assign(store.const.$ships[id],{api_stype:10,api_fuel_max:cost,api_bull_max:cost});
    const scheme={fleet:1,ships:[{id,slots:[-1,-1],ex:-1}]};
    const route={area:'4-4',target:'boss',targetNodes:['K'],probability:1,airControl:{fleetAirPower:{status:'range',slots:[]}}};
    const scores={airRankingTier:3,airGoalTier:3,airGoalShortfall:0,openingTorpedoCount:0,openingAswCount:0,
      strengthProxy:100,dayShellingRounds:2,groundAttack:{bonus:0},antiAirDefense:{value:0}};
    return {name,row:{scheme,route,scores,routeKey:option.key,donorShipIds:[id+10]}};
  }
  const base=fit(1),cheap=fit(2,85,'economy');
  function assess(result){return ({report,seed,samples,landBases})=>{
    const id=report.scheme.ships[0].id,targets=landBases?.[0].targets.join(''),key=targets?id+targets:id;
    if(!seen.has(key))seen.set(key,[]);
    const calls=seen.get(key);if(seed!==undefined)calls.push(seed);
    const value=result(id,calls.length,targets);if(!value)return null;
    const [sVictories,visits=60]=value;
    return {diagnostics:{journeys:{samples},target:{id:'K',visits,sVictories,aOrBetter:sVictories}}};
  };}
  const settings={economy:true,economyFits:()=>[cheap],batches:16,assess:assess(()=>[50])};
  const run=(overrides={},fits=[base],objective=goal,bases=null)=>{
    seen.clear();return victory.choosePlan(store,option,fits,bases,objective,{...settings,...overrides});
  };
  return {store,option,goal,fit,base,cheap,run,assess,seen,settings};
}

test('matched costs use the common score without a second concession for lower supply',t=>{
  const {run}=setup(t);
  const compare=(visits,steel,buckets)=>run({assess:({report,samples})=>{
    const first=report.scheme.ships[0].id===1,n=first?64:visits;
    return {diagnostics:{journeys:{samples},cost:{fuel:64*(first?300:100),ammo:64*100,repairFuel:0,
      steel:64*(first?200:steel),buckets:64*(first?1:buckets)},
      target:{id:'K',visits:n,sVictories:n,aOrBetter:n,flagshipSunk:n,flagshipDamage:1,fleetDamage:1}}};
  }}).questPlan;
  assert.equal(compare(62,20,1).name,'economy');
  assert.equal(compare(60,20,1).name,'economy');
  // Cost falls from 804 to 424. The shared curve offsets twelve missed
  // arrivals out of 64, but not thirteen. No extra supply bonus is applied.
  assert.equal(compare(52,20,1).name,'economy');
  assert.equal(compare(51,20,1).name,'search');
  assert.equal(compare(62,20,3).name,'search');
  assert.equal(compare(64,500,1).name,'search','supply saving alone does not outweigh repairs');
});

test('1024 matched departures: 15% combined fuel + ammo qualifies; both one-point limits are independent',t=>{
  const {store,run,cheap,assess,seen}=setup(t);
  const compare=(wins,arrivals)=>run({assess:assess((id,n)=>id===1||n!==1?[45,60]:[45-wins,60-arrivals])});
  cheap.row.scores.strengthProxy=50;
  const result=compare(10,10),plan=result.questPlan;
  assert.equal(result.scheme,cheap.row.scheme);assert.equal(result.route,cheap.row.route);assert.equal(result.scores,cheap.row.scores);
  assert.deepEqual(result.donorShipIds,[12]);assert.equal(plan.name,'economy');assert.equal(plan.samples,1024);
  assert.equal(plan.winRate,710/1024);assert.equal(plan.arrivalRate,950/1024);assert.deepEqual(plan.hulls,[2]);
  assert.equal(plan.comparisons.at(-1).ships,result.scheme.ships);
  assert.deepEqual(seen.get(2),seen.get(1));assert.equal(seen.get(1).length,16);
  assert.equal(compare(11,0).questPlan.name,'search');assert.equal(compare(0,11).questPlan.name,'search');
  store.const.$ships[2].api_bull_max=86;
  assert.equal(compare(0,0).questPlan.name,'search');assert.equal(seen.has(2),false);
  // The route spends 68% fuel but only 60% ammo. It is not a comparison of tank sizes.
  Object.assign(store.const.$ships[2],{api_fuel_max:100,api_bull_max:70});
  assert.equal(compare(0,0).questPlan.name,'search');
  Object.assign(store.const.$ships[2],{api_fuel_max:70,api_bull_max:100});
  assert.equal(compare(0,0).questPlan.name,'economy');
});

test('never chain tolerances; reuse completed contenders and expand only two on the final combat winner',t=>{
  const {run,base,fit,assess,seen}=setup(t);
  const winner=fit(3,100,'route-escort'),existing=fit(4,80,'equipped');
  const extras=[fit(5,65,'economy'),fit(6,60,'economy'),fit(7,20,'economy')];
  const result=run({economyFits:best=>{assert.equal(best.row,winner.row);assert.equal(best.wins,800);return extras;},
    assess:assess((id,n)=>[50-(n===1?({1:25,3:0,4:9,5:18,6:11,7:0})[id]:0)])},[base,existing,winner]);
  assert.equal(result.scheme,existing.row.scheme);assert.equal(result.questPlan.name,'equipped');
  for(const id of [1,4,5,6])assert.deepEqual(seen.get(id),seen.get(3));
  assert.equal(seen.has(7),false);assert.equal(result.questPlan.comparisons.length,5);
});

test('do not displace a combat finalist; the cheap losing pilot is extended with the same seed suffix only',t=>{
  const {run,base,cheap,fit,assess,seen}=setup(t);
  cheap.name='search-fleet';const fits=[base,fit(3),fit(4),fit(5),cheap];
  const settings={pilotBatches:2,economyFits:undefined,assess:assess((id,n)=>[id===2&&n<3?46:50])};
  const ordinary=run({...settings,economy:false},fits);
  assert.equal(seen.get(2).length,2);assert.equal(ordinary.questPlan.name,'search');
  const result=run(settings,fits);assert.deepEqual(seen.get(2),seen.get(1));assert.equal(seen.get(2).length,16);
  assert.equal(result.questPlan.name,'search-fleet');assert.deepEqual(result.questPlan.comparisons.slice(0,4),ordinary.questPlan.comparisons);
});

test('skip generation for small samples, low wins, tasks, farming, training, non-Boss and unknown costs',t=>{
  const {store,run,base,option,goal,assess,seen}=setup(t);
  const skip=(settings={},objective=goal)=>assert.equal(run({...settings,economyFits:()=>assert.fail('unexpected callback')},[base],objective).questPlan.name,'search');
  skip({economy:false});skip({batches:15});skip({assess:assess(()=>[31])});
  skip({},{...goal,code:'B143'});skip({},{...goal,rank:'A'});
  for(const field of ['training','resource','resourceGoal','saury','fallback']){option[field]=true;skip();delete option[field];}
  for(const id of ['2-1-dual-carriers','2-2-transport-carriers']){option.id=id;skip();delete option.id;}
  base.row.route.target='K';skip();base.row.route.target='boss';
  assert.equal(run({assess:assess(()=>[32])}).questPlan.name,'economy');
  assert.equal(run({assess:assess((id,n)=>[id===2&&n===1?31:32])}).questPlan.name,'search');
  delete store.const.$ships[2].api_bull_max;
  assert.equal(run().questPlan.name,'search');assert.equal(seen.has(2),false);
  delete store.const.$ships[1].api_fuel_max;skip();
});

test('eligibility is checked against the combat winner: route, LoS, air, opening attacks, salvageable night and special roles',t=>{
  const {run,cheap,base,seen,store}=setup(t);
  const reject=()=>{assert.equal(run().questPlan.name,'search');assert.equal(seen.has(2),false);};
  const route=cheap.row.route;
  route.paths=[['B','E','I','K']];reject();delete route.paths;
  route.shortfall=1;reject();delete route.shortfall;
  base.row.route.probability=.9;reject();base.row.route.probability=1;
  const a=base.row.scores,b=cheap.row.scores;
  for(const key of ['airRankingTier','airGoalTier','openingAswCount','openingTorpedoCount','dayShellingRounds']){
    a[key]++;reject();a[key]--;
  }
  for(const [key,value] of [['groundAttack',{bonus:5}],['antiAirDefense',{value:1}],['specialAttack',{bonus:1}],
    ['aswCombat',{status:'known',readiness:1}],['nightSupport',{supportTier:1}]]){
    a[key]=value;reject();delete a[key];
  }
  const air=(margin,min)=>({status:'estimated',margins:{supremacy:{min:margin}},paths:[{steps:[
    {node:'K',round:1,before:{min},required:{supremacy:144}}]}]});
  a.routeAirEstimate=air(0,144);b.routeAirEstimate=air(-1,144);reject();
  a.routeAirEstimate=air(-20,144);b.routeAirEstimate=air(-20,143);reject();
  b.routeAirEstimate=air(-20,144);assert.equal(run().questPlan.name,'economy');
  for(const id of [11,12]){store.info.equips[id]={api_slotitem_id:id};store.const.$equips[id]={api_type:[0,0,3]};}
  base.row.scheme.ships[0].slots=[11,12];reject();
});

test('the extra final batch stays isolated across concurrent routes, with no displaced combat winner',t=>{
  const {store,option,goal,settings,base,cheap,fit,assess}=setup(t);
  const other=fit(3),alternative=fit(4,40,'economy');
  const steps=victory.finishRoutes([[base,cheap],[other,alternative]].map(([original,next])=>
    victory.choosePlanSteps(store,option,[original],null,goal,{...settings,economyFits:()=>[next]})));
  const first=steps.next().value;
  assert.equal(first.kind,'boss-final');assert.deepEqual(first.inputs.map(i=>i.report.scheme.ships[0].id),[1,3]);
  const second=steps.next(victory.runVictoryBatch(store,first,assess(()=>[48]))).value;
  assert.equal(second.kind,'boss-final');assert.deepEqual(second.inputs.map(i=>i.report.scheme.ships[0].id),[2,4]);
  assert.deepEqual(first.items,second.items);
  const result=steps.next(victory.runVictoryBatch(store,second,assess(id=>[id===2?48:46])));
  assert(result.done);assert.deepEqual(result.value.map(row=>row.questPlan.hulls),[[2],[3]]);
  assert.deepEqual(result.value.map(row=>row.questPlan.comparisons.map(c=>c.hulls[0])),[[1,2],[3,4]]);
});

test('merged journeys require matching absolute and simulated branch probabilities, not just the total',t=>{
  const {run,base,cheap,seen}=setup(t),paths=[['A','E','I','K'],['B','F','G','K']];
  for(const fit of [base,cheap])Object.assign(fit.row.route,{paths,probabilities:[.25,.75]});
  let mismatch=false;
  const assess=({report,samples})=>{
    const id=report.scheme.ships[0].id;seen.set(id,true);
    return {diagnostics:{branches:paths.map((path,i)=>({path,weight:mismatch&&id===2?.5:report.route.probabilities[i],
      journeys:{samples},target:{id:'K',visits:60,sVictories:50}}))}};
  };
  const accepted=run({assess}).questPlan;assert.equal(accepted.name,'economy');assert.equal(accepted.samples,2048);
  mismatch=true;assert.equal(run({assess}).questPlan.name,'search');
  mismatch=false;cheap.row.route.probabilities=[.75,.25];assert.equal(run({assess}).questPlan.name,'search');assert.equal(seen.has(2),false);
  cheap.row.route.probabilities=[.25,.75];
  const original=resource.pathCost;
  t.mock.method(resource,'pathCost',(store,scheme,area,nodes)=>nodes===paths[1]?{fuel:null,ammo:1}:original(store,scheme,area,nodes));
  assert.equal(run({assess,economyFits:()=>assert.fail()}).questPlan.name,'search');
});

test('economic review uses only the selected dispatch and its extended seeds, with no partial stats on failure',t=>{
  const {run,base,cheap,assess,seen,goal}=setup(t);
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  t.mock.method(land,'validatePlan',()=>({valid:true}));
  const bases=[{rid:1,mode:1,targets:['A','K']}];
  const compare=fail=>run({batches:32,dispatchReviewBatches:48,assess:assess((id,n,targets)=>{
    if(id===2&&fail&&n===40)return null;
    return [targets==='AK'?(n<=32?49:54):50];
  })},[base],goal,bases).questPlan;
  const plan=compare(false);
  assert.equal(plan.name,'economy');assert.equal(plan.samples,3072);assert.deepEqual(plan.proposal.bases,bases);
  assert.deepEqual(seen.get('2AK'),seen.get('1AK'));assert.equal(seen.has('2KK'),false);
  assert.equal(plan.comparisons.at(-1).samples,3072);assert.deepEqual(plan.targets,[['A','K']]);
  const failed=compare(true);assert.equal(failed.name,'search');assert.equal(failed.samples,3072);
  assert(failed.comparisons.every(c=>c.name!=='economy'));
  const existing=run({batches:32,dispatchReviewBatches:48,economyFits:undefined,
    assess:assess((id,n,targets)=>id===2&&n>32?null:[id===2?49:50])},[base,{...cheap,name:'equipped'}],goal,bases).questPlan;
  assert.equal(existing.name,'search');assert(existing.comparisons.filter(c=>c.name==='equipped').every(c=>c.samples===2048));
});
