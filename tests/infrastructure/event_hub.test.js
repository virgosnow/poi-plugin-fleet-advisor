'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createEventHub}=require('../../src/infrastructure/sync/event_hub');

class Target {
  constructor(){this.listeners=new Map();}
  addEventListener(type,fn){const set=this.listeners.get(type)||new Set();set.add(fn);this.listeners.set(type,set);}
  removeEventListener(type,fn){this.listeners.get(type)?.delete(fn);}
  send(type,detail){for(const fn of [...(this.listeners.get(type)||[])])fn({type,detail});}
}
function setup(overrides={}){
  const target=new Target(),state={session:'opaque',time:100,store:{fleet:[1],task:'active'}};
  const hub=createEventHub(target,{sessionKey:'opaque',getSession:()=>state.session,now:()=>state.time,
    snapshotDetail:d=>d,snapshotStore:()=>state.store,...overrides});
  return {target,state,hub};
}
test('buffers immutable event-time data and transfers exclusive ownership synchronously',()=>{
  const {target,state,hub}=setup(),first=[],second=[];
  const detail={path:'/x',body:{value:1}};
  target.send('game.response',detail);detail.body.value=9;state.store.fleet.push(2);state.time=200;
  const lease=hub.claim(e=>first.push(e));
  assert.deepEqual(first,[{sequence:1,type:'game.response',time:100,detail:{path:'/x',body:{value:1}},store:{fleet:[1],task:'active'}}]);
  assert.equal(hub.claim(()=>{}),null);
  target.send('game.request',{path:'/y'});
  assert.equal(first[1].time,200);assert.equal(lease.release(),true);assert.equal(lease.release(),false);
  target.send('network.error',{code:1});state.store.task='changed';
  const next=hub.claim(e=>second.push(e));
  assert.equal(second[0].sequence,3);assert.equal(second[0].store.task,'active');
  assert.equal(lease.active,false);assert.equal(next.active,true);hub.dispose();
});
test('reentrant events preserve ordering and release does not duplicate delivery',()=>{
  const {target,hub}=setup(),seen=[];let lease;
  lease=hub.claim(e=>{seen.push(e.sequence);if(e.sequence===1){target.send('game.response',{n:2});lease.release();}});
  target.send('game.request',{n:1});assert.deepEqual(seen,[1]);assert.equal(hub.buffered,1);
  hub.claim(e=>seen.push(e.sequence));assert.deepEqual(seen,[1,2]);hub.dispose();
});
test('overflow, session changes and login invalidate explicitly',()=>{
  for(const kind of ['overflow','session_changed','session_started']){
    const failures=[],{target,state,hub}=setup({maxEvents:1,onInvalid:r=>failures.push(r)});
    target.send('game.request',{n:1});
    if(kind==='overflow')target.send('game.response',{n:2});
    if(kind==='session_changed'){state.session='another';target.send('game.response',{n:2});}
    if(kind==='session_started')target.send('game.start',{});
    assert.equal(hub.status,'untrusted');assert.equal(hub.reason,kind);assert.deepEqual(failures,[kind]);
    assert.equal(hub.buffered,1);assert.equal(hub.claim(()=>{}),null);hub.dispose();
  }
});
test('snapshot failures and asynchronous callbacks reject rather than silently skip',()=>{
  for(const overrides of [{snapshotStore:()=>null},{snapshotDetail:()=>()=>{}},{snapshotStore:()=>Promise.resolve({})}]){
    const {target,hub}=setup(overrides);target.send('game.response',{});
    assert.equal(hub.reason,'snapshot_failed');assert.equal(hub.buffered,0);hub.dispose();
  }
  const {target,hub}=setup();hub.claim(()=>Promise.resolve());target.send('game.response',{});
  assert.equal(hub.reason,'delivery_failed');assert.equal(hub.buffered,1);hub.dispose();
});
test('rejects shared memory and accessor-bearing snapshots',()=>{
  for(const value of [new SharedArrayBuffer(8),{get secret(){return 1;}}]){
    const {target,hub}=setup({snapshotStore:()=>({value})});
    target.send('game.response',{});assert.equal(hub.reason,'snapshot_failed');hub.dispose();
  }
});
test('failed delivery retains original snapshot and blocks new owners',()=>{
  const {target,hub}=setup();target.send('game.request',{x:1});
  hub.claim(e=>{e.detail.x=2;throw Error('failed');});
  assert.equal(hub.reason,'delivery_failed');assert.equal(hub.buffered,1);assert.equal(hub.claim(()=>{}),null);hub.dispose();
});
test('one hub per target, disposal detaches and permits a fresh hub',()=>{
  const {target,hub}=setup();assert.throws(()=>createEventHub(target,{}),/already exists/);
  hub.dispose();hub.dispose();target.send('game.response',{});assert.equal(hub.status,'disposed');
  assert.equal([...target.listeners.values()].every(s=>s.size===0),true);
  const other=createEventHub(target,{sessionKey:'a',getSession:()=> 'a',snapshotDetail:x=>x,snapshotStore:()=>({})});other.dispose();
});
test('session is checked at claim even without traffic',()=>{
  const {state,hub}=setup();state.session='changed';assert.equal(hub.claim(()=>{}),null);assert.equal(hub.reason,'session_changed');hub.dispose();
});
