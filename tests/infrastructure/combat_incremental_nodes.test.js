'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {prepareSeries}=require('../../native/combat/route_series.cjs');
const battle=require('../../src/domain/combat/combat_battle');
const metrics=require('../../src/domain/fleet/fleet_metrics');

// Synthetic paths through real encounter tables: E compares mixed formations,
// L has enemy aircraft, and the after-clear pool includes sampled alternatives.
function fixture(nodes=['A','E','B']){
  const {store,scheme}=routeCases()[4];
  store.const.$equips[901]={api_id:901,api_name:'一式陸攻',api_type:[0,0,47],api_tyku:3,api_raig:10,api_baku:8,api_tais:0,api_distance:8};
  store.info.equips[901]={api_id:901,api_slotitem_id:901,api_alv:7,api_level:0};
  const profile={area:'6-4',encounterStage:'after',selectedPathsVerified:true,routePaths:[{nodes}],
    mapPreview:{nodes:nodes.map(id=>({id}))},targetNodes:['B']};
  return {store,scheme,profile,options:{samples:32,now:()=>0}};
}
function dispatch(c,targets,count=18){
  const landBases=[{areaId:6,rid:1,slots:[{slotId:1,itemId:901,count,state:1}],targets}];
  return {...c,profile:structuredClone(c.profile),options:{...c.options,landBases}};
}
const token=()=>({incremental:true,stats:{nodeBuilds:0,nodeHits:0}});
const prepare=(input,shared,seed=7,diagnostic={})=>prepareSeries(input,seed,diagnostic,undefined,true,shared);
const context=p=>p.paths[0].context;

test('only the offline opt-in skips preflight, mixed comparisons and sampled plans for an unchanged middle node',t=>{
  const c=fixture(),left=dispatch(c,['A','A']),right=dispatch(c,['A','B']),shared=token();
  const gold=prepare(right,undefined,33),first=prepare(left,shared);
  assert.deepEqual(first.first,prepare(left).first);
  assert.deepEqual(shared.stats,{nodeBuilds:3,nodeHits:0});
  const preps=t.mock.method(battle,'prepareBattle'),plans=t.mock.method(battle,'scenarioPlan');
  const second=prepare(right,shared,33);
  assert.deepEqual(second.first,gold.first);
  assert.deepEqual(shared.stats,{nodeBuilds:5,nodeHits:1});
  assert.deepEqual(new Set(preps.mock.calls.map(call=>call.arguments[2].nodeId)),new Set(['A','B']));
  assert.deepEqual(new Set(plans.mock.calls.map(call=>call.arguments[0].nodeId)),new Set(['A','B']));
  const a=context(first).steps[1],b=context(second).steps[1];
  assert(a.prep.formationCompared&&a.alternatives.length>1);
  assert.notEqual(a,b);assert.equal(a.prep,b.prep);assert.equal(a.plan,b.plan);
  assert.equal(a.alternatives,b.alternatives);assert.equal(a.distribution,b.distribution);
  assert.notEqual(a.fuelByShip,b.fuelByShip);assert.notEqual(a.supplyBefore,b.supplyBefore);
  for(const incremental of [undefined,false,1]){
    const off={incremental,stats:{}};
    assert.notEqual(context(prepare(left,off)).steps[1].prep,context(prepare(right,off)).steps[1].prep);
    assert.deepEqual(off.stats,{});
  }
});

