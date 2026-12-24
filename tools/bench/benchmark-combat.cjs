'use strict';
// node tools/bench/benchmark-combat.cjs --dir <absolute native build directory>
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const threads=6,rounds=7,checks=4096,sizes=[64,512,2048,4096,65536];
const names=['surface-pair','asw-patrol','mixed-7-2-g','air-6-5-G-cutin','air-1-6-D-barrage',
  'night-start-5-3-i','night-followup-1-1-c','mixed-night-scratch-7-2-g','carrier-day','battleship-day',
  'carrier-battleship-day','yamato-day','yamato-followup-night',
  'fleet-air','capital-mixed','carrier-night','ground-battery','lbas-single','lbas-concentrated',
  'jet-assault','capital-ground','base-multi','base-asw','enemy-union'];
const now=()=>performance.now();
const ms=value=>Number(value.toFixed(4));
const median=values=>ms(values.sort((a,b)=>a-b)[Math.floor(values.length/2)]);

function seedsFor(count,offset=0){
  const seeds=new Uint32Array(count);
  for(let i=0;i<count;i++)seeds[i]=Math.imul(offset+i+1,0x9e3779b9);
  return seeds;
}

function workerMain(){
  const battle=require('../../src/domain/combat/combat_battle');
  const plans=new Map(workerData.map(({name,prepared,options})=>
    [name,{prepared,opts:{...options,plan:battle.scenarioPlan(prepared)}}]));
  parentPort.on('message',({name,seeds})=>{
    const {prepared,opts}=plans.get(name);
    let checksum=0;
    for(const seed of seeds){
      const result=battle.runScenario(prepared,battle.random(seed),opts);
      checksum+=result.ownHp[0]+1024*result.enemyHp[0];
    }
    parentPort.postMessage(checksum);
  });
}

async function benchmarkJS(scenarios){
  const workers=[],rows=[];
  async function batch(name,seeds){
    const sums=await Promise.all(workers.map(async(worker,i)=>{
      const reply=once(worker,'message');
      // slice, not subarray: structured clone copies the entire backing store.
      worker.postMessage({name,seeds:seeds.slice(i*seeds.length/threads,(i+1)*seeds.length/threads)});
      return (await reply)[0];
    }));
    return sums.reduce((a,b)=>a+b,0);
  }
  const start=now();
  try{
    for(let i=0;i<threads;i++)workers.push(new Worker(__filename,{workerData:scenarios}));
    await batch(names[0],seedsFor(sizes[0]));
    const coldMs=ms(now()-start);
    for(const name of names){
      await batch(name,seedsFor(threads*4096));
      for(const samples of sizes){
        const seeds=seedsFor(samples),times=[];
        const checksum=await batch(name,seeds);
        for(let i=0;i<rounds;i++){
          const t=now(),sum=await batch(name,seeds);
          times.push(now()-t);
          if(sum!==checksum)throw Error(`${name}: inconsistent JS checksum`);
        }
        rows.push({name,samples,checksum,endToEndMs:median(times)});
      }
    }
    return {threads,coldMs,rows};
  }finally{await Promise.all(workers.map(worker=>worker.terminate()));}
}

function metrics({words,times}){
  const result={resultBytes:words.byteLength};
  for(const key of Object.keys(times[0]))result[key]=median(times.map(row=>row[key]));
  return result;
}

async function benchmarkNative(runner,inputs,jsRows){
  const {compile,packet,strideFor}=require('../../native/combat/packet.cjs');
  const {assertMatch}=require('../../native/combat/reference.cjs');
  const {summarize}=require('../../native/combat/summary.cjs');
  const verified={},rows=[];
  for(const {scenario,seeds,expected,compiled} of inputs){
    const STRIDE=strideFor(scenario.prepared);
    const actual=await runner.run(packet(compiled,seeds));
    assertMatch(expected,actual,scenario,seeds);
    // Also check a partial final group against the same JS reference.
    for(const count of [65,seeds.length]){
      const batch=seeds.subarray(0,count),detail=expected.subarray(0,count*STRIDE);
      const stats=await runner.run(packet(compiled,batch,{summary:true}));
      assert.equal(stats.length,Math.ceil(count/64)*(scenario.prepared.combined?30:24));
      assert.deepEqual(stats,summarize(scenario.prepared,detail,batch,scenario.options),`${scenario.name}: summary of ${count}`);
    }
    verified[scenario.name]=seeds.length;
  }
  for(const {name,samples,checksum} of jsRows){
    const {prepared,options}=inputs.find(x=>x.scenario.name===name).scenario;
    const STRIDE=strideFor(prepared);
    const seeds=seedsFor(samples),modes=[{summary:false,times:[]},{summary:true,times:[]}];
    const [detail,summary]=modes;
    // Round zero warms both paths. Alternate which goes first on the same child.
    for(let i=0;i<=rounds;i++){
      for(const mode of modes){
        const t0=now(),table=compile(prepared,options),t1=now();
        const request=packet(table,seeds,{summary:mode.summary}),t2=now();
        mode.words=await runner.run(request);
        const t3=now();
        if(i)mode.times.push({compileMs:t1-t0,packetMs:t2-t1,roundTripMs:t3-t2,
          endToEndMs:t3-t1,withCompileMs:t3-t0});
      }
      modes.reverse();
      let sum=0;
      for(let j=0;j<detail.words.length;j+=STRIDE)sum+=detail.words[j]+1024*detail.words[j+6];
      if(detail.words.length!==samples*STRIDE||sum!==checksum)throw Error(`${name}: bad batch of ${samples}`);
      assert.deepEqual(summary.words,summarize(prepared,detail.words,seeds,options),`${name}: summary of ${samples}`);
    }
    rows.push({name,samples,...metrics(detail),summary:metrics(summary)});
  }
  return {verified,rows};
}

