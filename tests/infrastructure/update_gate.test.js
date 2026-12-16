'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
const {QuestProgress}=require('../../src/infrastructure/persistence/quest_progress');
const {RecommendationWorker}=require('../../src/infrastructure/workers/recommendation_worker');

test('admission and maintenance leases are exclusive and releases are idempotent',()=>{
  const gate=new UpdateGate(),outer=gate.enter(),inner=gate.enter();
  assert.throws(()=>gate.acquire(),{code:'BUSY'});
  outer();outer();assert.equal(gate.active,1);assert.throws(()=>gate.acquire(),{code:'BUSY'});
  inner();const lease=gate.acquire();assert.equal(gate.isHeld,true);
  assert.throws(()=>gate.enter(),{code:'BUSY'});assert.throws(()=>gate.acquire(),{code:'BUSY'});
  lease();lease();assert.equal(gate.isHeld,false);gate.enter()();
});

test('busy categories are prioritized, counted independently and never include caller data',async()=>{
  const gate=new UpdateGate();
  const read=gate.enter('background_read'),again=gate.enter('background_read'),other=gate.enter('sensitive detail');
  assert.equal(gate.reason,'plugin_busy');other();assert.equal(gate.reason,'background_read');
  const job=gate.enter('execution');read();read();assert.equal(gate.reason,'execution');
  job();assert.equal(gate.reason,'background_read');again();assert.equal(gate.reason,null);
  const task=gate.track(async()=>{throw Error('failed');},'cache');assert.equal(gate.reason,'cache');
  await assert.rejects(task,/failed/);assert.equal(gate.reason,null);assert.equal(gate.active,0);
  const held=gate.acquire();await gate.close();held();assert.throws(()=>gate.enter(),{code:'BUSY'});
});

test('worker holds admission until queued asynchronous work and cleanup finish',async()=>{
  const gate=new UpdateGate(),worker=new RecommendationWorker({updateGate:gate});let finish;
  const task=worker.maintain(()=>new Promise(resolve=>{finish=resolve;}));
  await Promise.resolve();assert.throws(()=>gate.acquire(),{code:'BUSY'});
  finish();await task;const lease=gate.acquire();await assert.rejects(worker.maintain(()=>{}),{code:'BUSY'});lease();
  await worker.dispose();
});

test('service fails closed unless globally integrated and initialization is guarded',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gate-test-')),gate=new UpdateGate();
  const options={controller:{dispose(){},stop(){}},getStore:()=>({}),storageDir:dir,updateGate:gate,eventTarget:null};
  let service;
  try{
    const lease=gate.acquire();assert.throws(()=>new FleetAdvisorService(options),{code:'BUSY'});
    assert.throws(()=>new QuestProgress(dir,{updateGate:gate}),{code:'BUSY'});lease();
    service=new FleetAdvisorService(options);await service.cacheReady;
    assert.equal(service.acquireUpdateGate,undefined,'only the host can authorize a handoff');
    let done;const task=service.trackUpdateWork(()=>new Promise(resolve=>{done=resolve;}));
    assert.throws(()=>gate.acquire(),{code:'BUSY'});done();await task;
    const hold=gate.acquire();assert.throws(()=>service.trackUpdateWork(()=>{}),{code:'BUSY'});hold();
    assert.throws(()=>service.trackUpdateWork(()=>({get then(){throw Error('then');}})),/then/);
    assert.equal(gate.active,0);
  }finally{await service?.dispose();fs.rmSync(dir,{recursive:true,force:true});}
});
