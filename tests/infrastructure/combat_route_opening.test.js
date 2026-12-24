'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {openingGroup}=require('../../native/combat/route_opening.cjs');
const {routePacket,summarizeSeries,compactWords}=require('../../native/combat/route_packet.cjs');
const {routeFrame,COMPACT,FULL}=require('../../native/combat/route_transport.cjs');
const {prepareSeries}=require('../../native/combat/route_series.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {routeMetrics}=require('../../native/combat/route_metrics.cjs');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const {scenarioPlan}=require('../../src/domain/combat/combat_battle');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR,seeds=[7,0,0xffffffff,7],size=64,samples=size*seeds.length;
const make=(context,opening)=>routePacket(context,seeds[0],samples,null,{seeds,size,capture:true},opening);

function input(){
  const c=structuredClone(routeCases()[1]);
  return {...c,options:{...c.options,now:()=>0}};
}
function prepare(c,group){return prepareSeries(c,seeds[0],{},group.prefix).paths[0].context;}

test('sharing stops at the first changed input, target, wave or unverified branch',()=>{
  const group=openingGroup(seeds),c=input(),a=prepare(c,group),b=prepare(structuredCloneInput(c),group);
  const match=ctx=>group.match(ctx,seeds,size);
  assert.equal(match(a).depth,1);assert.equal(a.steps[0].shared,b.steps[0].shared);
  assert.equal(group.match(a,seeds.slice().reverse(),size),null);
  assert.equal(group.match(a,seeds,128),null);
  assert.equal(match({...a,branchUncertain:true}),null);
  assert.equal(match({...a,terminalExit:'C'}),null);
  const altered=structuredCloneInput(c);altered.store.info.ships[altered.scheme.ships[0].id].api_cond=18;
  assert.equal(match(prepare(altered,group)),null);
  const step=b.steps[0];step.alternatives.push({prep:{...step.prep,landBase:{waves:[{}]}}});
  assert.equal(match(b),null);
  assert.equal(match(edgeCases()[1].context),null);
  function structuredCloneInput({options,...rest}){return {...structuredClone(rest),options};}
});

function examples(){
  const [salvo,base,smoke]=edgeCases().map(c=>c.context);
  const opening=structuredClone(salvo.steps[0]);opening.id='Z';opening.prep.includeNight=true;
  opening.plan=scenarioPlan(opening.prep);
  const pursuit={...salvo,steps:[opening,salvo.steps[1]],path:['Z','D']};
  const stages=base.steps.map(s=>({...s,prep:{...s.prep,landBase:null}}));
  for(const s of stages)s.plan=scenarioPlan(s.prep);
  const split={...base,steps:[stages[0],{...base.steps[0],id:'X'},base.steps[1]],path:['A','X','B']};
  const retreat={...base,steps:[stages[0],{...stages[0],id:'X'},base.steps[1]],path:['A','X','B']};
  const stopped=structuredClone(retreat);stopped.fleet[0].initialHp=1;
  return [salvo,pursuit,smoke,split,retreat,stopped];
}
async function prime(runner,context){
  const group=openingGroup(seeds);
  for(const step of context.steps)step.shared=new Map();
  const {depth}=group.match(context,seeds,size),request=make(context),capture=group.capture(request,size,depth);
  const words=await runner.runRoute(request,{compact:true,resident:true});
  const expected=summarizeSeries(request,words,size,capture);
  assert.equal(group.match(context,seeds,size).opening,null);
  capture.commit(expected);
  const {opening}=group.match(context,seeds,size);
  return {group,request,opening,expected};
}
if(dir){
  test('resumed CPU/OpenCL suffixes retain independent seeds, retreat holes, pursuit, smoke, base losses and exact counters',async()=>{
    for(const args of [['--cpu','6'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args),seen=new Set();
      try{
        for(const context of examples()){
          const {request,opening,expected}=await prime(runner,context),suffix=make(context,opening);
          assert.equal(suffix.data[1],3);assert.equal(suffix.data[4],context.steps.length-opening.skip);
          for(let j=0;j<samples;j++)seen.add(opening.states[13*j]);
          const words=await runner.runRoute(suffix,{compact:true});
          assert.deepEqual(summarizeSeries(suffix,words,size),expected);
          const js=seeds.map(seed=>routeReference(context,seed,size));
          assert.deepEqual(expected,{probe:js[0],metrics:js.map(rows=>routeMetrics(context,rows))});
          await runner.runRoute(request,{compact:true,resident:true});assert(!runner.lastTransfer.reseed);
          await runner.runRoute(request,{compact:true,resident:true});assert(runner.lastTransfer.reseed);
          if(opening.states[0]===3){
            assert(!words.some(Boolean));words[compactWords(65,suffix.data[4],true)]=1;
            assert.throws(()=>summarizeSeries(suffix,words,size),/retreat/);
          }
        }
        assert.deepEqual(seen,new Set([0,1,2,3]));
      }finally{await runner.close();}
    }
  });
  test('a failed qualification discards the continuation before later candidates and JS fallback',async t=>{
    const {createVictoryDriver}=require('../../native/combat/victory.cjs');
    const {runVictoryBatch}=require('../../src/recommendation/boss_victory');
    const plans=require('../../src/domain/routes/route_plans'),c=input();
    const report={valid:true,scheme:c.scheme,route:c.options.route},basis={paths:[['A','C']],probability:.75};
    const batch={kind:'boss-pilot',option:plans.recommendedOptions('1-1').find(r=>r.id==='1-1-05'),
      inputs:[0,1,2].map(()=>({report,basis,landBases:[{targets:[]}]})),goal:{destination:'C',rank:'S'},
      items:[0,1,2].flatMap(i=>seeds.map(s=>[i,s]))};
    const expected=runVictoryBatch(c.store,batch),original=Runner.prototype.runRoute,versions=[];
    t.mock.method(Runner.prototype,'runRoute',async function(req,opts){
      versions.push(req.data[1]);const words=await original.call(this,req,opts);
      if(req.opening)words[12]++;
      return words;
    });
    const driver=createVictoryDriver({dir,threads:1,aggregate:false,pool:false});
    try{
      const result=await driver.run(c.store,batch,subset=>{
        assert.deepEqual(subset.items,batch.items.slice(4,8));return runVictoryBatch(c.store,subset);
      });
      assert.deepEqual(result,expected);assert.deepEqual(versions,[1,3,1]);
      assert.deepEqual(driver.stats.reasons,{prefixMismatch:4});assert.equal(driver.stats.cpu,8);
    }finally{await driver.close();}
  });
  test('changed suffix is simulated anew; invalid arrivals and stale replays are rejected',async()=>{
    const runner=new Runner(dir,['--cpu','1']),c=input(),group=openingGroup(seeds);
    try{
      const context=prepare(c,group),source=make(context),capture=group.capture(source,size,1);
      const words=await runner.runRoute(source,{compact:true});
      capture.commit(summarizeSeries(source,words,size,capture));
      const next=prepare(c,group),last=next.steps.at(-1);
      last.ammo=.2;
      const {opening}=group.match(next,seeds,size);assert.equal(opening.skip,1);
      const suffix=make(next,opening),full=make(next);
      const actual=await runner.runRoute(suffix,{compact:true});
      assert.deepEqual(summarizeSeries(suffix,actual,size),summarizeSeries(full,await runner.runRoute(full,{compact:true}),size));
      await assert.rejects(runner.runRoute(suffix),/Continuation/);
      await assert.rejects(runner.runRoute(suffix,{compact:true,resident:true}),/Continuation/);
      const wire=routeFrame(suffix.data,true,null,0).data,at=suffix.start+samples*4*suffix.data[4];
      assert.equal(wire[0],COMPACT);
      const reject=(...frames)=>{
        const input=Buffer.concat(frames.map(x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength)));
        const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input,timeout:8000,windowsHide:true});
        assert.equal(r.status,1);assert.match(r.stderr.toString(),/Invalid|resident/);
      };
      for(const [pos,value] of [[0,FULL],[0,source.data[0]],[at,4],[at,3],[at+1,0],[at+1,wire[7]+1],
        [at+7,101],[at+6,1],[at+12,1],[at+13*(samples-1),4]]){
        const bad=wire.slice();bad[pos]=value;reject(bad);
      }
      const base=routeFrame(source.data,true,null,0);
      reject(base.data,wire,routeFrame(source.data,true,base.previous,2).data);
    }finally{await runner.close();}
  });
}
