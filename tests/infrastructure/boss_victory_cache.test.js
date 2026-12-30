'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {CalculationCache,withCalculationCache}=require('../../src/shared/calculation_cache');
const {RecommendationCache}=require('../../src/infrastructure/cache/recommendation_cache');
const {choosePlanSteps,runVictoryBatch,victorySeeds}=require('../../src/recommendation/boss_victory');
const plans=require('../../src/domain/routes/route_plans');
const fixture=require('../helpers/air_support_fixture');

function cacheRunner(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'paa-boss-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return ({store,option,report,goal={rank:'S',destination:'M'},settings={},version='test',
    candidates=[{row:report,name:'search'}]},simulate)=>{
    const cache=new CalculationCache(new RecommendationCache(path.join(root,'calculations'),{version,budgetRoot:root}));
    const steps=choosePlanSteps(store,option,candidates,null,goal,{batches:32,orderFits:()=>[],...settings});
    const stages=[];
    const plan=withCalculationCache(cache,()=>{
      let step=steps.next();
      while(!step.done){
        const batch=step.value;
        stages.push([batch.kind,batch.items.length]);
        step=steps.next(simulate?simulate(batch):runVictoryBatch(store,batch,settings.assess));
      }
      return step.value.questPlan;
    });
    return {plan,stages,stats:cache.stats.bossVictory};
  };
}
const counts=batch=>batch.items.map(()=>({wins:12,arrivals:38}));

test('no-dispatch 6-4 reopens the actual paired seed totals and encounter pools without simulating again',t=>{
  const run=cacheRunner(t),{store,report:{scheme}}=fixture(),area='6-4';
  for(const [i,name] of ['水上レーダ― Mark.I','水上レーダ― Mark.II'].entries())
    store.const.$equips[2000+i]={api_id:2000+i,api_name:name,api_type:[0,0,12,11],api_baku:0,api_raig:0,api_tyku:0};
  store.info.maps={64:{api_cleared:1}};
  const route=require('../../src/domain/routes/normal_routes').evaluateNormalRoute(store,{area,scheme});
  const option=plans.recommendedOptions(area).find(o=>o.fallback);
  const input={store,report:{scheme,route},option,goal:{rank:'S',destination:'N'}};
  const cold=run(input),damaged=structuredClone(input);
  damaged.store.info.ships[scheme.ships[0].id].api_nowhp--;
  const warm=run(damaged);
  assert.deepEqual(cold.stages,[['boss-final',32]]);assert.equal(cold.plan.samples,2048);
  assert(cold.plan.encounterRisk.rows.length>1);
  assert.deepEqual(warm.plan,cold.plan);assert.deepEqual(warm.stages,[]);
  assert.deepEqual(warm.stats,{hits:1,misses:0,loaded:1});
});

test('only identical objectives, scenarios, settings, ships and gear can reuse a no-dispatch prefix',t=>{
  const run=cacheRunner(t),input={...fixture(),goal:{code:'Q',rank:'S',destination:'M',objectiveKey:'quest'}};
  const cold=run(input,counts);
  assert.equal(cold.stats.misses,1);
  const spare=structuredClone(input);
  spare.store.info.equips[999]={api_id:999,api_slotitem_id:11};
  const warm=run(spare,counts);assert.deepEqual(warm.plan,cold.plan);assert.equal(warm.stats.hits,1);
  for(const change of [
    x=>x.version='new',x=>x.goal.rank='A',x=>x.goal.objectiveKey='other',x=>x.option.key+=':other',
    x=>x.settings={batches:64},x=>x.settings={orderFits:null},x=>x.report.settingsKey+=':other',
    x=>x.report.route.encounterStage='final',x=>x.report.profile.mapPreview.nodes.find(n=>n.id==='M').enemies[0].apiId++,
    x=>x.store.info.maps={65:{api_defeat_count:2}},x=>x.store.info.basic.api_level++,
    x=>x.store.info.airbase[0].api_plane_info[0].api_count--,x=>x.store.info.airbaseRelocations=[{itemId:11}],
    x=>x.store.selectorTables={changed:true},x=>x.store.const.$equips[11].api_houg++,
    x=>x.report.scheme.ships.reverse(),x=>x.report.scheme.ships[0].slots.reverse(),x=>x.report.scheme.ships[0].ex=110,
    x=>x.store.info.ships[1].api_slot_ex=110,x=>x.store.info.equips[11].api_level++,x=>x.store.info.equips[11].api_alv=7,
    ...['api_fuel','api_bull','api_cond','api_maxhp','api_lv'].map(key=>x=>x.store.info.ships[1][key]--)
  ]){
    const changed=structuredClone(input);change(changed);
    assert.equal(run(changed,counts).stats.misses,1,String(change));
  }
  const custom=run({...input,settings:{assess:()=>null}});
  assert.equal(custom.stats,undefined);assert.equal(custom.plan,undefined);
  assert.deepEqual(run(input,counts).plan,cold.plan);
});

test('partial finals resume only from complete pilots on the exact same ordered seeds',t=>{
  const run=cacheRunner(t),{store,option,report}=fixture(),{ships}=report.scheme;
  const candidates=Array.from({length:5},(_,i)=>({name:'fit'+i,row:{...report,scheme:{...report.scheme,
    ships:[...ships.slice(i),...ships.slice(0,i)]}}}));
  const input={store,option,candidates,settings:{pilotBatches:8}};
  const failed=run(input,batch=>{
    const results=counts(batch);
    if(batch.kind==='boss-final')results[3]=null;
    return results;
  });
  assert.equal(failed.plan,undefined);
  const complete=run(input,batch=>{
    assert.deepEqual(batch.items.map(([,seed])=>seed),victorySeeds(32).slice(8));
    return counts(batch);
  });
  assert.deepEqual(complete.stages,[['boss-final',24]]);assert.equal(complete.plan.samples,2048);
  assert.equal(complete.plan.wins,32*12);
  const warm=run(input,assert.fail);assert.deepEqual(warm.plan,complete.plan);
});

test('unverified branch weights, missing seeds and timed-out refinements never become warm hits',t=>{
  const run=cacheRunner(t),input=fixture(),paths=[['A','M'],['B','M']];
  let p=.75;
  t.mock.method(plans,'fleetPaths',()=>paths);
  t.mock.method(plans,'optionPlanning',()=>({chance:{probability:1},branches:paths.map((nodes,i)=>({nodes,chance:{probability:i?1-p:p}}))}));
  const simulate=(batch,weight=p,refinementTimedOut=false)=>runVictoryBatch(input.store,batch,()=>({status:'estimated',refinementTimedOut,
    diagnostics:{branches:paths.map((path,i)=>({path,weight:i?1-weight:weight,journeys:{samples:64},
      target:{id:'M',sVictories:i?12:8,visits:38}}))}}));
  for(const invalid of [batch=>counts(batch).slice(1),batch=>counts(batch).map(()=>({wins:40,arrivals:30})),
    batch=>simulate(batch,.5),batch=>simulate(batch,p,true)])assert.equal(run(input,invalid).stats.hits,0);
  const complete=run(input,simulate);assert.equal(complete.stats.misses,1);assert.equal(complete.plan.samples,4096);
  assert.deepEqual(run(input,assert.fail).plan,complete.plan);
  p=.5;
  const changed=run(input,simulate);assert.equal(changed.stats.misses,1);assert.notEqual(changed.plan.winRate,complete.plan.winRate);
});
