#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const {isAbsolute}=require('node:path');
const {parseArgs}=require('node:util');
const {evaluateRoute}=require('../../src/domain/combat/route_estimate');
const {createRouteSession}=require('../../native/combat/route.cjs');
const {listDevices}=require('../../native/combat/runner.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {routeMetrics,assertRouteMetrics}=require('../../native/combat/route_metrics.cjs');
const {routeCandidates}=require('./route-cases.cjs');

const threads=6,seeds=[7,123,0x31415926],warmSeed=0x72a5;
const now=()=>performance.now(),fixedClock=()=>0,round=n=>Number(n.toFixed(4));
const counters=['sent','received','frames','expandedBytes'],times=['prepareMs','packMs','exchangeMs','checkMs'];

// One single-threaded pass per seed and sample budget. Read the clock at
// each fleet-count boundary, so smaller groups are real timed prefixes.
function baseline(candidates,seed,samples,sizes){
  const rows=[],elapsed=new Map(),start=now();
  for(const {store,scheme,profile,options} of candidates){
    const series={runs:new Map(),includeThreats:false};
    const result=evaluateRoute(store,scheme,profile,{...options,seed,samples},series);
    rows.push({result,context:series.runs.get(profile)});
    if(sizes.includes(rows.length))elapsed.set(rows.length,now()-start);
  }
  return {samples,rows,elapsed};
}

function references(candidates,seed,counts,sizes){
  const runs=counts.map(samples=>baseline(candidates,seed,samples,sizes));
  // Public diagnostics omit raw progress. Replay once, outside all timers,
  // using only JS preparation, and verify every shorter prefix against JS.
  for(const [i,{name}] of candidates.entries()){
    const {context}=runs.at(-1).rows[i];
    assert(context,name);
    const history=routeReference(context,seed,counts.at(-1));
    for(const {samples,rows} of runs){
      const {result}=rows[i];
      assert.equal(result.status,'estimated',name);
      assert.equal(result.samples,samples,name);
      const metrics=routeMetrics(context,history.slice(0,samples));
      assertRouteMetrics(metrics,result);
      rows[i]={result,metrics};
    }
  }
  return runs.flatMap(({samples,rows,elapsed})=>sizes.map(size=>({
    input:{candidates:candidates.slice(0,size),seed,samples},expected:rows.slice(0,size),jsMs:elapsed.get(size)
  })));
}

function verify({result,metrics},expected){
  assertRouteMetrics(metrics,result);
  assert.deepEqual(result.path,expected.result.path);
  assert.deepEqual(result.diagnostics,expected.result.diagnostics);
  // Includes objectiveProgress, squaredProgress and both even/odd batches.
  assert.deepEqual(metrics,expected.metrics);
}

async function measure(session,backend,{input,expected},many,start=now()){
  const {candidates,seed,samples}=input,responses=[];
  if(many)responses.push(await session.runMany(input));
  else for(const candidate of candidates)responses.push(await session.run({...candidate,seed,samples}));
  const totalMs=now()-start;
  // Admission, private copies, JS pilot, transport and native result checks
  // are timed. Only comparisons with the independent JS oracle are excluded.
  const totals={totalMs};
  for(const {backend:actual,failures,transfer} of responses){
    assert.equal(actual,backend,'Unexpected route fallback');
    assert.deepEqual(failures,[]);
    for(const key of counters)assert(Number.isSafeInteger(transfer[key])&&transfer[key]>0,key);
    for(const key of times)assert(Number.isFinite(transfer[key])&&transfer[key]>=0,key);
    for(const key of [...counters,...times])totals[key]=(totals[key]??0)+transfer[key];
  }
  const fleets=many?responses[0].fleets:responses;
  assert.equal(fleets.length,expected.length);
  assert(many?totals.frames<=fleets.length:totals.frames===fleets.length);
  for(const [i,row] of expected.entries())verify(fleets[i],row);
  return totals;
}

function summarize(runs){
  const medians={};
  for(const key of Object.keys(runs[0])){
    const sorted=runs.map(row=>row[key]).sort((a,b)=>a-b);
    medians[key]=round(sorted[sorted.length>>1]);
  }
  return {medians,runs:runs.map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,round(v)])))};
}

async function measureDevice(dir,gpu,warm,groups){
  const backend=gpu===null?'cpu':'gpu',config={dir,gpu,threads,idleMs:0};
  const rows=groups[0].map(({input})=>({candidates:input.candidates.length,samples:input.samples,js:[],single:[],batch:[]}));
  // Separate children and caches receive identical fleets in identical order.
  // Only the first group includes construction and cold process startup.
  const start=now(),single=createRouteSession(config);
  let batch;
  try{
    const cold={jsMs:round(warm.jsMs),single:await measure(single,backend,warm,false,start)};
    const t=now();
    batch=createRouteSession(config);
    cold.batch=await measure(batch,backend,warm,true,t);
    for(const [roundIndex,group] of groups.entries()){
      for(const [i,job] of group.entries()){
        const row=rows[i];
        row.js.push({totalMs:job.jsMs});
        // Alternate which method goes first without overlapping work.
        for(const many of (roundIndex+i)%2?[true,false]:[false,true]){
          const run=await measure(many?batch:single,backend,job,many);
          (many?row.batch:row.single).push(run);
        }
        assert.equal(row.single.at(-1).expandedBytes,row.batch.at(-1).expandedBytes);
      }
    }
    return {backend,gpu,cold,rows:rows.map(({candidates,samples,js,single,batch})=>({
      candidates,samples,js:summarize(js),single:summarize(single),batch:summarize(batch)
    }))};
  }finally{await Promise.all([single.close(),batch?.close()]);}
}

async function main(){
  const {values:{dir,device,quick}}=parseArgs({options:{dir:{type:'string'},device:{type:'string'},quick:{type:'boolean'}}});
  if(!dir||!isAbsolute(dir))throw Error('Expected --dir <absolute build directory> [--device cpu|N] [--quick]');
  const devices=device==='cpu'?[]:await listDevices(dir);
  let selected=[null,...devices.keys()];
  if(device!=null&&device!=='cpu'){
    if(!/^(0|[1-9]\d*)$/.test(device)||Number(device)>=devices.length)throw Error('Invalid GPU index');
    selected=[Number(device)];
  }
  const sizes=quick?[16]:[16,32,64],counts=quick?[64]:[64,256,1024];
  const candidates=routeCandidates(sizes.at(-1));
  for(const row of candidates)Object.assign(row.options,{now:fixedClock,recordNodeVictories:true});
  const [warm]=references(candidates.slice(0,16),warmSeed,[64],[16]);
  const groups=seeds.map(seed=>references(candidates,seed,counts,sizes));
  const report={node:process.version,threads,seeds,rounds:seeds.length,sizes,counts,
    coldInput:{candidates:16,samples:64,seed:warmSeed},devices:[]};
  for(const gpu of selected)report.devices.push(await measureDevice(dir,gpu,warm,groups));
  // No device names, paths, process IDs, raw fixtures or battle results.
  console.log(JSON.stringify(report));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
