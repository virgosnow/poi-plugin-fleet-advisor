'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const {RecommendationWorker}=require('../../src/infrastructure/workers/recommendation_worker');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');

test('only visible idle searches warm the exact result without evicting public snapshots',async t=>{
  const storageDir=fs.mkdtempSync(path.join(os.tmpdir(),'fa-idle-'));
  const state=require('../helpers/workbench_fixture')();
  state.info.basic.api_member_id=1;
  const service=new FleetAdvisorService({controller:{dispose(){}},getStore:()=>state,
    storageDir,updateGate:new UpdateGate(),eventTarget:null});
  t.after(async()=>{await service.dispose();fs.rmSync(storageDir,{recursive:true,force:true});});
  await service.cacheReady;
  const args={area:'1-1',target:'boss',fleet:1,fixedShipIds:[],excludedShipIds:[],heldSlots:Array(6).fill(null)};
  const current=()=>true,worker=service.recommendations;
  worker.getDiagnostics=()=>({level:'stages'});
  await service.precomputeNormal(args,current);
  assert.equal(worker.lastProfile,null);
  service.setRecommendationPageActive('normal',true);
  await new Promise(resolve=>setImmediate(resolve));
  state.sortie={sortieStatus:[true]};
  await service.precomputeNormal(args,current);
  assert.equal(worker.lastProfile,null);
  state.sortie.sortieStatus[0]=false;
  await service.precomputeNormal(args,current);
  assert.equal(worker.lastProfile?.counters['cache.result.miss'],1);
  assert.equal(service.snapshots.items.size,0);
  const {snapshotId}=service.createSnapshot();
  const result=await service.recommendNormalFleet({...args,snapshotId});
  assert.equal(worker.lastProfile.counters['cache.result.hit'],1);
  assert.equal(result.snapshotId,snapshotId);
  assert(result.recommendations.length);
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

test('exact foreground match takes over idle progress and cancellation without occupying another worker',async t=>{
  const {jobs,worker,gate,settings}=setup(t),progress=[];
  let live=true;
  const warm=worker.precomputeNormal({inventory:1},{area:'6-4'},()=>live);
  await tick();
  assert.equal(gate.reason,'warmup');assert(jobs[0].settings.threads<=2);assert.equal(settings.threads,6);
  assert.throws(()=>gate.acquire(),{code:'BUSY'});
  const run=worker.run('recommendNormalFleet',{inventory:1},{area:'6-4',snapshotId:'new'},p=>progress.push(p),()=>true);
  live=false;worker.stopPrecompute();
  jobs[0].emit('message',{progress:'pilot'});jobs[0].finish('ok');
  assert.equal(await run,'ok');await warm;
  assert.deepEqual(progress,['pilot']);assert.equal(jobs.length,1);assert.equal(gate.active,0);
});
test('changed inventory, options or foreground method preempt only the speculative job',async t=>{
  for(const [method,store,args] of [
    ['recommendNormalFleet',{id:2},{area:'6-4'}],['recommendNormalFleet',{id:1},{area:'6-5'}],
    ['recommendExpeditionFleet',{id:1},{area:'6-4'}]
  ]){
    const {jobs,worker}=setup(t);
    const warm=assert.rejects(worker.precomputeNormal({id:1},{area:'6-4'},()=>true));
    await tick();
    const run=worker.run(method,store,args);
    await warm;await tick();
    assert(jobs[0].stopped);assert.equal(jobs[1].settings.threads,6);
    worker.stopPrecompute();jobs[1].finish('done');assert.equal(await run,'done');
  }
});
test('abandoned page and maintenance release speculative work without publishing results',async t=>{
  const {jobs,worker,gate}=setup(t);
  await worker.precomputeNormal({}, {},()=>false);assert.equal(jobs.length,0);
  const warm=assert.rejects(worker.precomputeNormal({}, {},()=>true));
  await tick();worker.stopPrecompute();await warm;
  assert(jobs[0].stopped);assert(worker.isIdle());
  const release=gate.acquire();
  await assert.rejects(worker.precomputeNormal({}, {},()=>true),{code:'BUSY'});release();
  assert.equal(jobs.length,1);assert(!worker.idleSearch);
});