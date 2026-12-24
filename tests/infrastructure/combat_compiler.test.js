'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const {routeTemplates}=require('../../native/combat/route_templates.cjs');
const {prepareSeries}=require('../../native/combat/route_series.cjs');
const {routePacket,summarizeSeries}=require('../../native/combat/route_packet.cjs');
const {summaryPlan,summarizeNative}=require('../../native/combat/route_summary.cjs');
const {compiledEntry,packCompiled,runCompiled}=require('../../native/combat/compile_wave.cjs');
const {dispatchWaves}=require('../../native/combat/wave_dispatch.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {createVictoryDriver,victoryStats}=require('../../native/combat/victory.cjs');
const {parallelPool}=require('../../native/combat/victory_pool.cjs');
const {runVictoryBatch}=require('../../src/recommendation/boss_victory');
const dir=process.env.FA_COMBAT_DIR;
function fixture(){
  const c=routeCases()[4];
  const {context}=prepareSeries({...c,options:{...c.options,now:()=>0}},7).paths[0];
  context.steps[0].ammo=.44;
  for(const step of context.steps)for(const {prep} of [step,...step.alternatives]){
    for(const [i,s] of prep.foes.entries())s.armor=i?120:110.5;
  }
  return context;
}
const make=(ctx,t,seed=7)=>routePacket(ctx,seed,128,t?.compiler(),{seeds:[seed,19],size:64,capture:true});
const tables=()=>routeTemplates(undefined,{nativeTables:true});
test('deferred parameters are opt-in, isolated from ordinary compilers and caller mutation',()=>{
  const ctx=fixture(),t=tables(),a=make(ctx,t),b=make(ctx,t);
  assert(a.recipes.length>a.rows.length);assert.deepEqual(a.recipes,b.recipes);
  a.recipes.fill(0);a.data.fill(0);
  const c=make(ctx,t);assert.deepEqual(c.recipes,b.recipes);assert.deepEqual(c.data,b.data);
  assert.equal(make(ctx).recipes,undefined);
  assert.throws(()=>createVictoryDriver({nativeTables:true}),/wave transport/);
});
if(dir){
  test('native compiler preserves old compact and reduced output, changing only dependent formulas on a refit',async()=>{
    for(const args of [['--cpu','2'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args),ctx=fixture(),t=tables();
      try{
        const compare=async(seed)=>{
          const req=make(ctx,t,seed),base=make(ctx,null,seed),plan=summaryPlan(req,64);
          const gold=summarizeSeries(base,await runner.runRoute(base,{compact:true}),64);
          const [a,b]=await dispatchWaves(runner,[compiledEntry(req,null),compiledEntry(req,plan)]);
          assert.deepEqual(summarizeSeries({...req,owner:a.owner},a.words,64),gold);
          assert.deepEqual(summarizeNative({...req,owner:b.owner},b.words,plan),gold);
          assert.equal(a.transfer.frames+b.transfer.frames,1);return a.transfer.compiler;
        };
        const first=await compare(7),second=await compare(7);
        assert(first.attackRows>0&&first.damageRows>0);
        assert(second.literalWords<first.literalWords&&second.attackHits>first.attackHits);
        for(const {prep} of [ctx.steps[1],...ctx.steps[1].alternatives])prep.allies[5].fire+=13;
        const altered=await compare(7);
        assert(altered.attackHits>0&&altered.attackHits<altered.attackRows);
        assert(altered.literalWords<first.literalWords);
        await compare(0xffffffff);
      }finally{await runner.close();}
    }
  });
  test('wide v3 checkpoints and split dispatches use the same original seed order on CPU and both devices',async()=>{
    const {store,option,report,landBases}=require('../helpers/air_support_fixture')();
    const inputs=['F','M','I'].map(id=>({report,basis:{paths:[option.nodes],probability:1},landBases:landBases.map((b,i)=>i?b:{...b,targets:[id,id]})}));
    const batch={kind:'boss-pilot',option,inputs,items:inputs.flatMap((_,i)=>[1,7,7,31].map(s=>[i,s])),goal:{rank:'S',destination:'M'}};
    const gold=runVictoryBatch(store,batch);
    for(const gpu of [null,...(await listDevices(dir)).map((_,i)=>i),99999]){
      const stats=victoryStats(),Pool=parallelPool({dir,gpu,waves:true,nativeTables:true},stats),pool=new Pool(store,{size:2});
      try{
        for(let i=0;i<2;i++)assert.deepEqual(await pool.run(batch,()=>assert.fail()),gold);
        assert.equal(stats.continued,4);assert.equal(stats.residentFrames,4);
        assert.equal(stats[gpu===null||gpu===99999?'cpu':'gpu'],24);assert.equal(stats.js,0);
        assert(stats.reusedWords>0&&stats.attackHits>0);
      }finally{await pool.dispose();}
    }
  });
  test('malformed compiled rows stop the session without accepting a partial member',async()=>{
    const ctx=fixture(),t=tables(),req=make(ctx,t);
    for(const change of [r=>r[0]++,r=>r[2]=0xffffffff,r=>r[2]=0]){
      const runner=new Runner(dir,['--cpu','1']);
      try{
        const bad=req.recipes.slice();change(bad);
        const frame=packCompiled(runner,[compiledEntry(req),compiledEntry({...req,recipes:bad})]);
        await assert.rejects(runCompiled(runner,frame,{}));assert(runner.failure);
      }finally{await runner.close();}
    }
  });
  test('all standalone edge fixtures still match the materialized JS table',async()=>{
    const runner=new Runner(dir,['--cpu','2']),t=tables();
    try{for(const {context} of edgeCases()){
      const a=make(context),b=make(context,t);
      const gold=summarizeSeries(a,await runner.runRoute(a,{compact:true}),64);
      const [{owner,words}]=await dispatchWaves(runner,[compiledEntry(b)]);
      assert.deepEqual(summarizeSeries({...b,owner},words,64),gold);
    }}finally{await runner.close();}
  });
}
