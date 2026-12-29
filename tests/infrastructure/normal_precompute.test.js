'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const {RecommendationWorker}=require('../../src/infrastructure/workers/recommendation_worker');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');

test('only shared facts are warmed and reused by two independent foreground searches',async t=>{
  const storageDir=fs.mkdtempSync(path.join(os.tmpdir(),'fa-idle-'));
  const state=require('../helpers/workbench_fixture')();
  state.info.basic.api_member_id=1;
  state.const.$equips[1]={api_id:1,api_type:[0,0,1,1],api_houg:2,api_name:'gun'};
  state.const.$shipTypes={1:{api_equip_type:{1:1}},2:{api_equip_type:{1:1}},3:{api_equip_type:{1:1}}};
  state.info.equips[1]={api_id:1,api_slotitem_id:1,api_level:0};
  state.info.ships[1].api_slot[0]=1;
  const service=new FleetAdvisorService({controller:{dispose(){}},getStore:()=>state,
    storageDir,updateGate:new UpdateGate(),eventTarget:null});
  t.after(async()=>{await service.dispose();fs.rmSync(storageDir,{recursive:true,force:true});});
  await service.cacheReady;
  const args={area:'1-1',target:'boss',fleet:1,fixedShipIds:[],excludedShipIds:[],heldSlots:Array(6).fill(null)};
  const current=()=>true,worker=service.recommendations;
  worker.getDiagnostics=()=>({level:'stages'});
  await service.precomputeShared(current);
  assert.equal(worker.lastProfile,null);
  service.setRecommendationPageActive('normal',true);
  await new Promise(resolve=>setImmediate(resolve));
  state.sortie={sortieStatus:[true]};
  await service.precomputeShared(current);
  assert.equal(worker.lastProfile,null);
  state.sortie.sortieStatus[0]=false;
  service.controller.running=true;
  assert.equal(await service.precomputeShared(current),false,'active application takes priority');
  service.controller.running=false;
  assert.equal(worker.lastProfile,null);
  service.computationSettings={...service.computationSettings,resultCache:false};
  assert.equal(await service.precomputeShared(current),true);
  const first=worker.lastProfile;
  assert.equal(first.method,'precomputeShared');
  assert.equal(first.counters['cache.result.disabled'],1);
  assert.equal(first.counters['calculation.hullCombat.misses'],8);
  assert.equal(first.counters['calculation.equipmentEligibility.misses'],2);
  assert.equal(fs.readdirSync(worker.cacheDir,{recursive:true}).filter(file=>file.endsWith('.bin')).length,2);
  assert.equal(service.snapshots.items.size,0);
  state.info.basic.api_experience=10;
  state.info.ships[1].api_cond--;
  state.info.ships[1].api_nowhp=15;
  state.info.maps={65:{api_gauge_num:2}};
  state.info.equips[3]={...state.info.equips[1],api_id:3};
  assert.equal(await service.precomputeShared(current),true);
  assert.equal(worker.lastProfile,first,'unrelated changes must not start another worker');
  service.computationSettings={...service.computationSettings,resultCache:true};
  const {snapshotId}=service.createSnapshot();
  for(const area of ['1-1','1-2']){
    const result=await service.recommendNormalFleet({...args,area,snapshotId});
    const counts=worker.lastProfile.counters;
    assert.equal(counts['cache.result.miss'],1);
    assert(counts['calculation.hullCombat.hits']>0,JSON.stringify(counts));
    assert(counts['calculation.equipmentEligibility.loaded']>=2);
    assert.equal(result.snapshotId,snapshotId);
    assert(result.recommendations.length);
    service.computationSettings={...service.computationSettings,resultCache:false,calculationCache:false};
    const cold=await service.recommendNormalFleet({...args,area,snapshotId});
    assert.deepEqual(result,cold);
    service.computationSettings={...service.computationSettings,resultCache:true,calculationCache:true};
  }
  const calls=t.mock.method(worker,'precomputeShared',async()=>true);
  await service.clearRecommendationCache('results');
  await service.precomputeShared(current);assert.equal(calls.mock.callCount(),0);
  state.info.equips[1].api_level=6;
  await service.precomputeShared(current);assert.equal(calls.mock.callCount(),1);
  const [input,check]=calls.mock.calls[0].arguments;
  assert.deepEqual(Object.keys(input.info),['ships','equips']);
  assert.deepEqual(Object.keys(input.info.equips),['1']);
  assert.equal(check,current);
  await service.clearRecommendationCache('calculations');
  await service.precomputeShared(current);assert.equal(calls.mock.callCount(),2);
});

