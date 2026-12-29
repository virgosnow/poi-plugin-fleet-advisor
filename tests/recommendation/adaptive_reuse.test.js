'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const plans=require('../../src/domain/routes/route_plans');
const {recommendNormalFleet,recommendNormalFleetParallel}=require('../../src/recommendation/normal');
const {RecommendationPool}=require('../../src/infrastructure/workers/recommendation_pool');

// This roster misses the presets, but the adaptive pool contains both exact
// repeats and different orders of the same hulls. Compare with a cold search
// of that route, not just two drivers that could share the same mistake.
test('adaptive seeds reuse only ordered hits and replay the full cold shortlist in real workers',async t=>{
  const store=fixture(),args={area:'2-4'},before=structuredClone(store);
  const serial=recommendNormalFleet(store,args),pool=new RecommendationPool(store,{size:2});
  const search=async dispatch=>{
    const primary=new Set(),adaptive=[],fits=[];
    const result=await recommendNormalFleetParallel(store,args,(batch,local)=>{
      const fallback=batch.routes?.[0]?.fallback;
      if(batch.kind==='seeds')for(const ids of batch.items){
        if(fallback)adaptive.push(ids.join(','));else primary.add(ids.join(','));
      }
      if(fallback&&['gear','path-fit'].includes(batch.kind))fits.push(batch.items.map(item=>item.scheme));
      return dispatch(batch,local);
    });
    return {result,primary,adaptive,fits};
  };
  let warm;
  try{
    warm=await search((batch,local)=>pool.run(batch,local));
    assert.equal(pool.workers.length,2);
  }finally{await pool.dispose();}
  assert.deepEqual(warm.result,serial);
  const options=plans.recommendedOptions;
  t.mock.method(plans,'recommendedOptions',(...values)=>options(...values).filter(o=>o.fallback));
  const cold=await search((_,local)=>local());
  assert(cold.adaptive.length>warm.adaptive.length&&warm.adaptive.length>0);
  assert.deepEqual(warm.adaptive,cold.adaptive.filter(key=>!warm.primary.has(key)));
  const unordered=key=>key.split(',').sort().join(','),sets=new Set([...warm.primary].map(unordered));
  assert(warm.adaptive.some(key=>sets.has(unordered(key))),'a different flagship or order needs its own fit');
  assert.deepEqual(warm.fits,cold.fits);
  assert.deepEqual(warm.result.search,cold.result.search);
  assert.deepEqual(warm.result.recommendations,cold.result.recommendations);
  assert.deepEqual(store,before);
});

function fixedFleet(){
  const store=fixture(),fixedShipIds=[1,2,3,4,5,6];
  for(const id of fixedShipIds)store.const.$ships[id].api_stype=8;
  const heldSlots=[{id:1,pin:true,slots:[-1,-1],keep:{0:true}}];
  return {store,args:{area:'2-4',fixedShipIds,heldSlots}};
}

test('a fully reused fleet gets fresh adaptive path evidence and no preset annotations',async()=>{
  const {store,args}=fixedFleet();
  let preset,passes=0,dispatched=0;
  const result=await recommendNormalFleetParallel(store,args,(batch,local)=>{
    if(batch.kind==='hulls'&&++passes===2){
      // Simulate later coordinator annotations on a returned worker row.
      preset.route=null;preset.donorShipIds.push(999);preset.fleetOrderReason='preset';
      preset.preparedPaths=[['fallback:2-4:boss:default',{eligible:false}]];
    }
    if(batch.kind!=='seeds')return local();
    dispatched+=batch.items.length;
    const rows=structuredClone(local());preset=rows[0].candidate;return rows;
  });
  assert.equal(passes,2);assert.equal(dispatched,1);
  assert.equal(result.search.evaluated,1);
  const option=result.routeResults.find(o=>o.fallback),row=result.recommendations[0];
  assert.equal(option.status,'available');assert.equal(row.routeKey,option.key);
  assert(Math.abs(option.chance.probability-.035)<1e-9);
  assert.deepEqual(row.donorShipIds,[]);assert.equal(row.fleetOrder,undefined);
});

test('adaptive ordinary equipment trials skip only the same ordered input and recompute route evidence',async t=>{
  const {store,args}=fixedFleet(),sent=[];
  const search=()=>recommendNormalFleetParallel(store,args,(batch,local)=>{
    if(batch.kind==='gear')sent.push([Boolean(batch.routes[0].fallback),batch.items.length]);
    return local();
  });
  const reused=await search();
  assert.deepEqual(sent,[[false,1]]);
  const options=plans.recommendedOptions;
  t.mock.method(plans,'recommendedOptions',(...values)=>options(...values).filter(o=>o.fallback));
  const cold=await search();
  assert.deepEqual(sent,[[false,1],[true,1]]);
  assert.deepEqual(reused.recommendations,cold.recommendations);
  assert.deepEqual(reused.search,cold.search);
});

test('failed initial fits and a changed hold are not reused',async()=>{
  for(const rejected of [true,false]){
    const {store,args}=fixedFleet();let passes=0,dispatched=0,adaptiveGear=0;
    const result=await recommendNormalFleetParallel(store,args,(batch,local)=>{
      if(batch.kind==='hulls'&&++passes===2&&!rejected)args.heldSlots[0].keep[1]=true;
      if(batch.kind==='gear'&&passes===2)adaptiveGear+=batch.items.length;
      if(batch.kind==='seeds'){
        dispatched+=batch.items.length;
        if(rejected&&passes===1)return batch.items.map(()=>({candidate:null,paths:[]}));
      }
      return local();
    });
    assert.equal(dispatched,2);assert.equal(result.search.evaluated,1);
    assert.equal(adaptiveGear,1);
    assert(result.recommendations[0].routeKey.startsWith('fallback:'));
  }
});
