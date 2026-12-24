'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {scenarioPlan}=require('../../src/domain/combat/combat_battle');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const {dynamicAirCases}=require('../../tools/bench/dynamic-air-cases.cjs');
const {advancedBaseCases}=require('../../tools/bench/advanced-base-cases.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {routeMetrics}=require('../../native/combat/route_metrics.cjs');
const {routePacket,summarizeSeries,compactWords}=require('../../native/combat/route_packet.cjs');
const {openingGroup}=require('../../native/combat/route_opening.cjs');
const {summaryPlan,summarizeNative}=require('../../native/combat/route_summary.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR,size=64,seeds=[7,0,0xffffffff,7,0];

function packet(context,draws=seeds,opening){
  const request=routePacket(context,draws[0],size*draws.length,null,{seeds:draws,size,capture:true,paged:true},opening);
  assert(request,'expected a compilable route');
  return request;
}
function twoNodes(base,prep){
  const fleet=prep.allies,plan=scenarioPlan(prep);
  const steps=base.steps.map(step=>({...step,prep,plan,fuelByShip:fleet.map(()=>step.supplyBefore.fuel)}));
  return {...base,fleet,steps};
}
function fixtures(){
  const edges=Object.fromEntries(edgeCases().map(({name,context})=>[name,context]));
  const base=edges['lbas-split'],union=structuredClone(dynamicAirCases()[7].prepared);
  assert(union.combined&&union.landBase);
  union.foes[0].hp=65535;union.foes[7].hp=10000;
  return {
    ordinary:twoNodes(base,{...base.steps[0].prep,landBase:null}),
    smoke:edges['smoke-enemy-distribution'],salvo:edges['yamato-salvo-ammo'],
    stopped:edges['pre-battle-stop'],union:twoNodes(base,union),advanced:twoNodes(base,advancedBaseCases()[0].prepared)
  };
}
// Start each independent seed at sample zero. One duplicate crosses the detail
// boundary, another repeats entirely within the reduced part of the reply.
function replay(context,draws=seeds){
  const groups=draws.map(seed=>routeReference(context,seed,size));
  return {probe:groups[0],metrics:groups.map(rows=>routeMetrics(context,rows)),tail:groups.slice(1).flat()};
}
const contexts=fixtures();
test('independent JS groups exercise smoke draws, retreats, salvo state, combined HP and base losses beyond sample 63',()=>{
  const {metrics,tail}=replay(contexts.smoke);
  assert.deepEqual(metrics[0],metrics[3]);assert.deepEqual(metrics[1],metrics[4]);assert.notDeepEqual(metrics[1],metrics[2]);
  assert.deepEqual(new Set(tail.map(j=>j.steps.at(-1).smokeLevel)),new Set([0,1,2]));
  assert(metrics.slice(1).every(m=>m.target.encounters.length===3&&m.target.encounters.every(e=>e.visits>0)));
  const ordinary=replay(contexts.ordinary).tail;
  assert(ordinary.some(j=>j.stoppedBeforeTarget&&j.steps.length===1));
  assert(ordinary.some(j=>j.reachedTarget&&j.steps[1].result.severe));
  const stop=replay(contexts.stopped).metrics[1];
  assert.equal(stop.nodes[0].visits,size);assert.equal(stop.target.visits,0);assert.equal(stop.target.flagshipDamage,null);
  const salvo=replay(contexts.salvo).tail;
  assert(salvo.some(({steps:[a,b]})=>a.result.specialUsed&&b?.ammoByShip?.[0]<b?.ammoByShip?.[5]));
  assert(salvo.some(({steps:[a,b]})=>!a.result.specialUsed&&b?.result.specialAmmoCost));
  assert(replay(contexts.union).tail.some(({steps:[,b]})=>b&&b.result.enemyHp[0]>10000&&b.result.enemyHp[7]>1023&&
    Object.keys(b.baseCounts).length>0));
  assert(replay(contexts.advanced).tail.some(({steps:[a,b]})=>b&&Object.keys(b.baseCounts).length===12&&
    Object.keys(a.baseCounts).some(key=>b.baseCounts[key]<a.baseCounts[key])));
});

function variants(count){
  const {smoke}=contexts,[first,last]=smoke.steps;
  // The distribution sampler matches by formation identity, not by ship IDs.
  const alternatives=Array.from({length:count},(_,i)=>{
    const row=last.alternatives[i%last.alternatives.length];
    return {...row,count:1,formation:{...row.formation,key:String(i)}};
  });
  return {...smoke,steps:[first,{...last,alternatives,distribution:{rows:alternatives,total:count}}]};
}
test('summary planning requires complete 64-sample groups, one final target, supported counters and bounded inputs',()=>{
  const c=contexts.ordinary,[first,last]=c.steps,request=packet(c);
  const plan=summaryPlan(request,size);
  assert(plan&&typeof plan==='object');
  assert.equal(summaryPlan(packet(c,[7]),size),null);
  for(const width of [32,128])assert.equal(summaryPlan(packet(c,seeds.slice(0,4)),width),null);
  assert.equal(summaryPlan(routePacket(c,7,129),size),null);
  const id=last.prep.foes[0].id;
  for(const change of [{objectiveEnemyIds:[id]},{objectiveEnemyGroups:{boss:[id]}},{reviewAsw:true},{terminalExit:last.id},
    {steps:[first,{...last,target:false}]},{steps:[{...first,target:true},last]},
    {steps:[{...first,target:true},{...last,target:false}]}]){
    assert.equal(summaryPlan(packet({...c,...change}),size),null,JSON.stringify(Object.keys(change)));
  }
  const limit=variants(16);
  assert(summaryPlan(packet(limit,[7,0]),size));
  assert.equal(summaryPlan(packet(variants(17),[7,0]),size),null);
  // Valid paged FAP1 input, too large for a direct summary frame.
  const steps=Array.from({length:5},(_,i)=>({...limit.steps[1],id:String(i),target:i===4}));
  const large=packet({...limit,steps,path:steps.map(s=>s.id)});
  assert(large.data.byteLength>16*1024*1024);assert.equal(summaryPlan(large,size),null);
});

function checkGroups(request,words,expected){
  const prefix=compactWords(size,request.steps.length,request.data[1]>=2);
  const variants=expected.metrics[0].target.encounters?.length??0;
  const stride=14+12+7*request.steps.length+6*variants;
  assert.equal(words.length,prefix+(expected.metrics.length-1)*stride);
  for(let i=1;i<expected.metrics.length;i++){
    const at=prefix+(i-1)*stride,{target,enrouteSevere}=expected.metrics[i];
    assert.deepEqual([...words.subarray(at,at+3)],[i*size,size,target.visits]);
    // A continuation only reports new damage; saved opening totals are merged by JS.
    if(!request.opening)assert.deepEqual([...words.subarray(at+3,at+9)],
      Array.from({length:6},(_,j)=>enrouteSevere[j]?.count??0));
    assert.deepEqual([...words.subarray(at+9,at+13)],
      [target.sVictories,target.aOrBetter??0,target.flagshipSunk,target.severe]);
  }
  return prefix;
}
function corrupt(request,words,plan,prefix){
  const reject=(bad,label)=>assert.throws(()=>summarizeNative(request,bad,plan),label);
  reject(words.subarray(0,words.length-1),'truncated last group');
  const extra=new Uint32Array(words.length+1);extra.set(words);reject(extra,'extra word');
  const nodes=prefix+14+12,encounters=nodes+7*request.steps.length;
  for(const [at,value] of [[37,words[37]^1],[prefix,0],[prefix+1,63],[prefix+2,65],[prefix+3,65],
    [prefix+9,65],[prefix+10,65],[prefix+11,65],[prefix+12,65],[prefix+13,words[prefix+13]^1],
    [nodes,63],[encounters,words[encounters]+1],[words.length-1,65]]){
    const bad=words.slice();bad[at]=value;reject(bad,`corrupt word ${at}`);
  }
  for(let i=0;i<6;i++){
    const bad=words.slice();new DataView(bad.buffer).setFloat64((prefix+14+2*i)*4,NaN,true);
    reject(bad,`non-finite aggregate ${i}`);
  }
}
if(dir)test('CPU and GPUs match compact journeys and independent JS for full routes and v3 continuations',async()=>{
  const cases=Object.entries(contexts).map(([name,context])=>{
    const {probe,metrics}=replay(context);
    return {name,context,expected:{probe,metrics}};
  });
  // A different number and order of independent trials on the same tables.
  const draws=[seeds[2],seeds[1]],second=packet(contexts.smoke,draws);
  const {probe,metrics}=replay(contexts.smoke,draws);
  const devices=await listDevices(dir);
  for(const args of [['--cpu','6'],...devices.map((_,i)=>['--gpu',String(i)])]){
    const runner=new Runner(dir,args);
    try{
      for(const {name,context,expected} of cases){
        const group=openingGroup(seeds),resume=name==='ordinary'||name==='salvo';
        if(resume)context.steps[0].shared=new Map();
        const request=packet(context);
        const capture=resume?group.capture(request,size,group.match(context,seeds,size).depth):null;
        async function compare(req){
          const label=`${args.join(' ')} ${name} v${req.data[1]}`,plan=summaryPlan(req,size);
          assert(plan,label);
          const compact=await runner.runRoute(req,{compact:true});
          const reference=summarizeSeries(req,compact,size,req.opening?undefined:capture);
          assert.deepEqual(reference,expected,`${label} compact vs JS`);
          const words=await runner.runRouteSummary(req,plan,{pool:true});
          assert(words instanceof Uint32Array,label);
          const prefix=checkGroups(req,words,expected);
          assert.deepEqual(words.subarray(0,prefix),compact.subarray(0,prefix),`${label} detail`);
          const result=summarizeNative(req,words,plan);
          assert.deepEqual(result,reference,`${label} summary vs compact`);
          assert.deepEqual(result,expected,`${label} summary vs JS`);
          if(name==='smoke'){
            corrupt(req,words,plan,prefix);
            const nextPlan=summaryPlan(second,size);
            assert(nextPlan);
            const next=await runner.runRouteSummary(second,nextPlan,{pool:true});
            const actual=summarizeNative(second,next,nextPlan);
            assert.deepEqual(actual,{probe,metrics},`${label} changed seeds`);
            assert.deepEqual(actual,summarizeSeries(second,await runner.runRoute(second,{compact:true}),size));
          }
          return reference;
        }
        const result=await compare(request);
        if(capture){
          capture.commit(result);
          const {opening}=group.match(context,seeds,size);
          const suffix=packet(context,seeds,opening);
          assert.equal(suffix.data[1],3);assert.equal(suffix.steps.length,1);
          await compare(suffix);
        }
      }
    }finally{await runner.close();}
  }
});
