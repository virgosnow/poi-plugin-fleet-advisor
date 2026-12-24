'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {evaluateRoute}=require('../../src/domain/combat/route_estimate');
const {COMPARISON}=require('../../src/domain/combat/forecast_samples');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {createRouteSession}=require('../../native/combat/route.cjs');
const {assertRouteMetrics}=require('../../native/combat/route_metrics.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR,seed=17,samples=COMPARISON;
const order=[0,1,2,3,4,1],swapped=[4,1,3,2,1,0];

function candidates(){
  return routeCases().map(row=>{
    const {store,scheme,profile,options}=structuredClone(row);
    return {store,scheme,profile,options:{...options,now:()=>0}};
  });
}
function reference({store,scheme,profile,options},seed,samples,checkpoints){
  return evaluateRoute(store,scheme,profile,{...options,seed,samples,checkpoints,recordNodeVictories:true},
    {runs:new Map(),includeThreats:false});
}
function jsFleets(request){
  return request.candidates.map(c=>({result:reference(c,request.seed,request.samples)}));
}
function checkNative(row,backend,expected){
  assert.equal(row.backend,backend,JSON.stringify(row.failures));
  assert.deepEqual(row.failures,[]);
  assert.equal(row.fleets.length,expected.length);
  for(const [i,{result,metrics}] of row.fleets.entries()){
    const {js,checkpoint}=expected[i],{elapsedMs,...publicResult}=js;
    assert.deepEqual(result,publicResult,`fleet ${i}`);
    assertRouteMetrics(metrics,js);
    for(const key of ['objectiveProgress','squaredProgress','batches'])assert.deepEqual(metrics[key],checkpoint[key],`fleet ${i}: ${key}`);
  }
  for(const key of ['sent','received','frames','expandedBytes'])assert(Number.isSafeInteger(row.transfer[key])&&row.transfer[key]>0,key);
  for(const key of ['prepareMs','packMs','exchangeMs','checkMs'])assert(Number.isFinite(row.transfer[key])&&row.transfer[key]>=0,key);
}

test('route batches accept 1 through 64 candidates and preserve duplicate JS results',async()=>{
  const session=createRouteSession({threads:6,idleMs:0}),[a]=candidates(),request={seed,samples:32};
  try{
    for(const n of [0,65])await assert.rejects(session.runMany({...request,candidates:Array(n).fill(a)}),RangeError);
    const expected=jsFleets({...request,candidates:[a]});
    for(const n of [1,64]){
      const row=await session.runMany({...request,candidates:Array(n).fill(a)});
      assert.equal(row.backend,'js');assert.deepEqual(row.fleets,Array(n).fill(expected[0]));
    }
  }finally{await session.close();}
});

test('one unknown route sends all candidates to JS without dispatch or prefix-only estimates',async t=>{
  const [a,b,c]=candidates();b.profile.selectedPathsVerified=false;
  const request={candidates:[a,b,c],seed,samples},expected=jsFleets(request);
  assert.deepEqual(expected.map(f=>f.result.status),['estimated','unknown','estimated']);
  const run=t.mock.method(Runner.prototype,'runRoutes');
  const session=createRouteSession({dir:__dirname,gpu:0,threads:6,idleMs:0});
  try{
    const row=await session.runMany(request);
    assert.equal(row.backend,'js');assert.deepEqual(row.fleets,expected);
    assert.deepEqual(row.failures.map(f=>f.backend),['prepare']);assert.equal(run.mock.callCount(),0);
  }finally{await session.close();}
});

test('queued route batches snapshot inputs per seed, cancel independently and drain on close',async()=>{
  const list=candidates(),request={candidates:order.map(i=>list[i]),seed,samples},next={...request,seed:123};
  const expected=[jsFleets(request),jsFleets(next)];assert.notDeepEqual(expected[0],expected[1]);
  assert(expected.flat().every(({result})=>result.status==='estimated'&&result.samples===samples));
  const session=createRouteSession({threads:6,idleMs:0}),controller=new AbortController();
  try{
    await assert.rejects(session.runMany({...request,signal:AbortSignal.abort()}),{name:'AbortError'});
    const first=session.runMany(request),pending=session.runMany({...request,signal:controller.signal}),last=session.runMany(next);
    controller.abort();list[0].scheme.ships.length=0;list[1].profile.routePaths.length=0;request.candidates.reverse();
    const done=session.close();assert.equal(session.close(),done);
    await assert.rejects(pending,{name:'AbortError'});
    await assert.rejects(session.runMany(request),/closed/);
    const rows=await Promise.all([first,last]);await done;
    assert.deepEqual(rows.map(row=>row.fleets),expected);
  }finally{await session.close();}
});

if(dir){
  test('five mixed paths, repeated fleets, seed changes and permutations match JS on CPU and every GPU',async()=>{
    const list=candidates();assert.equal(list.length,5);
    const gold=seed=>list.map(c=>{
      const checkpoints={},js=reference(c,seed,samples,checkpoints);
      assert.equal(js.status,'estimated');
      return {js,checkpoint:checkpoints[js.path.join('>')]};
    });
    const first=gold(seed),second=gold(0xffffffff);
    for(const gpu of [undefined,...(await listDevices(dir)).keys()]){
      const session=createRouteSession({dir,gpu,threads:6,idleMs:0});
      try{
        for(const [indices,value,expected] of [[order,seed,first],[order,0xffffffff,second],[swapped,seed,first],[[1],seed,first]]){
          const row=await session.runMany({candidates:indices.map(i=>list[i]),seed:value,samples});
          checkNative(row,gpu==null?'cpu':'gpu',indices.map(i=>expected[i]));
        }
      }finally{await session.close();}
    }
  });

  for(const fault of ['second fleet prefix','truncated reply'])test(`${fault} discards the entire native route batch`,async t=>{
    const request={candidates:candidates().slice(0,3),seed,samples},expected=jsFleets(request);
    const original=Runner.prototype.runRoutes;
    const run=t.mock.method(Runner.prototype,'runRoutes',async function(frame,opts){
      const words=await original.call(this,frame,opts);
      if(fault==='truncated reply')return words.subarray(0,words.length-1);
      // Damage attribution is checked by the JS prefix, not by aggregate HP totals.
      words[frame.members[1].offset+12]++;
      return words;
    });
    const session=createRouteSession({dir,threads:6,idleMs:0});
    try{
      const row=await session.runMany(request);
      assert.equal(row.backend,'js');assert.deepEqual(row.fleets,expected);
      assert.deepEqual(row.failures.map(f=>f.backend),['cpu']);
      assert.match(row.failures[0].reason,fault==='truncated reply'?/length|truncat/i:/prefix/i);
      const again=await session.runMany(request);
      assert.equal(again.backend,'js');assert.deepEqual(again.fleets,expected);
      assert(again.failures[0].disabled);assert.equal(run.mock.callCount(),1);
    }finally{await session.close();}
  });

  test('aborting a live route batch does not retry or disable the device for the next job',async t=>{
    const request={candidates:candidates().slice(0,2),seed,samples},controller=new AbortController();
    const original=Runner.prototype.runRoutes,options=[];
    t.mock.method(Runner.prototype,'runRoutes',async function(frame,opts){
      options.push(opts);
      const pending=original.call(this,frame,opts);
      if(options.length===1)controller.abort();
      return pending;
    });
    const gpu=(await listDevices(dir)).length?0:undefined,session=createRouteSession({dir,gpu,threads:6,idleMs:0});
    try{
      await assert.rejects(session.runMany({...request,signal:controller.signal,timeoutMs:45000}),{name:'AbortError'});
      assert.equal(options.length,1);assert.equal(options[0].signal,controller.signal);assert.equal(options[0].timeoutMs,45000);
      const row=await session.runMany(request);
      assert.equal(row.backend,gpu==null?'cpu':'gpu');assert.deepEqual(row.failures,[]);
      assert.deepEqual(row.fleets.map(f=>f.result.diagnostics),jsFleets(request).map(f=>f.result.diagnostics));
    }finally{await session.close();}
  });
}
