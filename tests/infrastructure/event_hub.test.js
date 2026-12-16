'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {getEventListeners}=require('node:events');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const {attachLiveObservers}=require('../../src/infrastructure/sync/event_hub');
const types=['game.request','game.response','game.start','network.error','network.invalid.result'];

function setup(t){
  const target=new EventTarget(),seen=[],failures=[],writes=new UpdateGate();
  const session={writes,readStore:()=>seen.length,deliver:(...args)=>seen.push(args),invalidate:why=>failures.push(why)};
  const hub=attachLiveObservers(target,session);t.after(()=>hub.dispose());
  const send=(type,detail)=>target.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{detail}));
  return {target,session,hub,send,seen,failures};
}
test('live delivery uses the current store synchronously without altering host events',t=>{
  const {target,send,seen,failures,hub}=setup(t),native=[];
  for(const [i,type] of types.entries()){
    const detail=Object.freeze({i});target.addEventListener(type,e=>native.push(e.detail));
    assert.equal(send(type,detail),true);assert.equal(native[i],detail);
    assert.deepEqual(seen[i],[type,detail,i]);assert.equal(hub.sequence,i+1);
  }
  assert.deepEqual(failures,[]);
});
test('nested dispatch invalidates without replay or a second sequence number',t=>{
  const {session,send,hub,seen,failures}=setup(t);
  session.deliver=type=>{seen.push(type);if(type==='game.request')send('game.response');};
  send('game.request');send('game.start');
  assert.deepEqual(seen,['game.request','game.start']);
  assert.deepEqual(failures,['reentrant_event']);assert.equal(hub.sequence,2);
});
test('a thrown observer releases the write and dispatch guards; a rejected promise drains safely',async t=>{
  const {session,send,failures}=setup(t);
  session.deliver=()=>{throw Error('failed');};send('game.request');
  assert.deepEqual(failures,['delivery_failed']);assert.equal(session.writes.active,0);
  session.deliver=()=>Promise.reject(Error('late failure'));send('game.response');
  assert.equal(session.writes.active,1);assert.equal(failures.at(-1),'async_delivery');
  await session.writes.onIdle();assert.deepEqual(failures,['delivery_failed','async_delivery','delivery_failed']);
});
test('the v1 observer is exclusive and disposal removes listeners and disables stale callbacks',t=>{
  const {target,session,hub,seen}=setup(t),key=Symbol.for('poi-plugin-fleet-advisor.event-hub.v1');
  const [stale]=getEventListeners(target,'game.request');
  assert.equal(target[key],hub);assert.throws(()=>attachLiveObservers(target,session),/already exists/);
  hub.dispose();hub.dispose();stale({});assert.equal(hub.active,false);assert.deepEqual(seen,[]);
  for(const type of types)assert.equal(getEventListeners(target,type).length,0);
  attachLiveObservers(target,session).dispose();
});
test('partial installation rolls back the listeners and reservation',t=>{
  const target=new EventTarget(),add=target.addEventListener.bind(target);
  t.mock.method(target,'addEventListener',(type,fn)=>{if(type==='game.start')throw Error('blocked');add(type,fn);});
  assert.throws(()=>attachLiveObservers(target,{}),/blocked/);
  for(const type of types)assert.equal(getEventListeners(target,type).length,0);
  target.addEventListener.mock.restore();attachLiveObservers(target,{}).dispose();
});