test('identical local waves reuse decisions, not wave objects, warning sets, or departure state',()=>{
  const c=fixture(),shared=token(),left=dispatch(c,['A','E']),right=dispatch(c,['E','B']);
  const a=context(prepare(left,shared)),old=a.steps[1];
  a.warnings.add('private');old.smoke={private:true};old.shared=new Map();
  old.prep.landBase.waves[0].slots[0].count=1;
  const next=prepare(right,shared),b=context(next),current=b.steps[1];
  assert.deepEqual(next.first,prepare(right).first);
  assert.deepEqual(shared.stats,{nodeBuilds:5,nodeHits:1});
  assert(!b.warnings.has('private'));assert(!current.smoke&&!current.shared);
  assert.equal(old.plan,current.plan);assert.equal(old.prep.foes,current.prep.foes);
  assert.equal(old.alternatives[0].plan,current.alternatives[0].plan);
  for(const [i,row] of [current,...current.alternatives].entries()){
    const prior=[old,...old.alternatives][i];
    assert.notEqual(row.prep.landBase.waves,prior.prep.landBase.waves);
    assert.notEqual(row.prep.landBase.waves[0].slots,prior.prep.landBase.waves[0].slots);
  }
  const slot=right.options.landBases[0].slots[0];slot.count=9;
  const fewer=prepare(right,shared);
  assert.deepEqual(fewer.first,prepare(right).first);
  assert.deepEqual(shared.stats,{nodeBuilds:7,nodeHits:2});
  assert.equal(current.prep.landBase.waves[0].slots[0].count,18);
  assert.equal(context(fewer).steps[1].prep.landBase.waves[0].slots[0].count,9);
  slot.state=0;assert.equal(prepare(right,shared),null);
  slot.state=1;assert.deepEqual(prepare(right,shared).first,fewer.first);
  assert.deepEqual(shared.stats,{nodeBuilds:7,nodeHits:5});
});

test('upstream attrition invalidates untouched nodes; edited departure, HP, morale and preview are not aliases',()=>{
  const c=fixture(['L','A','B']),shared=token();
  const airPower=metrics.airPower(c.store,c.scheme.ships.map(e=>metrics.projectShip(c.store,e.id,e)));
  airPower.slots[3].planes=[0,0];c.options.airPower=airPower;
  const input=dispatch(c,['L','L']),first=prepare(c,shared),next=prepare(input,shared);
  assert.deepEqual(next.first,prepare(input).first);
  assert.notDeepEqual(context(next).steps[1].prep.ownAir,context(first).steps[1].prep.ownAir);
  assert.deepEqual(shared.stats,{nodeBuilds:6,nodeHits:0});
  const ship=c.store.info.ships[1];
  for(const edit of [()=>airPower.slots[0].planes.fill(0),()=>ship.api_nowhp--,()=>ship.api_cond=18,
    ()=>input.profile.targetNodes=[],()=>input.profile.routePaths[0].nodes.reverse()]){
    edit();const builds=shared.stats.nodeBuilds,actual=prepare(input,shared);
    assert.deepEqual(actual.first,prepare(input).first);
    assert.deepEqual(shared.stats,{nodeBuilds:builds+3,nodeHits:0});
  }
  input.profile.mapPreview.nodes.shift();assert.equal(prepare(input,shared),null);
});

test('weighted branch nodes remain separate and hot preflight still checks each formation deadline',t=>{
  const c=fixture(['A','B']),shared=token();
  c.options.route={};c.profile.routePaths.push({nodes:['B']});
  t.mock.method(require('../../src/domain/routes/route_plans'),'planningPath',(_,nodes)=>({chance:{probability:nodes.length===2?.7:.3}}));
  const first=prepare(c,shared),second=prepare(c,shared);
  assert.deepEqual(second.first,prepare(c).first);
  assert.deepEqual(shared.stats,{nodeBuilds:3,nodeHits:3});
  assert.notEqual(first.paths[0].context.steps[1].prep,second.paths[1].context.steps[0].prep);
  let calls=0;const diagnostic={};
  const expired={...c,options:{...c.options,now:()=>++calls<3?0:10000}};
  assert.equal(prepare(expired,shared,7,diagnostic),null);
  assert.equal(diagnostic.reason,'timeBudgetExceeded');assert.equal(calls,3);
  assert.deepEqual(shared.stats,{nodeBuilds:3,nodeHits:3});
  assert.deepEqual(prepare(c,shared).first,first.first);
});
