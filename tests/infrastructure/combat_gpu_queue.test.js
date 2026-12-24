'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {gpuQueue,gpuLane}=require('../../native/combat/gpu_queue.cjs');
const {parallelPool}=require('../../native/combat/victory_pool.cjs');
const {victoryStats}=require('../../native/combat/victory.cjs');
const {routePacket,summarizeSeries}=require('../../native/combat/route_packet.cjs');
const {summaryPlan,summarizeNative}=require('../../native/combat/route_summary.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const {runVictoryBatch,victorySeeds}=require('../../src/recommendation/boss_victory');
const dir=process.env.FA_COMBAT_DIR;
function fixture(){
  const c=structuredClone(routeCases()[1]);
  const option=require('../../src/domain/routes/route_plans').recommendedOptions('1-1').find(r=>r.id==='1-1-05');
  const inputs=Array.from({length:4},()=>({report:{valid:true,scheme:c.scheme,route:c.options.route},
    basis:{paths:[['A','C']],probability:.75}}));
  const items=inputs.flatMap((_,i)=>victorySeeds(8).map(s=>[i,s+i]));
  return {store:c.store,batch:{kind:'boss-pilot',inputs,items,option,goal:{rank:'S',destination:'C'}}};
}
test('cancelling an in-flight lane rejects its request without detaching inputs or requesting a retry',async()=>{
  const {MessageChannel}=require('node:worker_threads');
  const {port1,port2}=new MessageChannel(),lane=gpuLane(port2),controller=new AbortController();
  const data=Uint32Array.of(1,2,3,4),calls=[];
  port1.on('message',({id,kind})=>{
    calls.push(kind);
    if(kind==='disable')port1.postMessage({id,disabled:true});
    else controller.abort();
  });
  try{
    await assert.rejects(lane.runRoute({data},{signal:controller.signal}),{name:'AbortError'});
    await lane.close();assert.deepEqual(calls,['route','disable']);assert.equal(data.length,4);
  }finally{port1.close();port2.close();}
});
if(dir){
  test('four parallel preparation lanes share one device and keep CPU recovery local to a failed search',async t=>{
    const {store,batch}=fixture(),expected=runVictoryBatch(store,batch);
    const processes=new Set(),original=Runner.prototype.runRouteSummary;
    t.mock.method(Runner.prototype,'runRouteSummary',function(...args){
      processes.add(this.child);return original.apply(this,args);
    });
    for(const gpu of [99999,...(await listDevices(dir)).map((_,i)=>i)]){
      processes.clear();const stats=victoryStats(),Pool=parallelPool({dir,gpu},stats),pool=new Pool(store,{size:4});
      try{
        for(let round=0;round<2;round++)assert.deepEqual(await pool.run(batch,()=>assert.fail()),expected);
        assert.equal(pool.workers.length,4);assert.equal(processes.size,1);
        assert.equal(stats.items,64);assert.equal(stats.js,0);
        assert.equal(stats.cpu,gpu===99999?64:0);assert.equal(stats.gpu,64-stats.cpu);
        if(gpu===99999)assert.notEqual([...processes][0].exitCode,null);
      }finally{await pool.dispose();}
      assert.notEqual([...processes][0].exitCode,null);
    }
  });
  test('concurrent compact and reduced replies cannot cross ports; validation stops the shared GPU before retry',async t=>{
    const devices=await listDevices(dir);if(!devices.length)return t.skip('No OpenCL GPU');
    const queue=gpuQueue(dir,0),a=gpuLane(queue.connect()),b=gpuLane(queue.connect());
    const requests=edgeCases().slice(0,2).map(({context},i)=>routePacket(context,7+i,128));
    const [one,two]=requests,plan=summaryPlan(two,64),original=one.data.slice();
    const cpu=new Runner(dir,['--cpu','2']);
    try{
      const task=a.runRoute(one,{});
      assert.throws(()=>a.runRoute(one,{}),/unavailable/);
      const [x,y]=await Promise.all([task,b.runRouteSummary(two,plan,{})]);
      assert.deepEqual(one.data,original);
      assert.deepEqual(x,await cpu.runRoute(one,{compact:true}));
      assert.deepEqual(summarizeNative(two,y,plan),summarizeSeries(two,await cpu.runRoute(two,{compact:true}),64));
      a.fail(Error('bad output'));await a.close();
      await assert.rejects(b.runRoute(one,{}),/GPU dispatch failed/);
    }finally{await a.close();await b.close();await queue.close();await cpu.close();}
  });
}
