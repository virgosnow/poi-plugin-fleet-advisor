'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {prepareSeries,evaluateSeries}=require('../../native/combat/route_series.cjs');
const {evaluateRouteSeeds}=require('../../src/domain/combat/route_estimate');
const {Runner}=require('../../native/combat/runner.cjs');
const {victoryStats}=require('../../native/combat/victory.cjs');
const battle=require('../../src/domain/combat/combat_battle');
const dir=process.env.FA_COMBAT_DIR;

// Real enemy tables, synthetic two-node path: this tests preparation, not routing.
function fixture(){
  const {store,scheme}=routeCases()[4];
  store.const.$equips[901]={api_id:901,api_name:'一式陸攻',api_type:[0,0,47],api_tyku:3,api_raig:10,api_baku:8,api_tais:0,api_distance:8};
  store.info.equips[901]={api_id:901,api_slotitem_id:901,api_alv:7,api_level:0};
  const profile={area:'6-4',selectedPathsVerified:true,routePaths:[{nodes:['A','B']}],
    mapPreview:{nodes:[{id:'A'},{id:'B'}]},targetNodes:['B']};
  return {store,scheme,profile,options:{samples:32,now:()=>0}};
}
function plan(c,targets,count=18){
  const landBases=[{areaId:6,rid:1,slots:[{slotId:1,itemId:901,count,state:1}],targets}];
  return {...c,profile:structuredClone(c.profile),options:{...c.options,landBases}};
}
const prepare=(c,shared)=>prepareSeries(c,7,{},undefined,true,shared);
const context=p=>p.paths[0].context;

test('equivalent profiles share immutable inputs but not waves, observations, or failed preflight',t=>{
  const c=fixture(),shared={},plans=[plan(c,['A','A']),plan(c,['A','B']),plan(c,['B','B']),plan(c,['B','B'],9),plan(c,[])];
  const gold=plans.map(input=>prepare(input).first);
  const counters=[[battle,'deriveFleetSpecial'],[require('../../src/domain/combat/practice_night_contact'),'friendly'],
    [require('../../src/domain/combat/carrier_cutin'),'createContext']].map(([module,key])=>t.mock.method(module,key));
  const readings=plans.map(input=>prepare(input,shared));
  assert.deepEqual(readings.map(p=>p.first),gold);
  assert.equal(new Set(gold.slice(0,3).map(row=>row.balance.ratio)).size,3);
  assert.deepEqual(readings.slice(2,4).map(p=>context(p).steps[1].prep.landBase.waves[0].slots[0].count),[18,9]);
  for(const counter of counters)assert.equal(counter.mock.callCount(),1);
  const [a,b]=readings.map(context);
  assert.equal(a.fleet,b.fleet);assert.equal(a.threats,b.threats);
  assert.notEqual(a.steps[0].prep,b.steps[0].prep);
  assert.deepEqual(readings.map(p=>context(p).steps.map(s=>s.prep.landBase?.waves.length??0)),[[2,0],[1,1],[0,2],[0,2],[0,0]]);
  const broken=plan(c,['A','A']);broken.options.landBases[0].slots[0].state=0;
  assert.equal(prepare(broken,shared),null);
  assert.deepEqual(prepare(plans[0],shared).first,gold[0]);
  assert.notEqual(context(prepare(c)).fleet,context(prepare(c)).fleet);
});

test('a changed snapshot, report, path, target, stage or preview cannot inherit the old preparation',()=>{
  const c=fixture(),shared={},base=context(prepare(c,shared));
  for(const change of [{store:structuredClone(c.store)},{scheme:structuredClone(c.scheme)},
    {options:{...c.options,route:{phase:'gauge1'}}},...[
      {phase:'gauge1'},{encounterStage:'after'},{routePaths:[{nodes:['B']}]},{targetNodes:[]}
    ].map(fields=>({profile:{...c.profile,...fields}}))]){
    const input={...c,...change},actual=prepare(input,shared);
    assert.deepEqual(actual.first,prepare(input).first);
    assert.notEqual(context(actual).fleet,base.fleet);
    assert.notEqual(context(actual).fleet,context(prepare(c,shared)).fleet);
  }
  const bad=structuredClone(c.profile);
  assert(prepare({...c,profile:bad},shared));
  bad.mapPreview.nodes[0].compositionUncertain=true;
  assert.equal(prepare({...c,profile:bad},shared),null);
  bad.mapPreview.nodes.shift();
  assert.equal(prepare({...c,profile:bad},shared),null);
  assert.equal(prepare({...c,profile:{...c.profile,truncated:true}},shared),null);
});

test('weighted branches keep independent rankings across dispatches and reordered paths',t=>{
  const c=fixture(),shared={};c.options.route={};c.profile.routePaths.push({nodes:['B']});
  t.mock.method(require('../../src/domain/routes/route_plans'),'planningPath',(_,nodes)=>({chance:{probability:nodes.length===2?.7:.3}}));
  const a=prepare(plan(c,['A','B']),shared),b=prepare(plan(c,['B','B']),shared);
  assert.equal(a.paths.length,2);assert.notEqual(a.paths[0].context.threats,a.paths[1].context.threats);
  for(const [i,row] of a.paths.entries())assert.equal(row.context.threats,b.paths[i].context.threats);
  assert.deepEqual(b.first,prepare(plan(c,['B','B'])).first);
  c.profile.routePaths.reverse();
  assert.deepEqual(prepare(c,shared).first,prepare(c).first);
});

if(dir)test('native series reuse a report across distinct base plans without changing JS outcomes',async t=>{
  const c=fixture(),seeds=[7,19],plans=[plan(c,['A','A']),plan(c,['A','B']),plan(c,['B','B'])];
  const gold=plans.map(({store,scheme,profile,options})=>evaluateRouteSeeds(store,scheme,profile,options,seeds,{includeThreats:false})
    .map(({elapsedMs,...row})=>row));
  const special=t.mock.method(battle,'deriveFleetSpecial'),runner=new Runner(dir,['--cpu','2']);
  const env={assessment:true,shared:{},stats:victoryStats(),acquire:()=>runner};
  try{
    for(const [i,input] of plans.entries())assert.deepEqual(await evaluateSeries(input,seeds,env),gold[i]);
    assert.equal(special.mock.callCount(),1);assert.equal(env.stats.frames,plans.length);
  }finally{await runner.close();}
});
