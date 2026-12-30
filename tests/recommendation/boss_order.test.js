'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const victory=require('../../src/recommendation/boss_victory');
const order=require('../../src/recommendation/boss_order');
const fixture=require('../helpers/workbench_fixture');

function setup(t){
  const store=fixture(),option={key:'guide:4-4-01',nodes:['A','E','I','K']},goal=victory.objective([],'4-4',null,'K');
  t.mock.method(plans,'fleetPaths',()=>[option.nodes]);
  t.mock.method(plans,'optionPlanning',r=>({chance:{probability:r.probability},losShortfall:r.shortfall||0}));
  const calls=new Map();
  function fit(name,ids,priority=1){
    const scheme={fleet:1,ships:ids.map(id=>({id,slots:[-1,-1],ex:-1}))};
    const route={area:'4-4',target:'boss',targetNodes:['K'],probability:1,airControl:{fleetAirPower:{status:'range',slots:[]}}};
    const scores={airRankingTier:3,airGoalTier:3,airGoalShortfall:0,openingTorpedoCount:1,openingAswCount:1,
      strengthProxy:100,dayShellingRounds:2,groundAttack:{bonus:0},antiAirDefense:{value:0}};
    return {name,priority,row:{scheme,route,scores,routeKey:option.key}};
  }
  const base=fit('search-outfit',[1,2,3,4]),balanced=fit('order-balanced',[1,4,3,2],2),swap=fit('order-swap',[1,3,2,4]);
  const run=(result,settings={},initial=[base])=>{
    calls.clear();
    function assess({report,seed,samples}){
      const key=report.scheme.ships.map(h=>h.id).join('');
      if(!calls.has(key))calls.set(key,[]);
      const seeds=calls.get(key);seeds.push(seed);
      const value=result(key,seeds.length);if(!value)return null;
      const [wins,visits=56]=value;
      return {diagnostics:{journeys:{samples},target:{id:'K',visits,sVictories:wins,aOrBetter:wins}}};
    }
    return victory.choosePlan(store,option,initial,null,goal,{assess,batches:16,orderFits:()=>[balanced,swap],...settings}).questPlan;
  };
  return {run,fit,calls,base,balanced,swap};
}

test('a reserved outfit is re-ordered in isolation with at most two full trials on the same seeds',t=>{
  const {run,fit,calls,base,balanced,swap}=setup(t),original=fit('search',[1,5,3,4]);
  const before=structuredClone(base);
  const plan=run(key=>[key==='1534'?37:key==='1324'?48:44],{orderFits:best=>{
    assert.equal(best.row,base.row);return [balanced,swap,fit('extra',[1,3,4,2])];
  }},[original,base]);
  assert.deepEqual(plan.hulls,[1,3,2,4]);assert.equal(plan.name,'order-swap');assert.equal(plan.comparisons.length,4);
  assert.equal(calls.size,4);for(const seeds of calls.values())assert.deepEqual(seeds,victory.victorySeeds(16));
  assert.deepEqual(base,before);assert.equal(plan.wins,48*16);
});
test('reuse a fully assessed order, finish pilot prefixes, never count a failed suffix or a changed fit',t=>{
  const {run,fit,calls,base,balanced,swap}=setup(t);
  const already=run(()=>[44],{},[base,balanced]);assert.equal(already.name,'order-balanced');
  assert.equal(already.comparisons.length,3);assert.equal(calls.get('1432').length,16);
  const field=[base,swap,fit('other',[1,5,3,4]),fit('other2',[1,6,3,4]),fit('other3',[1,7,3,4]),fit('other4',[1,8,3,4])];
  const plan=run((key,i)=>key==='1324'?[i<=2?35:55]:key==='1432'?null:[key==='1234'?44:40],{pilotBatches:2},field);
  assert.equal(plan.name,'order-swap');assert.deepEqual(calls.get('1324'),victory.victorySeeds(16));
  assert(!plan.comparisons.some(c=>c.name==='order-balanced'));
  balanced.row.scheme.ships[2].ex=100;swap.row.route.shortfall=1;
  assert.equal(run(()=>[44]).name,'search-outfit');assert.equal(calls.size,1);
  assert.equal(run(()=>[44],{orderFits:()=>[fit('other-flag',[2,1,3,4]),fit('other-hull',[1,2,3,5])]}).name,'search-outfit');
  assert.equal(calls.size,1);
});
test('only a noisy small difference can favor a tactical order; compare to a single leader',t=>{
  const {run,balanced,swap}=setup(t);
  const compare=(loss,arrivals=0)=>run((key,i)=>key==='1234'?[45]:[45-(i===1?loss:0),56-(i===1?arrivals:0)],{orderFits:()=>[balanced]});
  assert.equal(compare(2).name,'order-balanced');assert.equal(compare(3).name,'search-outfit');
  assert.equal(compare(1,3).name,'order-balanced','the higher conditional S rate now leads outright');
  assert.equal(run((key,i)=>[45-Number(key!=='1234'&&i<=2)]).name,'search-outfit');
  assert.equal(run((key,i)=>[45+(i===1?(key==='1324'?2:key==='1432'?-2:0):0)],{orderFits:()=>[swap,balanced]}).name,'order-swap');
  assert.equal(run((key,i)=>[i===1&&key==='1234'?1:0]).name,'search-outfit');
  assert.equal(run(()=>[45],{batches:8,orderFits:()=>assert.fail()}).name,'search-outfit');
});
test('a clear arrival gain can break a noisy near tie without stacking economy or order concessions',t=>{
  const {run,base,fit}=setup(t),safe=fit('equipped',[1,5,3,4]);
  function check(loss,gain){
    // At 16/56 the arrival gain leaves a small conditional-S deficit.
    return run((key,i)=>key==='1234'?[16]:[16-(i===1?loss+(key!=='1534'?1:0):0),56+gain],{
      orderFits:best=>best.row===safe.row?[fit('order-balanced',[1,4,3,5])]:[],economy:true,
      economyFits:best=>{assert.notEqual(best.row,safe.row);return [];}
    },[base,safe]);
  }
  assert.equal(check(1,2).name,'equipped');assert.equal(check(3,2).name,'search-outfit');
  assert.equal(check(1,0).name,'search-outfit');
  safe.row.scores.openingAswCount=0;assert.equal(check(1,2).name,'search-outfit');
  safe.row.scores.openingAswCount=1;safe.row.route.encounterStage='other';assert.equal(check(1,2).name,'search-outfit');
});
test('inconsistent batch evidence, different dispatch or branch weights are not interchangeable',()=>{
  const series=Array.from({length:16},()=>[42,55]);
  const a={batches:16,wins:672,arrivals:880,row:{route:{}},basis:{paths:[['A'],['B']],probability:1,probabilities:{A:.2,B:.8}},series};
  assert(order.validSeries(a,16,1));assert(!order.validSeries(a,15,1));assert(!order.validSeries({...a,wins:671},16,1));
  assert(!order.validSeries({...a,series:[null,...series.slice(1)]},16,1));
  assert(!order.comparable(a,{...a,dispatch:{}}));assert(!order.comparable(a,{...a,unmatched:true}));
  assert(!order.comparable(a,{...a,basis:{...a.basis,probabilities:{A:.3,B:.7}}}));
});
