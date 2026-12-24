#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const {isAbsolute}=require('node:path');
const {evaluateRoute}=require('../../src/domain/combat/route_estimate');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {prepareRoute,qualifyRoute,checkRoute,createRouteSession}=require('../../native/combat/route.cjs');
const {routePacket,summarizeRoute}=require('../../native/combat/route_packet.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {routeMetrics,assertRouteMetrics}=require('../../native/combat/route_metrics.cjs');
const {routeCases}=require('./route-cases.cjs');
const {edgeCases}=require('./route-edge-cases.cjs');

const seeds=[7,123,19,0x31415926,0xffffffff],counts=[64,256,1024,4096],threads=6;
const now=()=>performance.now(),fixedClock=()=>0,round=n=>Number(n.toFixed(4));
function median(values){
  if(!values.length)return null;
  const a=values.slice().sort((x,y)=>x-y),i=a.length>>1;
  return round(a.length%2?a[i]:(a[i-1]+a[i])/2);
}
function transfer({sent,received,reseed,compact},wantCompact,allowReplay){
  assert(Number.isSafeInteger(sent)&&sent>0&&Number.isSafeInteger(received)&&received>0);
  assert.equal(compact,wantCompact);
  assert.equal(typeof reseed,'boolean');
  if(!allowReplay)assert.equal(reseed,false,'Unexpected replay after a full load or fleet change');
  return {sent,received,reseed,compact};
}
function summarize(runs){
  const hits=runs.filter(r=>r.reseed);
  return {medianTotalMs:median(runs.map(r=>r.totalMs)),medianSent:median(runs.map(r=>r.sent)),
    medianReceived:median(runs.map(r=>r.received)),reseedHits:hits.length,
    medianHitMs:median(hits.map(r=>r.totalMs)),medianMissMs:median(runs.filter(r=>!r.reseed).map(r=>r.totalMs)),runs};
}

// One public JS evaluation per input, shared by all devices. No saved series,
// checkpoints, routeReference journeys or native preparation in the baseline.
function baseline(fixture,seed,samples){
  const {store,scheme,profile,options}=fixture,start=now();
  const js=evaluateRoute(store,scheme,profile,{...options,now:fixedClock,seed,samples,recordNodeVictories:true},
    {runs:new Map(),includeThreats:false});
  const totalMs=round(now()-start);
  assert.equal(js.status,'estimated',fixture.name);assert.equal(js.samples,samples);
  return {fixture,seed,samples,js,totalMs};
}

// The previous persistent FAP1 path: only the child survives between calls.
// The private copy, JS pilot, fresh compilation and both checks are paid here.
async function fap1(runner,{fixture,seed,samples,js},start=now()){
  const copy=structuredClone(fixture);
  copy.options.now=fixedClock;
  const prep=prepareRoute(copy,seed,samples);
  assert(prep.context,prep.reason);
  const req=routePacket(prep.context,seed,samples);
  assert(req,fixture.name);
  const expected=qualifyRoute(prep.context,prep.js,seed);
  const words=await runner.runRoute(req);
  const {metrics}=checkRoute(req,words,expected),totalMs=round(now()-start);
  assertRouteMetrics(metrics,js);
  return {totalMs,...transfer(runner.lastTransfer,false,false)};
}
async function resident(session,backend,{fixture,seed,samples,js},detail,repeated,start=now()){
  const actual=await session.run({...fixture,seed,samples,options:{...fixture.options,now:fixedClock},detail});
  const totalMs=round(now()-start);
  assert.equal(actual.backend,backend,`${fixture.name}: unexpected backend ${actual.backend}`);
  assert.deepEqual(actual.failures,[]);
  assertRouteMetrics(actual.metrics,js);
  assertRouteMetrics(actual.metrics,actual.result);
  assert.deepEqual(actual.result.path,js.path);
  if(detail)assert.equal(actual.journeys.length,samples);
  return {totalMs,...transfer(actual.transfer,!detail,repeated)};
}

// Synthetic contexts cannot enter evaluateRoute. Only these correctness checks
// use full JS histories; compare the compact tail via all aggregate fields.
async function verifyEdges(runner,edges){
  const checked=[],samples=4096;
  for(const {name,context} of edges){
    const runs=[];
    for(const seed of seeds.slice(0,2)){
      const req=routePacket(context,seed,samples);
      assert(req,name);
      const words=await runner.runRoute(req,{resident:true,compact:true});
      const {metrics,probe}=summarizeRoute(req,words,64,true);
      const expected=routeReference(context,seed,samples);
      assert.deepEqual(probe,expected.slice(0,64),name);
      assert.deepEqual(metrics,routeMetrics(context,expected),name);
      runs.push({seed,...transfer(runner.lastTransfer,true,runs.length>0)});
    }
    checked.push({name,samples,runs});
  }
  return checked;
}

async function measureDevice(dir,gpu,groups,edges){
  const backend=gpu==null?'cpu':'gpu',args=['--'+backend,String(gpu??threads)];
  const coldInput=groups.at(-1).at(-1),coldFap1=[],coldSession=[];
  const rows=groups.flat().map(inputs=>({name:inputs[0].fixture.name,samples:inputs[0].samples,
    fap1:[],first:[],nextSeed:[],switchFleet:[],detailFirst:[],detailNextSeed:[]}));
  let checked;
  for(let i=0;i<seeds.length;i++){
    // New children once per round, not once per input. Measure construction
    // through the first checked result, excluding shutdown and JS comparison.
    const start=now(),runner=new Runner(dir,args);
    let session;
    try{
      coldFap1.push(await fap1(runner,coldInput[i],start));
      const t=now();
      session=createRouteSession({dir,gpu,threads,idleMs:0});
      coldSession.push(await resident(session,backend,coldInput[i],false,false,t));
      for(const [g,group] of groups.entries()){
        const offset=g*group.length,next=(i+1)%seeds.length;
        // Rotate the next seed so all columns contain exactly the same five
        // inputs. Store by seed, not call order. A new draw can change the set
        // of table rows: report such misses, never label them replay hits.
        for(const [k,inputs] of group.entries()){
          const row=rows[offset+k];
          row.fap1[i]=await fap1(runner,inputs[i]);
          row.first[i]=await resident(session,backend,inputs[i],false,false);
          row.nextSeed[next]=await resident(session,backend,inputs[next],false,true);
        }
        // Revisit already compiled fleets in order, including the same-path
        // 1-1 and 1-5 pairs. The preceding resident fleet must be evicted.
        for(const [k,inputs] of group.entries()){
          rows[offset+k].switchFleet[i]=await resident(session,backend,inputs[i],false,false);
        }
        for(const [k,inputs] of group.entries()){
          const row=rows[offset+k];
          row.detailFirst[i]=await resident(session,backend,inputs[i],true,false);
          row.detailNextSeed[next]=await resident(session,backend,inputs[next],true,true);
        }
      }
      if(!i)checked=await verifyEdges(runner,edges);
    }finally{
      try{await session?.close();}finally{assert.equal(await runner.close(),0);}
    }
  }
  assert(rows.some(r=>r.nextSeed.some(run=>run.reseed)),'No compact replay observed');
  assert(rows.some(r=>r.detailNextSeed.some(run=>run.reseed)),'No detail replay observed');
  return {backend,gpu,cold:{name:coldInput[0].fixture.name,samples:coldInput[0].samples,
    fap1:summarize(coldFap1),session:summarize(coldSession)},checked,
    rows:rows.map(({name,samples,...columns})=>({name,samples,...Object.fromEntries(
      Object.entries(columns).map(([key,runs])=>[key,summarize(runs)]))}))};
}

async function main(){
  const dir=process.argv[3];
  if(process.argv.length!==4||process.argv[2]!=='--dir'||!isAbsolute(dir))throw Error('Expected --dir <absolute build directory>');
  const devices=await listDevices(dir),fixtures=routeCases(),edges=edgeCases();
  assert.equal(fixtures.length,5);assert.equal(edges.length,5);
  // Warm up the JS battle paths before timing small batches; exclude this
  // pass so the first device is not compared to a cold baseline.
  for(const fixture of fixtures)baseline(fixture,0x72a5,4096);
  const groups=counts.map(samples=>fixtures.map(fixture=>seeds.map(seed=>baseline(fixture,seed,samples))));
  const report={node:process.version,threads,seeds,rounds:seeds.length,counts,js:groups.flat().map(inputs=>{
    const totalMs=inputs.map(r=>r.totalMs);
    return {name:inputs[0].fixture.name,samples:inputs[0].samples,medianTotalMs:median(totalMs),totalMs};
  }),devices:[]};
  // Do not emit driver names, build paths, process IDs or fixture contents.
  for(const gpu of [null,...devices.keys()])report.devices.push(await measureDevice(dir,gpu,groups,edges));
  console.log(JSON.stringify(report));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
