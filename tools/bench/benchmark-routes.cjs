#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const {isDeepStrictEqual}=require('node:util');
const {evaluateRoute}=require('../../src/domain/combat/route_estimate');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {prepareRoute,qualifyRoute,checkRoute,simulateRoute}=require('../../native/combat/route.cjs');
const {routePacket,unpackRoute,summarizeRoute}=require('../../native/combat/route_packet.cjs');
const {routeMetrics,assertRouteMetrics}=require('../../native/combat/route_metrics.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {createReuse}=require('../../native/combat/reuse.cjs');
const {routeCases}=require('./route-cases.cjs');
const {edgeCases}=require('./route-edge-cases.cjs');
const now=()=>performance.now(),round=n=>Number(n.toFixed(4));
const median=values=>round(values.slice().sort((a,b)=>a-b)[values.length>>1]);
const seed=7,rounds=5;
function reference(input,samples){
  const {store,scheme,profile,options}=input;
  const js=evaluateRoute(store,scheme,profile,{...options,seed,samples,now:()=>0,recordNodeVictories:true},
    {runs:new Map(),includeThreats:false});
  assert.equal(js.status,'estimated');assert.equal(js.samples,samples);
  return js;
}
function prepare(input,samples){
  const copy=structuredClone(input);
  copy.options.now=()=>0;
  const {context,js,reason}=prepareRoute(copy,seed,samples);
  assert(context,reason);
  return {context,js};
}
async function verify(runner,inputs,samples){
  const checked=[];
  for(const input of inputs){
    const context=input.context??prepare(input,samples).context;
    const request=routePacket(context,seed,samples),expected=routeReference(context,seed,samples);
    const words=await runner.runRoute(request),actual=unpackRoute(request,words);
    let visits=0;
    for(const [i,row] of actual.entries()){
      assert(isDeepStrictEqual(row,expected[i]),`${input.name} sample ${i}`);
      visits+=row.steps.filter(s=>!s.result.stopped).length;
    }
    const metrics=routeMetrics(context,actual);
    assert.deepEqual(summarizeRoute(request,words).metrics,metrics);
    if(!input.context)assertRouteMetrics(metrics,reference(input,samples));
    checked.push({name:input.name,samples,visits,journeys:metrics.journeys,target:metrics.target});
  }
  return checked;
}

// Time a normal request before the separate instrumented replay. Events on a
// profiling queue are not a decomposition of wall time on the default queue.
async function measure(runner,input,samples){
  const runs=[],reuse=createReuse();
  for(let i=0;i<=rounds;i++){
    let js,jsMs;
    const baseline=()=>{const start=now();js=reference(input,samples);jsMs=now()-start;};
    if(i%2)baseline();
    const start=now(),prep=prepare(input,samples),t1=now();
    const request=routePacket(prep.context,seed,samples),t2=now();
    const expected=qualifyRoute(prep.context,prep.js,seed),t3=now();
    const words=await runner.runRoute(request),t4=now();
    const {metrics}=checkRoute(request,words,expected),end=now();
    const {sent,received}=runner.lastTransfer;
    if(!(i%2))baseline();
    assertRouteMetrics(metrics,js);
    const beforeReuse=now(),cached=routePacket(prep.context,seed,samples,reuse),afterReuse=now();
    assert.deepEqual(cached.data,request.data);
    const a=now(),timed=await runner.runRoute(request,{profile:true}),b=now();
    assert.deepEqual(timed,words);
    if(i)runs.push({jsMs,prepareMs:t1-start,compileMs:t2-t1,qualifyMs:t3-t2,exchangeMs:t4-t3,
      checkAndAggregateMs:end-t4,totalMs:end-start,recompileHitMs:afterReuse-beforeReuse,
      profiledExchangeMs:b-a,...runner.lastProfile,sent,received});
  }
  const medians=Object.fromEntries(Object.keys(runs[0]).map(key=>[key,median(runs.map(r=>r[key]))]));
  return {name:input.name,samples,medians,runs:runs.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,round(v)])))};
}
async function main(){
  if(process.argv[2]!=='--dir'||process.argv.length!==4)throw Error('Expected --dir <absolute build directory>');
  const dir=process.argv[3],inputs=routeCases(),edges=edgeCases(),devices=await listDevices(dir);
  const report={seed,rounds,js:process.version,devices:[]};
  for(const [i,name] of ['CPU x6',...devices].entries()){
    const args=i?['--gpu',String(i-1)]:['--cpu','6'];
    const first=inputs.at(-1),samples=4096,context=prepare(first,samples).context;
    const packet=routePacket(context,seed,samples),start=now(),runner=new Runner(dir,args);
    try{
      const words=await runner.runRoute(packet),firstExchangeMs=round(now()-start);
      assertRouteMetrics(summarizeRoute(packet,words).metrics,reference(first,samples));
      const checked=await verify(runner,inputs.concat(edges),samples),rows=[];
      for(const count of [64,256,1024,4096])for(const c of inputs)rows.push(await measure(runner,c,count));
      report.devices.push({name,firstExchangeMs,checked,rows});
    }finally{await runner.close();}
    // Actual one-shot API includes private input copy, prefix and process exit.
    const totals=[];
    for(let n=0;n<3;n++){
      const start=now(),actual=await simulateRoute({...first,options:{...first.options,now:()=>0},
        dir,gpu:i?i-1:null,threads:6,seed,samples});
      totals.push(round(now()-start));
      assert.equal(actual.backend,i?'gpu':'cpu',JSON.stringify(actual.failures));
      assertRouteMetrics(actual.metrics,reference(first,samples));
    }
    report.devices.at(-1).oneShotMs=totals;
    console.error(`${name}: ${inputs.length+edges.length} fixtures verified; ${rounds} timed repetitions`);
  }
  console.log(JSON.stringify(report,null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
