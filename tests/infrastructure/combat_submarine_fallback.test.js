'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {submarineRoutes}=require('../../tools/bench/submarine-cases.cjs');
const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');
const plans=require('../../src/domain/routes/route_plans');
const {profileForRoute}=require('../../src/domain/routes/sortie_profile');
const {prepareSeries}=require('../../native/combat/route_series.cjs');
const {routePacket,unpackRoute}=require('../../native/combat/route_packet.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {compile,packet}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR,seed=0x9e3779b1;
let paths;
test.before(()=>{
  // Reuse only the synthetic hulls and equipment. Resolve both 2-1 branches
  // and their enemy, aircraft and supply data from the normal route planner.
  const {store,scheme}=submarineRoutes().find(r=>r.name==='2-3-submarines');
  const area='2-1',route=evaluateNormalRoute(store,{area,scheme});
  const option=plans.recommendedOptions(area).find(o=>o.id==='2-1-submarines');
  const profile=profileForRoute(area,route,plans.fleetPaths(route,option));
  paths=prepareSeries({store,scheme,profile:{...profile,selectedPathsVerified:true},options:{route}},seed).paths;
});

test('2-1 six-submarine encounters compile on both branches, including boss pursuit',()=>{
  assert.deepEqual(paths.map(({context})=>context.path.join('')).sort(),['CDH','CEDH']);
  for(const {context} of paths){
    assert.deepEqual(context.steps.map(s=>s.id),['C','D','H']);
    assert(context.steps.at(-1).prep.includeNight);
    for(const step of context.steps)for(const {prep} of [step,...step.alternatives])assert(compile(prep),step.id);
    assert(routePacket(context,seed,context.samples));
  }
});

test('2-1 still rejects mixed or short fleets, opening night and uncertain ASW',()=>{
  const [,day,boss]=paths[0].context.steps;
  const carrier=p=>p.foes.find(s=>s.carrier),depth=p=>p.foes.find(s=>s.aswCapable);
  for(const change of [p=>p.allies.pop(),p=>Object.assign(p.allies[0],{stype:2,submarine:false}),
    p=>p.kind='nightBattle',p=>p.area='5-5',p=>carrier(p).enemyAsw.eligible=null,
    p=>carrier(p).enemyAsw.status='unknown',p=>depth(p).enemyAsw.powerMax++,
    p=>depth(p).enemyAsw.smallSonar=null,p=>p.blockingReasonCodes=['enemyAswUnknown']]){
    const p=structuredClone(day.prep);change(p);assert.equal(compile(p),null,String(change));
  }
  for(const change of [p=>carrier(p).nightAsw.eligible=null,p=>depth(p).nightAsw.powerMax++]){
    const p=structuredClone(boss.prep);change(p);assert.equal(compile(p),null,String(change));
  }
});

if(dir)test('2-1 CPU and all OpenCL devices match JS attacks, RNG and both complete route replays',async()=>{
  const seeds=Uint32Array.from({length:128},(_,i)=>Math.imul(i,seed));
  const options={conditions:[19,20,29,32,49,53],fuelByShip:[1,.8,.6,.5,.4,.3]};
  const nodes=paths[0].context.steps.map(({id,prep})=>({name:id,prepared:prep,
    request:packet(compile(prep,options),seeds),expected:reference(prep,options,seeds)}));
  const routes=paths.map(({context})=>{
    const expected=routeReference(context,seed);
    assert(expected.some(j=>j.stoppedBeforeTarget));
    assert(expected.some(j=>j.reachedTarget&&j.steps.at(-1).result.followupNight));
    return {request:routePacket(context,seed,context.samples),expected};
  });
  const devices=await listDevices(dir),timeoutMs=120000;
  for(const args of [['--cpu','6'],...devices.map((_,i)=>['--gpu',String(i)])]){
    const runner=new Runner(dir,args);
    try{
      for(const node of nodes)assertMatch(node.expected,await runner.run(node.request,{timeoutMs}),node,seeds);
      for(const {request,expected} of routes)
        assert.deepEqual(unpackRoute(request,await runner.runRoute(request,{timeoutMs})),expected);
    }finally{await runner.close();}
  }
});
