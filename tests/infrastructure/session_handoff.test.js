'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const {beginTransfer,TRANSFER}=require('../../src/infrastructure/sync/session_handoff');

function fixture(){
  const session={identity:()=> 'account-A',generation:1,owner:{},gate:{isHeld:true,closed:false},writes:new UpdateGate()};
  const target={},begin=()=>beginTransfer(target,session,'old');
  return {session,target,begin};
}
test('unverified, busy or unprotected sessions leave no reservation',()=>{
  const {session,target,begin}=fixture(),identity=session.identity;
  session.identity=()=>null;assert.throws(begin,/not ready/);session.identity=identity;
  const release=session.writes.enter();assert.throws(begin,/not ready/);release();
  session.gate.isHeld=false;assert.throws(begin,/not ready/);
  assert.deepEqual(Reflect.ownKeys(target),[]);
});
test('the exclusive v1 lease cannot be released by a stale ticket or another instance',()=>{
  const {target,begin}=fixture(),ticket=begin();
  assert.equal(TRANSFER,Symbol.for('poi-plugin-fleet-advisor.maintenance.v1'));
  assert.throws(begin,/not ready/);assert.throws(()=>ticket.finish('other'),/Invalid maintenance lease/);
  assert.equal(target[TRANSFER],ticket);ticket.finish('old');
  const next=begin();assert.throws(ticket.check,/session changed/);
  assert.throws(()=>ticket.finish('old'),/Invalid maintenance lease/);assert.equal(target[TRANSFER],next);
  next.finish('old');assert.equal(target[TRANSFER],undefined);
});
test('checks bind both the verified account and the observation generation',()=>{
  const {session,begin}=fixture(),ticket=begin();ticket.check();
  session.identity=()=> 'account-B';assert.throws(ticket.check,/session changed/);
  session.identity=()=> 'account-A';session.generation++;assert.throws(ticket.check,/session changed/);
});
test('only the expected replacement can consume the detached session once',()=>{
  const {session,target,begin}=fixture(),ticket=begin(),mod={};
  ticket.retire('old');assert.throws(ticket.retired,/still owned/);
  session.owner=null;session.gate.closed=true;ticket.retired();
  ticket.expect({});ticket.cancelExpected();ticket.expect(mod);
  assert.throws(()=>ticket.start({},'new'),/Unapproved/);
  assert.throws(()=>ticket.start(mod,'old'),/Unapproved/);
  ticket.start(mod,'new');assert.throws(()=>ticket.start(mod,'other'),/Unapproved/);
  assert.throws(()=>ticket.staged('new'),/Unprotected/);
  session.owner={};session.gate={isHeld:true,closed:false};ticket.staged('new');
  ticket.finish('new');assert.equal(ticket.next,null);assert.equal(target[TRANSFER],undefined);
});
test('drain rechecks for writes admitted after the idle notification',async()=>{
  const {session,begin}=fixture(),ticket=begin(),release=session.writes.enter();
  const pending=ticket.drain();release();const late=session.writes.enter();
  await assert.rejects(pending,/writes still pending/);late();await ticket.drain();
});
