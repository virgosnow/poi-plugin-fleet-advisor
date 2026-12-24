'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const {simulateRoute,prepareRoute}=require('../../native/combat/route.cjs');
const {routePacket,unpackRoute,summarizeRoute,STEP}=require('../../native/combat/route_packet.cjs');
const {routeMetrics}=require('../../native/combat/route_metrics.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {createReuse}=require('../../native/combat/reuse.cjs');
const dir=process.env.FA_COMBAT_DIR;
function fixture(){
  const c=structuredClone(routeCases()[1]);
  return {...c,options:{...c.options,now:()=>0},seed:17,samples:256,threads:6};
}

test('unknown readings, adaptive runs and multiple paths use the complete JS result, never a prefix',async()=>{
  for(const mutate of [c=>{c.profile.selectedPathsVerified=false;},c=>{c.options.adaptive=true;},
    c=>{c.profile.routePaths.push(structuredClone(c.profile.routePaths[0]));},c=>{c.samples=1;}]){
    const c=fixture();mutate(c);
    const expected=await simulateRoute(c),actual=await simulateRoute({...c,dir:__dirname});
    assert.equal(actual.backend,'js');assert.deepEqual(actual.result,expected.result);
    assert.deepEqual(actual.failures.map(f=>f.backend),['prepare']);
    if(actual.result.status==='estimated')assert.equal(actual.result.samples,c.samples);
    else assert.equal(actual.result.status,'unknown');
  }
});
test('missing executables fall back as a whole and cancellation never retries',async()=>{
  const c=fixture(),expected=await simulateRoute(c);
  const actual=await simulateRoute({...c,dir:__dirname,gpu:0});
  assert.equal(actual.backend,'js');assert.deepEqual(actual.result,expected.result);
  assert.deepEqual(actual.failures.map(f=>f.backend),['gpu','cpu']);
  await assert.rejects(simulateRoute({...c,dir:__dirname,signal:AbortSignal.abort()}),{name:'AbortError'});
});
test('route preparation selects wide output for advanced bases and combined nodes and isolates changed inputs',()=>{
  const c=fixture(),{context}=prepareRoute(c,c.seed,c.samples),reuse=createReuse();
  const a=routePacket(context,c.seed,c.samples,reuse);
  const b=routePacket(context,c.seed,c.samples,reuse);
  assert.deepEqual(a.data,b.data);assert(reuse.stats.table.hits>0);
  context.steps[0].prep.foes[0].armor++;
  const changed=routePacket(context,c.seed,c.samples,reuse);
  assert.notDeepEqual(a.data,changed.data);
  assert.deepEqual(changed.data,routePacket(context,c.seed,c.samples).data);
  for(const {prepared:prep} of [require('../../tools/bench/advanced-base-cases.cjs').advancedBaseCases()[0],
    require('../../tools/bench/enemy-combined-cases.cjs').enemyCombinedCases()[0]]){
    const step={prep,alternatives:[],id:'X',target:true,supplyBefore:{fuel:1},ammo:1};
    const route={steps:[step],fleet:prep.allies,path:['X']};
    assert.equal(routePacket(route,7,32).data[1],2);
    step.prep={...prep,blockingReasonCodes:['unknown']};
    assert.equal(routePacket(route,7,32),null);
  }
});
if(dir){
  test('streamed metrics, details, qualification and FAPT timing agree on mixed morale and edge cases',async()=>{
    const edges=edgeCases(),night=edges[0].context;
    night.steps[0].prep.includeNight=true;
    night.steps[0].plan=require('../../src/domain/combat/combat_battle').scenarioPlan(night.steps[0].prep);
    night.fleet.forEach((ship,i)=>ship.condition=[19,28,29,32,33,53][i]);
    const devices=await listDevices(dir);
    for(const args of [['--cpu','6'],...devices.map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const {context,name} of edges){
          const request=routePacket(context,7,256),expected=routeReference(context,7,256);
          if(context===night)assert(expected.some(j=>j.steps[1]?.ammoByShip?.[0]===2*(.55-.24)));
          const timed=await runner.runRoute(request,{profile:true});
          const {computeMs,validateMs,uploadMs,downloadMs}=runner.lastProfile;
          for(const ms of [computeMs,validateMs,uploadMs,downloadMs])assert(Number.isFinite(ms)&&ms>=0);
          if(args[0]==='--cpu'){assert.equal(uploadMs,0);assert.equal(downloadMs,0);}
          const words=await runner.runRoute(request);
          assert.deepEqual(words,timed);assert.equal(runner.lastProfile,null);
          const {metrics,probe}=summarizeRoute(request,words,32);
          assert.deepEqual(probe,expected.slice(0,32),name);
          assert.deepEqual(metrics,routeMetrics(context,expected),name);
          assert.deepEqual(unpackRoute(request,words),expected,name);
        }
      }finally{await runner.close();}
    }
  });
  test('the offline API isolates mutable inputs and retains the full requested sample count',async()=>{
    const c=fixture(),{result:{elapsedMs,...expected}}=await simulateRoute(c);
    const pending=simulateRoute({...c,dir,detail:true});
    c.profile.routePaths[0].nodes.length=0;c.scheme.ships.length=0;
    const actual=await pending;
    assert.equal(actual.backend,'cpu');assert.equal(actual.scope,'fixed-path');
    assert.deepEqual(actual.result,expected);assert.equal(actual.journeys.length,c.samples);
  });
  test('bad prefix, truncation, late morale corruption and timeout discard all output',async t=>{
    const c=fixture(),expected=await simulateRoute(c),original=Runner.prototype.runRoute;
    let corrupt;
    t.mock.method(Runner.prototype,'runRoute',async function(req,opts){
      if(corrupt==='timeout')return original.call(this,req,{...opts,timeoutMs:1});
      const words=await original.call(this,req,opts);
      if(corrupt==='truncated')return words.subarray(1);
      if(corrupt==='prefix')words[12]++;
      else words[STEP*2*200+40]++;
      return words;
    });
    for(corrupt of ['prefix','truncated','late','timeout']){
      const actual=await simulateRoute({...c,dir});
      assert.equal(actual.backend,'js',corrupt);assert.deepEqual(actual.result,expected.result);
      assert.match(actual.failures[0].reason,/prefix|output length|morale|timeout/);
    }
  });
  test('GPU failure closes the child before CPU retry; abort during dispatch does not retry',async t=>{
    const c=fixture(),original=Runner.prototype.runRoute;
    const calls=[];
    t.mock.method(Runner.prototype,'runRoute',function(req,opts){
      if(calls.length)assert.notEqual(calls.at(-1).child.exitCode,null);
      calls.push(this);return original.call(this,req,opts);
    });
    const result=await simulateRoute({...c,dir,gpu:99999});
    assert.equal(result.backend,'cpu');assert.deepEqual(result.failures.map(f=>f.backend),['gpu']);
    assert.equal(calls.length,2);
    const controller=new AbortController(),pending=simulateRoute({...c,dir,gpu:0,signal:controller.signal});
    controller.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(calls.length,3);
  });
}