async function main(){
  const [flag,dir]=process.argv.slice(2);
  if(flag!=='--dir'||!dir||!require('node:path').isAbsolute(dir)||process.argv.length!==4)
    throw Error('Usage: node tools/bench/benchmark-combat.cjs --dir <absolute directory>');
  const {cases,extraCases}=require('./combat-cases.cjs');
  const {airCases}=require('./air-cases.cjs');
  const {dayCases}=require('./day-cases.cjs');
  const {salvoCases}=require('./salvo-cases.cjs');
  const {combinedCases}=require('./combined-cases.cjs');
  const {nightCases}=require('./night-cases.cjs');
  const {groundCases}=require('./ground-cases.cjs');
  const {baseCases}=require('./base-cases.cjs');
  const {advancedBaseCases}=require('./advanced-base-cases.cjs');
  const {capitalGroundCases}=require('./ground-cases.cjs');
  const {jetCases}=require('./jet-cases.cjs');
  const {enemyCombinedCases}=require('./enemy-combined-cases.cjs');
  const {compile,packet}=require('../../native/combat/packet.cjs');
  const {reference,assertMatch}=require('../../native/combat/reference.cjs');
  const {summarize}=require('../../native/combat/summary.cjs');
  const {Runner,listDevices}=require('../../native/combat/runner.cjs');
  const start=now(),all=[...cases(),...extraCases(),...airCases(),...dayCases(),...salvoCases(),
    ...combinedCases(),...nightCases(),...groundCases(),...baseCases(),...advancedBaseCases(),...capitalGroundCases(),...jetCases(),...enemyCombinedCases()];
  const report={rounds,statistic:'median',coldBatch:{name:names[0],samples:sizes[0]},
    prepareCasesMs:ms(now()-start),native:[]};
  const scenarios=names.map(name=>all.find(s=>s.name===name));
  const inputs=all.map((scenario,i)=>{
    const {prepared,options}=scenario,seeds=seedsFor(checks,(i+1)*65536);
    const expected=reference(prepared,options,seeds);
    const compiled=compile(prepared,options);
    if(!compiled)throw Error(`Unsupported scenario: ${scenario.name}`);
    return {scenario,seeds,expected,compiled};
  });
  report.js=await benchmarkJS(scenarios);
  let devices=[];
  try{devices=await listDevices(dir);}catch(error){report.gpuDiscoveryError=error.message;}
  const backends=[{name:'cpu',args:['--cpu',String(threads)]},
    ...devices.map((name,index)=>({name,args:['--gpu',String(index)]}))];
  const {scenario,compiled}=inputs.find(x=>x.scenario.name===names[0]);
  const seeds=seedsFor(sizes[0]),expected=reference(scenario.prepared,scenario.options,seeds);
  for(const backend of backends){
    try{
      const result={...backend};
      // Each cold measurement includes a fresh process and its first request.
      for(const summary of [true,false]){
        const coldStart=now(),runner=new Runner(dir,backend.args);
        try{
          const words=await runner.run(packet(compiled,seeds,{summary}));
          const coldMs=ms(now()-coldStart);
          if(summary){
            assert.deepEqual(words,summarize(scenario.prepared,expected,seeds,scenario.options),'cold summary');
            result.summaryColdMs=coldMs;
          }else{
            assertMatch(expected,words,scenario,seeds);
            result.coldMs=coldMs;
            Object.assign(result,await benchmarkNative(runner,inputs,report.js.rows));
          }
        }finally{await runner.close();}
      }
      report.native.push(result);
    }catch(error){
      report.native.push({...backend,error:error.message});
      process.exitCode=1;
    }
  }
  console.log(JSON.stringify(report,null,2));
}

if(isMainThread)main().catch(error=>{console.error(error);process.exitCode=1;});
else workerMain();
