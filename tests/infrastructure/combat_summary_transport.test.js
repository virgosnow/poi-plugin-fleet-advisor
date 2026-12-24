'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {routePacket,summarizeSeries}=require('../../native/combat/route_packet.cjs');
const {summaryFrame,summaryPlan,summarizeNative}=require('../../native/combat/route_summary.cjs');
const {createRoutePool}=require('../../native/combat/route_pool.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {createVictoryDriver}=require('../../native/combat/victory.cjs');
const {victorySeeds,runVictoryBatch}=require('../../src/recommendation/boss_victory');
const dir=process.env.FA_COMBAT_DIR;
const samples=512,size=64;
function build(context,seed=7){return routePacket(context,seed,samples,null,{size,seeds:[seed,31,99,31,10,0,123,1]});}

if(dir){
  test('FAH1 switches between compact and reduced replies, respecting new draws, row changes and eviction',async()=>{
    const context=edgeCases()[0].context,first=build(context),second=build(context,8);
    context.steps[1].ammo=.3;
    const changed=build(context,8);
    for(const args of [['--cpu','2'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        const expected=[];
        for(const req of [first,second,changed])expected.push(summarizeSeries(req,await runner.runRoute(req,{compact:true}),size));
        const a=await runner.runRouteSummary(first,null,{pool:true});
        assert.deepEqual(summarizeSeries(first,a,size),expected[0]);
        assert.equal(runner.lastTransfer.reused,0);
        for(const [i,req] of [[1,second],[2,changed],[0,first]]){
          const plan=summaryPlan(req,size),words=await runner.runRouteSummary(req,plan,{pool:true});
          assert.deepEqual(summarizeNative(req,words,plan),expected[i]);
          assert(runner.lastTransfer.reused>0);
          if(i===2)assert(runner.lastTransfer.reused<req.rows.length);
          assert(words.length<a.length);
        }
        const plan=summaryPlan(first,size);
        await runner.runRouteSummary(first,plan,{pool:false});
        await runner.runRouteSummary(first,plan,{pool:true});assert.equal(runner.lastTransfer.reused,0);
        await runner.runRoute(first,{compact:true,resident:true});assert(!runner.lastTransfer.reseed);
        await runner.runRouteSummary(first,plan,{pool:true});assert.equal(runner.lastTransfer.reused,0);
        await runner.runRoute(first,{compact:true,resident:true});assert(!runner.lastTransfer.reseed);
        await runner.runRoute(first,{compact:true,resident:true});assert(runner.lastTransfer.reseed);
      }finally{await runner.close();}
    }
  });
  test('the host rejects malformed FAH1 dimensions, encounter labels and stale generations',()=>{
    const req=build(edgeCases()[2].context),plan=summaryPlan(req,size),pool=createRoutePool();
    const raw=summaryFrame(req,plan).data,a=summaryFrame(req,plan,pool).data,b=summaryFrame(req,plan,pool).data;
    const reject=(...frames)=>{
      const input=Buffer.concat(frames.map(w=>Buffer.from(w.buffer,w.byteOffset,w.byteLength)));
      const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input,timeout:8000,windowsHide:true});
      assert.equal(r.status,1);assert.match(r.stderr.toString(),/Invalid|Incomplete/);
    };
    for(const [pos,value] of [[1,3],[2,7],[3,64],[4,0],[4,4],[5,17],[6,513],[7,1],[7+req.rows.length-1,0],
      [7+req.rows.length+3,64]]){
      const bad=raw.slice();bad[pos]=value;reject(bad);
    }
    reject(b);reject(a,a);reject(a,raw,b);reject(a,req.data,b);
  });
  test('a damaged summary disables the affected CPU worker and repeats all unaccepted seeds on JS',async t=>{
    const c=structuredClone(routeCases()[1]),option=require('../../src/domain/routes/route_plans').recommendedOptions('1-1').find(r=>r.id==='1-1-05');
    const report={valid:true,scheme:c.scheme,route:c.options.route},basis={paths:[['A','C']],probability:.75};
    const batch={kind:'boss-pilot',option,inputs:[{report,basis},{report,basis}],goal:{destination:'C',rank:'S'},
      items:[0,1].flatMap(i=>victorySeeds(8).map(seed=>[i,seed]))};
    const original=Runner.prototype.runRouteSummary;
    let calls=0;
    t.mock.method(Runner.prototype,'runRouteSummary',async function(req,plan,opts){
      const words=await original.call(this,req,plan,opts);calls++;words[plan.prefix+1]=65;return words;
    });
    const driver=createVictoryDriver({dir,threads:2});
    try{
      const output=await driver.run(c.store,batch,subset=>runVictoryBatch(c.store,subset));
      assert.deepEqual(output,runVictoryBatch(c.store,batch));assert.equal(calls,1);
      assert.equal(driver.stats.js,16);assert.equal(driver.stats.cpu,0);
      assert.deepEqual(driver.stats.reasons,{cpuFailure:8,unavailable:8});
    }finally{await driver.close();}
  });
}
