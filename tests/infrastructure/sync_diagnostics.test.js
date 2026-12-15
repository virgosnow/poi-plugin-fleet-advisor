'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {SyncDiagnostics}=require('../../src/infrastructure/sync/sync_diagnostics');

test('diagnostics print fixed messages by default, rate limit repeats and ignore unknown input',()=>{
  let now=1000;const lines=[];
  const log=new SyncDiagnostics({now:()=>now,write:line=>lines.push(line)});
  log.report('identity_unavailable');log.report('identity_unavailable');log.report('private-test-token');
  assert.equal(lines.length,1);assert.match(lines[0],/identity_unavailable/);
  now+=60000;log.report('identity_unavailable');log.report('identity_verified');
  assert.equal(lines.length,3);assert(!lines.join(' ').includes('private-test-token'));
});

test('cached status is edge-triggered per channel, even after the rate-limit window',()=>{
  let now=0;const codes=[],log=new SyncDiagnostics({now:()=>now,write:(_,code)=>codes.push(code)});
  const hit=()=>{log.report('quest_cached');log.report('practice_cached');};
  hit();now+=3600000;log.report('waiting_idle');log.report('quest_unknown');hit();
  assert.deepEqual(codes.splice(0),['quest_cached','practice_cached','waiting_idle']);
  log.report('quest_read');hit();log.report('practice_ready');hit();
  assert.deepEqual(codes.splice(0),['quest_read','quest_cached','practice_ready','practice_cached']);
  log.report('quest_failed');hit();log.report('quest_failed');hit();
  assert.deepEqual(codes.splice(0),['quest_failed','quest_cached','quest_cached']);
  log.report('practice_backoff');hit();log.resetSession();hit();log.report('quest_failed');
  assert.deepEqual(codes.splice(0),['practice_backoff','practice_cached','quest_cached','practice_cached']);
  now+=60000;log.report('quest_failed');hit();
  assert.deepEqual(codes.splice(0),['quest_failed','quest_cached']);
  log.report('quest_waiting');hit();log.report('practice_exhausted');hit();
  assert.deepEqual(codes,['quest_cached','practice_cached']);
});

test('shared failures rearm both channels without resetting the error throttle',()=>{
  const codes=[],log=new SyncDiagnostics({now:()=>0,write:(_,code)=>codes.push(code)});
  for(const code of ['session_backoff','session_paused','identity_interrupted','context_failed','read_failed','tick_failed']){
    for(let i=0;i<2;i++){
      log.report(code);log.report('practice_cached');log.report('quest_cached');log.report('quest_cached');
    }
    assert.deepEqual(codes.splice(0),[code,'practice_cached','quest_cached','practice_cached','quest_cached']);
  }
});

test('a logging failure cannot stop synchronization',()=>{
  const log=new SyncDiagnostics({write:()=>{throw Error('unavailable');}});
  assert.doesNotThrow(()=>log.report('started'));
});
