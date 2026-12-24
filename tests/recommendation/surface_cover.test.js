'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {routeAirReference}=require('../../src/domain/routes/route_air');
const plans=require('../../src/domain/routes/route_plans');
const cover=require('../../src/recommendation/loadout/surface_cover');
const {choosePlan,objective}=require('../../src/recommendation/boss_victory');
const {questRequirements}=require('../../src/recommendation/quest_constraints');
const option=plans.routeOptions('5-3','boss').find(r=>r.key==='guide:5-3-02');
const reference=routeAirReference({},'5-3',{examples:[option.nodes]});
const goal=objective(questRequirements(['B168','By15']),'5-3',null,'Q');
function scores(power,fragile=false){
  return {routeAirReference:reference,openingTorpedoCount:2,airGoalTier:power>=140?3:0,
    routeAirEstimate:{status:'estimated',paths:[{boss:{node:'Q',before:{min:power,max:power+1}}}]},
    aircraftRisk:{slots:fragile?[{type:11,planes:2,risk:.5}]:[]}};
}

test('5-3 uses distinct enemy thresholds, not frequency or a departure upper bound',()=>{
  assert.equal(goal.rank,'S');
  const read=p=>cover.coverage(scores(p),'Q');
  assert(!read(62).parity);assert(read(63).parity);assert.equal(read(70).covered,0);
  assert.deepEqual(read(71),{covered:1,full:false,parity:true,fragile:0});
  assert.deepEqual(read(139),read(71));assert.equal(read(140).covered,2);assert(read(140).full);
  const split=scores(140);split.routeAirEstimate.paths.push(...scores(70).routeAirEstimate.paths);
  assert.equal(cover.coverage(split,'Q').covered,0);
  split.routeAirEstimate.paths.push({});assert.equal(cover.coverage(split,'Q'),null);
  assert.equal(cover.coverage({...scores(140),routeAirReference:{...reference,status:'unknown'}},'Q'),null);
  assert.equal(cover.coverage(scores(140),'K'),null);
});

test('a safer air tier cannot stack concessions or erase arrival, opening or rare win evidence',()=>{
  const plan=(power,wins,fragile=false)=>({batches:64,wins,arrivals:3100,row:{scores:scores(power,fragile)}});
  const base=plan(24,2550,true),partial=plan(71,2410),full=plan(152,2100);
  const pick=(...trials)=>cover.preferCover(base,trials,'Q');
  assert.equal(pick(full,partial),partial);
  // 30 wins below the partial fit, but 170 below the leader: outside 4%.
  assert.equal(pick(partial,plan(140,2380)),partial);
  assert.equal(pick(full),base);
  assert.equal(pick({...partial,arrivals:3060}),base);
  assert.equal(pick({...partial,batches:32}),base);
  assert.equal(pick({...partial,incomplete:true}),base);
  assert.equal(pick({...partial,unmatched:true}),base);
  assert.equal(pick({...partial,encounters:[{}]}),base);
  const fewer=plan(140,2530);fewer.row.scores.openingTorpedoCount=1;
  assert.equal(pick(fewer),base);
  assert.equal(cover.preferCover(partial,[full],'Q'),partial);
  const rare=plan(24,8,true);assert.equal(cover.preferCover(rare,[plan(71,0)],'Q'),rare);
});

test('quest review measures surface alternatives on the same seeds and reports actual outcomes',t=>{
  t.mock.method(plans,'fleetPaths',()=>[option.nodes]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const candidate=(name,power)=>({name,row:{routeKey:option.key,route:{area:'5-3',probability:1},scores:scores(power,power===24),
    scheme:{fleet:1,ships:[{id:1,slots:[power],ex:-1}]}}});
  const base=candidate('search',24),fits=[candidate('surface-cover',71),candidate('surface-cover',152)];
  t.mock.method(cover,'coverCandidates',()=>fits);
  const seeds=new Map();
  const assess=({report,seed,samples})=>{
    const power=report.scheme.ships[0].slots[0];
    if(!seeds.has(power))seeds.set(power,[]);seeds.get(power).push(seed);
    return {diagnostics:{journeys:{samples},target:{id:'Q',visits:49,sVictories:({24:40,71:38,152:32})[power]}}};
  };
  const result=choosePlan({},option,[base],null,goal,{assess,batches:64,surfaceCover:{}});
  assert.equal(result.scheme.ships[0].slots[0],71);
  assert.equal(result.questPlan.samples,4096);assert.equal(result.questPlan.winRate,38/64);
  assert.equal(result.questPlan.comparisons.length,3);
  assert.equal(seeds.get(24).length,64);assert.deepEqual(seeds.get(24),seeds.get(71));assert.deepEqual(seeds.get(24),seeds.get(152));
  seeds.clear();assert.equal(choosePlan({},option,[base],null,goal,{assess,batches:64}).questPlan.name,'search');
  assert.deepEqual([...seeds.keys()],[24]);
});

test('an air-heavy search fleet can recover a stronger escort after the equipped outfit won the pilot',t=>{
  t.mock.method(plans,'fleetPaths',()=>[option.nodes]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const candidate=(name,id,power)=>({name,row:{routeKey:option.key,route:{area:'5-3',probability:1,
    airControl:{fleetAirPower:{slots:[{aircraftType:45}]}}},scores:scores(power,power===24),
    scheme:{fleet:1,ships:[{id,slots:[power],ex:-1}]}}});
  const search=candidate('search',1,152),equipped=candidate('equipped',2,24);
  const trial=candidate('surface-cover',1,71);
  t.mock.method(cover,'coverCandidates',(_,row)=>row===search.row?[trial]:[]);
  const assess=({report,samples})=>({diagnostics:{journeys:{samples},target:{id:'Q',visits:50,
    sVictories:({24:40,71:45,152:30})[report.scheme.ships[0].slots[0]]}}});
  const result=choosePlan({},option,[search,equipped],null,goal,{assess,batches:64,surfaceCover:{}});
  assert.deepEqual(result.scheme,trial.row.scheme);
  assert.equal(result.questPlan.winRate,45/64);
});