test('idle aircraft rankings feed the selected route worker without caching reservations',async t=>{
  const {store,report,option,landBases}=require('../helpers/air_support_fixture')();
  const storageDir=fs.mkdtempSync(path.join(os.tmpdir(),'fa-aircraft-'));
  store.info.basic.api_member_id=1;
  const service=new FleetAdvisorService({controller:{dispose(){}},getStore:()=>store,
    storageDir,updateGate:new UpdateGate(),eventTarget:null});
  t.after(async()=>{await service.dispose();fs.rmSync(storageDir,{recursive:true,force:true});});
  await service.cacheReady;
  const current=()=>true,worker=service.recommendations;
  worker.getDiagnostics=()=>({level:'stages'});
  service.setRecommendationPageActive('normal',true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(await service.precomputeShared(current),true);
  const first=worker.lastProfile;
  assert.equal(first.counters['calculation.landBaseTemplates.misses'],1);
  store.info.ships[1].api_cond--;
  store.info.airbase[0].api_plane_info[0].api_count=12;
  landBases[0].slots[0].count=12;
  assert.equal(await service.precomputeShared(current),true);
  assert.equal(worker.lastProfile,first);
  const input={store,report,option,proposal:{autoFit:true,bases:landBases}};
  const selected=await service.selectWorkbenchLandBaseCombat(input,current);
  const counts=worker.lastProfile.counters;
  assert.equal(counts['calculation.landBaseTemplates.loaded'],1);
  assert.equal(counts['calculation.landBaseTemplates.hits'],1);
  assert(!selected.incomplete);
  assert(['ready','partial'].includes(selected.fitStatus));
  assert(selected.assessment.samples>=1024);
  const active=selected.proposal.bases.filter(b=>b.targets.some(Boolean));
  assert.equal(active.length,2);
  assert.equal(new Set(active.flatMap(b=>b.slots.map(s=>s.itemId))).size,8);
  const profile=worker.lastProfile;
  assert.deepEqual(await service.selectWorkbenchLandBaseCombat(input,current),JSON.parse(JSON.stringify(selected)));
  assert.equal(worker.lastProfile,profile);
  for(const field of ['api_alv','api_level']){
    store.info.equips[110][field]=3;
    assert.equal(await service.precomputeShared(current),true);
    assert.equal(worker.lastProfile.method,'precomputeShared');
    assert.equal(worker.lastProfile.counters['calculation.landBaseTemplates.misses'],1);
  }
});

const tick=()=>new Promise(done=>setImmediate(done));
function setup(t){
  const gate=new UpdateGate(),jobs=[],settings={threads:6};
  const worker=new RecommendationWorker({updateGate:gate,cacheDir:'unused',getSettings:()=>settings,getDiagnostics:()=>null,
    createWorker:(_,options)=>{
      const child=new EventEmitter();
      child.terminate=async()=>{child.stopped=true;};
      child.finish=result=>child.emit('message',{ok:true,result});
      jobs.push(Object.assign(child,options.workerData));return child;
    }});
  t.after(()=>worker.dispose());
  return {jobs,worker,gate,settings};
}

test('shared work uses one thread and cannot be requested or adopted as a search',async t=>{
  const {jobs,worker,gate,settings}=setup(t);
  await assert.rejects(worker.run('precomputeShared',{},{}),/Unsupported/);
  const warm=worker.precomputeShared({inventory:1},()=>true);
  await tick();
  assert.equal(gate.reason,'warmup');assert.equal(jobs[0].settings.threads,1);assert.equal(settings.threads,6);
  assert.equal(jobs[0].settings.resultCache,false);assert.equal(settings.resultCache,undefined);
  assert.deepEqual(jobs[0].args,{});assert.equal(jobs[0].method,'precomputeShared');
  assert.throws(()=>gate.acquire(),{code:'BUSY'});
  jobs[0].finish(true);
  assert.equal(await warm,true);assert.equal(gate.active,0);
});
test('changed inventory, options or foreground method preempt only the speculative job',async t=>{
  for(const [method,store,args] of [
    ['recommendNormalFleet',{id:2},{area:'6-4'}],['recommendNormalFleet',{id:1},{area:'6-5'}],
    ['recommendExpeditionFleet',{id:1},{area:'6-4'}]
  ]){
    const {jobs,worker}=setup(t);
    const warm=assert.rejects(worker.precomputeShared({id:1},()=>true));
    await tick();
    const run=worker.run(method,store,args);
    await warm;await tick();
    assert(jobs[0].stopped);assert.equal(jobs[1].settings.threads,6);
    worker.stopPrecompute();jobs[1].finish('done');assert.equal(await run,'done');
  }
});
test('abandoned page and maintenance release speculative work without publishing results',async t=>{
  const {jobs,worker,gate}=setup(t);
  await worker.precomputeShared({},()=>false);assert.equal(jobs.length,0);
  const warm=assert.rejects(worker.precomputeShared({},()=>true));
  await tick();worker.stopPrecompute();await warm;
  assert(jobs[0].stopped);assert(worker.isIdle());
  const release=gate.acquire();
  await assert.rejects(worker.precomputeShared({},()=>true),{code:'BUSY'});release();
  assert.equal(jobs.length,1);assert(!worker.idleSearch);
});
