'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {QuestProgress}=require('../../src/infrastructure/persistence/quest_progress');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const {QuestProgressObserver}=require('../../src/infrastructure/quests/quest_progress_observer');
const {QuestObserver}=require('../../src/infrastructure/quests/quest_observer');
const {syncQuests}=require('../../src/infrastructure/quests/quest_sync');
const row=(id,state=2)=>({api_no:id,api_state:state,api_title:`Quest ${id}`});
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-quest-snapshot-'));
  t.after(()=>{assert(path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(dir,{recursive:true,force:true});});
  const store={info:{basic:{api_member_id:'private-account-123'},quests:{activeQuests:{}}}},now=()=>1700000000000;
  const make=()=>{const cache=new QuestProgress(dir,{now}),observer=new QuestObserver({getState:()=>store,now});observer.setCache(cache);return {cache,observer};};
  return {dir,store,make};
}
test('passive snapshots, counts, reconciliation and their callbacks remain admitted through unload',async t=>{
  const f=fixture(t),gate=new UpdateGate(),updateGate={isHeld:true,enter:()=>gate.enter()};
  const now=()=>1700000000000;
  const cache=new QuestProgress(f.dir,{updateGate,now}),observer=new QuestObserver({getState:()=>f.store,now});observer.setCache(cache);
  let finish,notify;
  const blocked=new Promise(resolve=>{finish=resolve;}),notification=new Promise(resolve=>{notify=resolve;});
  const counts=new QuestProgressObserver({progress:cache,onChange:()=>notification});
  cache.pending=blocked;
  const task={id:12,code:'test',period:'daily'},goal={key:'goal',count:2};
  const increment=cache.increment(f.store,task,goal);
  observer.observe({path:'/kcsapi/api_get_member/questlist',postBody:{api_tab_id:0},body:{api_count:1,api_list:[row(12)]}});
  counts.observe({path:'/kcsapi/api_get_member/questlist',body:{api_list:[row(12)]}},f.store);
  assert.throws(()=>gate.acquire(),{code:'BUSY'});let closed=false;
  const closing=Promise.all([cache.dispose(),observer.dispose(),counts.dispose()]).then(()=>{closed=true;});
  finish();await increment;await cache.pending;
  assert.equal(closed,false);assert.throws(()=>gate.acquire(),{code:'BUSY'});
  notify();await closing;assert.equal(gate.active,0);
  const restored=f.make();assert.equal(restored.cache.get(f.store,task,goal),1);
  assert.deepEqual(restored.observer.view().tasks.map(x=>x.api_no),[12]);
});
test('backup recovery holds admission before any new write and a failed save releases it',async t=>{
  const f=fixture(t),first=f.make(),gate=new UpdateGate();
  first.observer.acceptComplete([row(20)]);await first.observer.dispose();
  fs.unlinkSync(first.cache.file);
  const cache=new QuestProgress(f.dir,{updateGate:gate,getCacheLimit:()=>0});
  assert.throws(()=>gate.acquire(),{code:'BUSY'});await cache.pending;
  assert.equal(gate.active,0);assert.ok(fs.existsSync(cache.file));
  await assert.rejects(cache.saveQuestSnapshot('a'.repeat(64),{version:1}),/空间不足/);
  await cache.dispose();assert.equal(gate.active,0);
});
test('a complete server snapshot restores per account, refreshes and replaces the cache',async t=>{
  const f=fixture(t),first=f.make();assert(first.observer.acceptComplete([row(10),row(20,1)]));await first.cache.pending;
  const second=f.make();assert.deepEqual(second.observer.view().tasks.map(x=>x.api_no),[10,20]);
  assert.equal(second.observer.hasComplete(),true);assert.equal(second.observer.hasFreshComplete(),false);
  f.store.info.basic.api_member_id=456;assert.equal(second.observer.view().known,false);
  f.store.info.basic.api_member_id='private-account-123';assert.deepEqual(second.observer.view().tasks.map(x=>x.api_no),[10,20]);
  let result='incomplete';const reader={readAll:async()=>result==='ready'?{status:'ready',tasks:[row(30)]}:{status:'incomplete'},context:async()=>({sessionKey:'s'})};
  assert.equal((await syncQuests({observer:second.observer,reader,sessionKey:'s'})).status,'incomplete');
  assert.deepEqual(second.observer.view().tasks.map(x=>x.api_no),[10,20]);
  result='ready';assert.equal((await syncQuests({observer:second.observer,reader,sessionKey:'s'})).status,'ready');await second.cache.pending;
  assert.equal(second.observer.hasFreshComplete(),true);assert.deepEqual(second.observer.view().tasks.map(x=>x.api_no),[30]);
  const third=f.make();assert.deepEqual(third.observer.view().tasks.map(x=>x.api_no),[30]);assert.equal(third.observer.hasFreshComplete(),false);
  assert(!fs.readFileSync(second.cache.file,'utf8').includes('private-account-123'),'raw account identifiers are not persisted');
});
test('known empty snapshots restore, and explicit cache clearing removes them',async t=>{
  const f=fixture(t),first=f.make();assert(first.observer.acceptComplete([]));await first.cache.pending;
  const second=f.make();assert.deepEqual(second.observer.view().tasks,[]);assert.equal(second.observer.hasComplete(),true);
  await second.cache.clearCache();assert.equal(f.make().observer.view().known,false);
});
test('an invalid cached snapshot does not create tasks or block refresh',async t=>{
  const f=fixture(t),first=f.make();assert(first.observer.acceptComplete([row(10)]));await first.cache.pending;
  const data=JSON.parse(fs.readFileSync(first.cache.file,'utf8')),key=Object.keys(data.snapshots)[0];
  data.snapshots[key].tasks=[row(10),row(10)];fs.writeFileSync(first.cache.file,JSON.stringify(data));
  const restored=f.make();assert.equal(restored.observer.view().known,false);assert.equal(restored.observer.hasFreshComplete(),false);
});
test('a claimed task is removed from the saved baseline until the next full refresh',async t=>{
  const f=fixture(t),first=f.make();first.observer.acceptList({api_list:[row(99)]});await first.cache.pending;
  assert.equal(f.make().observer.view().known,false,'a partial read is not saved as a complete baseline');
  first.observer.acceptComplete([row(10),row(20)]);await first.cache.pending;
  first.observer.observe({path:'/kcsapi/api_req_quest/clearitemget',postBody:{api_quest_id:10},body:{}});await first.cache.pending;
  const restored=f.make();assert.deepEqual(restored.observer.view().tasks.map(x=>x.api_no),[20]);
  assert.deepEqual(restored.observer.view().claimedTaskIds,[10]);assert.equal(restored.observer.hasComplete(),false);
  const previous=first.observer.view().claimEvents,evidence=restored.observer.view().claimEvents;
  assert.equal(previous.seq,1);assert.notEqual(evidence.sessionId,previous.sessionId);
  assert.equal(evidence.accountKey,previous.accountKey);assert.equal(evidence.seq,0);assert.deepEqual(evidence.events,[]);
  assert(!fs.readFileSync(first.cache.file,'utf8').includes(previous.sessionId));
  assert.equal(restored.observer.hasFreshComplete(),false);
});
