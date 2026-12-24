'use strict';
// Single-node comparison; every candidate sees the same enemy and seed vector.
const assert=require('node:assert/strict');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {compile,packet}=require('../../native/combat/packet.cjs');
const {createReuse}=require('../../native/combat/reuse.cjs');
const {combinedCases}=require('./combined-cases.cjs');
const now=()=>performance.now(),median=a=>Number(a.slice().sort((x,y)=>x-y)[a.length>>1].toFixed(3));
const seedsFor=(count,start)=>Uint32Array.from({length:count},(_,i)=>Math.imul(i+start,0x9e3779b1));

// Synthetic ship variants, not repeated submissions of a single table. The
// carrier and enemy loadouts remain fixed; vary the DD's combat attributes.
function candidates(n){
  const c=combinedCases().find(c=>c.name==='fleet-air-disadvantage');
  return Array.from({length:n},(_,i)=>{
    const variant=structuredClone(c),dd=variant.prepared.allies[3];
    dd.id=100+i;dd.level=80+i;dd.fire=35+i;dd.torpedo=60+i;dd.torpedoRaw=65+i;dd.evasion=45+i;
    return variant;
  });
}
async function compare(runner,tables,count){
  const rows={sequential:[],batch:[],resident:[]},bytes={};
  for(let round=0;round<=7;round++){
    const seeds=seedsFor(count,round*count),expected=[];
    let sent=0,t=now();
    for(const table of tables){
      expected.push(await runner.run(packet(table,seeds,{summary:true})));
      sent+=runner.lastTransfer.sent;
    }
    if(round)rows.sequential.push(now()-t);bytes.sequential=sent;
    // The single requests invalidate residency. Use the prior seed vector to
    // prime the next reseed test, so the hot path must really change the data.
    const prior=seedsFor(count,(round+1)*count);
    t=now();const first=await runner.runMany(tables,prior);
    if(round)rows.batch.push(now()-t);bytes.batch=runner.lastTransfer.sent;
    assert(!runner.lastTransfer.reseed);
    t=now();const second=await runner.runMany(tables,seeds);
    if(round)rows.resident.push(now()-t);bytes.resident=runner.lastTransfer.sent;
    assert(runner.lastTransfer.reseed);assert.deepEqual(second,expected);
    const again=await runner.runMany(tables,prior);
    assert.deepEqual(first,again);
  }
  return {samplesPerFleet:count,inputBytes:bytes,ms:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,median(v)]))};
}
async function main(){
  if(process.argv[2]!=='--dir'||!process.argv[3])throw Error('Expected --dir <absolute build directory>');
  const dir=process.argv[3],scenarios=candidates(16),cache=createReuse(),cold=[],hot=[];
  let tables;
  for(let round=0;round<=7;round++){
    let t=now();const expected=scenarios.map(c=>compile(c.prepared,c.options));
    if(round)cold.push(now()-t);
    t=now();tables=scenarios.map(c=>cache.compile(c.prepared,c.options));
    if(round)hot.push(now()-t);
    assert.deepEqual(tables,expected);
  }
  assert.equal(new Set(tables.map(t=>require('node:crypto').createHash('sha256').update(t).digest('hex'))).size,tables.length);
  const result={fleets:tables.length,rounds:7,compileMs:median(cold),reuseMs:median(hot),reuse:cache.stats,devices:[]};
  let devices=[];
  try{devices=await listDevices(dir);}catch(e){result.gpuDiscoveryError=e.message;}
  for(const [i,name] of ['cpu',...devices].entries()){
    const runner=new Runner(dir,i?['--gpu',String(i-1)]:['--cpu','6']);
    const rows=[];
    try{for(const count of [64,512,4096])rows.push(await compare(runner,tables,count));}
    finally{await runner.close();}
    result.devices.push({name,rows});
  }
  console.log(JSON.stringify(result,null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
