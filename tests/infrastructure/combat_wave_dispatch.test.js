'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parallelPool,waveJobs}=require('../../native/combat/victory_pool.cjs');
const {victoryStats,createVictoryDriver}=require('../../native/combat/victory.cjs');
const {runVictoryBatch,victorySeeds}=require('../../src/recommendation/boss_victory');
const {runAssessmentBatch}=require('../../src/recommendation/assessment_batch');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {listDevices,Runner}=require('../../native/combat/runner.cjs');
const {gpuLane,gpuQueue}=require('../../native/combat/gpu_queue.cjs');
const {routePacket}=require('../../native/combat/route_packet.cjs');
const dir=process.env.FA_COMBAT_DIR;
function fixture(count=12){
  const c=structuredClone(routeCases()[1]);
  const option=require('../../src/domain/routes/route_plans').recommendedOptions('1-1').find(r=>r.id==='1-1-05');
  const report=()=>({valid:true,scheme:c.scheme,route:c.options.route});
  const inputs=Array.from({length:count},()=>({report:report(),option,basis:{paths:[['A','C']],probability:.75}}));
  const items=inputs.flatMap((_,i)=>[...victorySeeds(7),0].map(seed=>[i,(seed+i)>>>0]));
  return {store:c.store,batch:{kind:'boss-pilot',inputs,items,option,goal:{rank:'S',destination:'C'}}};
}
test('wave jobs span unrelated reports but never reorder or truncate long reviews',()=>{
  const {batch}=fixture(145);
  batch.items.push(...Array.from({length:512},()=>[0,7]));
  const jobs=waveJobs(batch,6);
  assert(jobs.some(j=>j.indices.length>8));
  assert.deepEqual(jobs.flatMap(j=>j.items),batch.items);
  assert(jobs.every(j=>j.indices.length<=32&&j.items[0]===batch.items[j.start]));
});
test('duplicate acknowledgements do not release other members; cancellation during checking stays terminal',async()=>{
  const {port1,port2}=new (require('node:worker_threads').MessageChannel)(),lane=gpuLane(port2);
  const controller=new AbortController(),events=[];
  port1.on('message',({id,kind})=>{
    events.push(kind);
    if(kind==='disable')port1.postMessage({id,disabled:true});
    if(kind==='wave')port1.postMessage({id,replies:[1,2].map(owner=>({owner,transfer:{},words:Uint32Array.of(owner)}))});
  });
  try{
    const data=Uint32Array.of(1,2,3),rows=await lane.runWave([{data},{data}],{signal:controller.signal});
    const first=rows[0].accept();assert.equal(rows[0].accept(),first);
    controller.abort();await assert.rejects(first,{name:'AbortError'});
    await lane.close();assert.deepEqual(events,['wave','disable']);
  }finally{port1.close();port2.close();}
});
test('shutdown waits for an in-flight score table and cannot start a new pool afterwards',async()=>{
  const {store}=fixture(),Pool=parallelPool({scores:true},victoryStats()),pool=new Pool(store,{size:2});
  const done=Promise.withResolvers();pool.score.prepare=()=>done.promise;
  const pending=pool.run({kind:'seeds',items:[[1,2]]},()=>assert.fail());
  const rejected=assert.rejects(pending,/Closed/),stop=pool.dispose();
  done.resolve(null);await stop;await rejected;assert.equal(pool.workers.length,0);
});
if(dir){
  test('actual recommendation workers merge multiple reports per CPU/GPU dispatch and keep exact comparison semantics',async()=>{
    const {store,batch}=fixture(),expected=runVictoryBatch(store,batch);
    const inputs=batch.inputs.map(({report,option},i)=>({report,option,mode:i%3===1?'series':'comparison',
      samples:[32,64,256][i%3],timeBudgetMs:1200,conditionalTarget:i===0}));
    const comparison={kind:'assessment',inputs,items:inputs.flatMap(({mode},i)=>
      (mode==='series'?[7,19,7]:[0]).map(seed=>[i,seed]))};
    const readings=runAssessmentBatch(store,comparison);
    for(const gpu of [null,...(await listDevices(dir)).map((_,i)=>i),99999]){
      const stats=victoryStats(),Pool=parallelPool({dir,gpu,waves:true},stats),pool=new Pool(store,{size:2});
      try{
        assert.deepEqual(await pool.run(batch,()=>assert.fail()),expected);
        assert.equal(stats.members,12);assert(stats.frames<=2);assert.equal(stats.js,0);
        assert.equal(stats[gpu==null||gpu===99999?'cpu':'gpu'],batch.items.length);
        assert.deepEqual(await pool.run(comparison,()=>assert.fail()),readings);
        assert.equal(stats.assessment.items,readings.length);assert.equal(stats.assessment.js,0);
        assert(stats.assessment.frames<=6);assert.equal(stats.assessment.members,12);
      }finally{await pool.dispose();}
    }
  });
  test('a later Boss dispatch primes the longest opening, with early waves and illegal targets restored to input order',async()=>{
    const {store,option,report,landBases}=require('../helpers/air_support_fixture')();
    const basis={paths:[option.nodes],probability:1};
    const inputs=['F','M','I','J'].map(id=>({report,basis,landBases:landBases.map((b,i)=>i?b:{...b,targets:[id,id]})}));
    const batch={kind:'boss-pilot',option,inputs,items:inputs.flatMap((_,i)=>[1,7].map(s=>[i,s])),goal:{rank:'S',destination:'M'}};
    const driver=createVictoryDriver({dir,waves:true,threads:2});
    try{
      const expected=runVictoryBatch(store,batch);
      const actual=await driver.run(store,batch,subset=>{
        assert.deepEqual(subset.items,[[3,1],[3,7]]);return runVictoryBatch(store,subset);
      });
      assert.deepEqual(actual,expected);
      assert.equal(driver.stats.continued,2);assert.equal(driver.stats.skippedSteps,3);
      assert.equal(driver.stats.frames,2);assert.equal(driver.stats.summaryFrames,2);
      assert.equal(driver.stats.cpu,6);assert.equal(driver.stats.js,2);
    }finally{await driver.close();}
  });
  test('one corrupt member discards the entire unaccepted job and never publishes partial rows',async t=>{
    const {store,batch}=fixture(4),original=Runner.prototype.runRoutes;
    t.mock.method(Runner.prototype,'runRoutes',async function(frame,opts){
      const words=await original.call(this,frame,opts);words[frame.members[2].offset+39]^=1;return words;
    });
    const driver=createVictoryDriver({dir,waves:true,threads:2});
    try{
      const rows=await driver.run(store,batch,subset=>{assert.deepEqual(subset.items,batch.items);return runVictoryBatch(store,subset);});
      assert.deepEqual(rows,runVictoryBatch(store,batch));assert.equal(driver.stats.cpu,0);assert.equal(driver.stats.js,batch.items.length);
    }finally{await driver.close();}
  });
  test('a shared dispatch waits for verification by both ports, rejecting every sibling on corruption',async t=>{
    if(!(await listDevices(dir)).length)return t.skip('No OpenCL GPU');
    const queue=gpuQueue(dir,0),a=gpuLane(queue.connect()),b=gpuLane(queue.connect());
    const {context}=require('../../tools/bench/route-edge-cases.cjs').edgeCases()[0];
    const {data}=routePacket(context,7,64);
    try{
      const [[x],[y]]=await Promise.all([a.runWave([{data}],{}),b.runWave([{data}],{})]);
      assert.equal(x.transfer.frames+y.transfer.frames,1);assert.notEqual(x.owner,y.owner);
      const failed=assert.rejects(x.accept(),/GPU dispatch failed/);
      y.reject(Error('simulated bad prefix'));await b.close();await failed;
    }finally{await a.close();await b.close();await queue.close();}
  });
}
