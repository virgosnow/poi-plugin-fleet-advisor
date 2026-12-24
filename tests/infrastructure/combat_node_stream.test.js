'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {session,packCompiled,runCompiled,literals}=require('../../native/combat/node_stream.cjs');
const {routeTemplates}=require('../../native/combat/route_templates.cjs');
const {routePacket,summarizeSeries}=require('../../native/combat/route_packet.cjs');
const {summaryPlan,summarizeNative}=require('../../native/combat/route_summary.cjs');
const {dispatchWaves}=require('../../native/combat/wave_dispatch.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {scenarioPlan}=require('../../src/domain/combat/combat_battle');
const {advancedBaseCases}=require('../../tools/bench/advanced-base-cases.cjs');
const {unionDayCases}=require('../../tools/bench/union-day-cases.cjs');
const {dynamicAirCases}=require('../../tools/bench/dynamic-air-cases.cjs');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const dir=process.env.FA_COMBAT_DIR;
const make=()=>routeTemplates(undefined,{nativeTables:true,incremental:true}).compiler();
function node(p,n){
  const prep=structuredClone(p),fleet=prep.allies;
  if(n)prep.landBase.waves=prep.landBase.waves.slice(0,n);
  return {fleet,path:['M'],steps:[{id:'M',prep,plan:scenarioPlan(prep),alternatives:[],target:true,
    ammo:.44,supplyBefore:{fuel:1},fuelByShip:fleet.map(()=>1)}]};
}
function candidate(ctx,compiler,seed=7){
  const request=routePacket(ctx,seed,128,compiler,{size:64,seeds:[seed,19]});
  return {...request,plan:summaryPlan(request,64)};
}
test('FAI2 retains only immutable rows, rejects partial admission and invalidates a changed outfit',()=>{
  const source=advancedBaseCases()[0].prepared,compiler=make(),pool=session();
  const a=candidate(node(source,1),compiler),b=candidate(node(source,2),compiler,123);
  assert.equal(a.data.length,a.data[31]);assert(a.data.length<a.data[2]);
  assert.equal(a.blocks[0].block,b.blocks[0].block);
  assert.notEqual(a.blocks[0].repeats,b.blocks[0].repeats);
  assert.equal(pool.pack([a],8),null);
  const first=pool.pack([a]),second=pool.pack([b]);
  assert.equal(first.data[4],1);assert.equal(second.data[4],2);assert.equal(second.tableLoads,0);
  assert.equal(second.tableRefs,b.blocks.length);assert(second.data.length<first.data.length);
  const other=node(source,1);other.steps[0].prep.allies[0].armor++;
  assert(pool.pack([candidate(other,compiler)]).tableLoads>0);
  assert.equal(session().pack([a]).tableRefs,0);
  const full=new Uint32Array(64).fill(1);assert.equal(literals(full),full);
  full.fill(0);full[31]=7;full[63]=9;assert.deepEqual([...literals(full)],[0x80000000,7,0x80000000,9]);
});
test('GPU ports send a definition once, rebind wave state and reject orphan references',()=>{
  const {nodePort}=require('../../native/combat/node_port.cjs');
  const sender=nodePort(),host=nodePort(),compiler=make(),p=advancedBaseCases()[0].prepared;
  const numeric=({blocks,data,plan,literal})=>({blocks,data,plan,literal});
  const a=numeric(candidate(node(p,1),compiler)),b=numeric(candidate(node(p,2),compiler,143));
  const restored=host.decode(structuredClone(sender.encode(a)));
  const change=structuredClone(sender.encode(b));
  assert(!change.blocks[0].block);
  assert.throws(()=>nodePort().decode(change),/Missing/);
  const next=host.decode(change);
  assert.equal(next.blocks[0].block,restored.blocks[0].block);
  assert.deepEqual(next,b);
  assert.notDeepEqual(next.data,restored.data);
});
if(dir){
  test('FAI2 reuses base tables across wave counts and seeds without reusing aircraft or outcomes',async()=>{
    const ordinary=advancedBaseCases()[0].prepared,combined=unionDayCases().find(c=>c.name==='union-base-salvo').prepared;
    const ground=dynamicAirCases().find(c=>c.prepared.area==='6-4'&&c.name.startsWith('ground-air')).prepared;
    for(const args of [['--cpu','2'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const compiler=make(),runner=new Runner(dir,args);
      try{
        const contexts=[node(ordinary,1),node(ordinary,2),node(combined,2),node(combined,1),node(ground),edgeCases()[2].context];
        for(const seed of [7,119]){
          const requests=contexts.map(ctx=>candidate(ctx,compiler,seed));
          requests[1].plan=null;
          const replies=await dispatchWaves(runner,requests),stats=replies[0].transfer.compiler;
          assert(stats.tableRefs>=2);
          if(seed===7)assert(stats.aviationRows&&stats.groundRows);
          for(const [i,req] of requests.entries()){
            const {words,owner}=replies[i],plain=candidate(contexts[i],null,seed);
            const expected=summarizeSeries(plain,await runner.runRoute(plain,{compact:true}),64);
            assert.deepEqual(req.plan?summarizeNative({...req,owner},words,req.plan):summarizeSeries({...req,owner},words,64),expected);
          }
        }
      }finally{await runner.close();}
    }
  });
  test('FAI2 rejects stale generations, malformed literals, bad repeat counts and invalid references',async()=>{
    const a=candidate(node(advancedBaseCases()[0].prepared,1),make());
    const at=9+(a.plan?.variants.length??0)+a.data.length;
    for(const [word,value] of [[4,2],[6,1],[at,3],[at+1,1],[at+2,0],[at+3,0xffffffff],[at+4,1]]){
      const runner=new Runner(dir,['--cpu','1']);
      try{
        const frame=packCompiled(runner,[a]);frame.data[word]=value;
        await assert.rejects(runCompiled(runner,frame,{}));assert(runner.failure);
      }finally{await runner.close();}
    }
  });
}
