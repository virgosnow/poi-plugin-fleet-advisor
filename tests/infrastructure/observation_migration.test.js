'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {prepareMigration}=require('../../src/infrastructure/sync/observation_migration');
const {BattleEvents}=require('../../src/infrastructure/sync/battle_events');
const {SyncDiagnostics}=require('../../src/infrastructure/sync/sync_diagnostics');
const {preflight}=require('../../tools/dev/reload-transaction');
const protocol=require('../../src/infrastructure/sync/observation_protocol.json');

function fixture(schema){
  const session={schema,owner:{mcpEnabled:true},reader:{updateGate:{enter:()=>1}},readStore:()=>1,diagnostics:{}};
  const types={battleEvents:BattleEvents,reader:class Reader{}};
  if(schema===2){
    session.battleMonitoring=true;
    session.battleEvents=new BattleEvents();
    const old=session.battleEvents;
    old.seq=502;old.rows=Array.from({length:500},(_,i)=>({seq:i+3,type:'node'}));
  }
  const commit=()=>prepareMigration(session,types)({},()=>3,{enter:()=>3});
  return {session,commit};
}

test('runtime declaration matches the preflight allowlist, including Windows manifest paths',()=>{
  const snapshot={files:[{name:'src\\infrastructure\\sync\\observation_protocol.json',data:Buffer.from(JSON.stringify(protocol)).toString('base64')}]};
  for(const schema of [1,2,3,4,0,null]){
    const result=preflight({updateProtocol:{version:1,schema}},snapshot);
    assert.equal(result.mode,schema===3?'adopt':schema===1||schema===2?'migrate':'reject');
  }
});

test('schema 1 enables a fresh journal only at commit and upgrades diagnostics',()=>{
  const {session,commit}=fixture(1),reader=session.reader,store=session.readStore;
  const revert=commit();assert.equal(session.battleMonitoring,true);assert.equal(session.schema,3);
  assert(session.diagnostics instanceof SyncDiagnostics);assert.equal(session.reader,reader);
  assert.equal(reader.updateGate.enter(),3);assert.deepEqual(session.battleEvents.query().items,[]);
  revert();assert.equal(session.schema,1);assert.equal(reader.updateGate.enter(),1);assert.equal(session.readStore,store);
  assert(!('battleEvents' in session));assert(!('battleMonitoring' in session));
});

test('a partial commit restores prototypes, read operations and fields on failure',()=>{
  const {session,commit}=fixture(1);
  Object.defineProperty(session,'schema',{writable:false});
  assert.throws(commit,TypeError);assert.equal(session.schema,1);assert(!('battleEvents' in session));
  assert.equal(Object.getPrototypeOf(session),Object.prototype);assert.equal(Object.getPrototypeOf(session.reader),Object.prototype);
  assert.equal(Object.getPrototypeOf(session.diagnostics),Object.prototype);assert.equal(session.reader.updateGate.enter(),1);
});

test('schema 2 rollback restores the last 500 rows including observations during activation',()=>{
  const {session,commit}=fixture(2),legacy=session.battleEvents,stream=legacy.stream;
  const revert=commit();assert.equal(session.schema,3);
  session.battleEvents.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:2},body:{api_no:2,api_maparea_id:1,api_mapinfo_no:1}});
  revert();assert.equal(session.schema,2);assert.equal(session.battleEvents,legacy);
  assert.equal(legacy.seq,504);assert.equal(legacy.stream,stream);assert.equal(legacy.run.node,2);
  assert.deepEqual(legacy.rows.map(row=>row.seq),Array.from({length:500},(_,i)=>i+5));
  const again=commit();assert.equal(session.battleEvents.query({cursor:`${stream}:502`}).items.length,2);
  session.battleEvents.reset();again();assert.notEqual(legacy.stream,stream);assert.equal(legacy.rows.length,0);
});

test('unknown schema or corrupted journal cannot partially commit',()=>{
  assert.throws(fixture(4).commit,/Unsupported/);
  const {session,commit}=fixture(2);session.battleEvents.rows.pop();
  assert.throws(commit,/Incompatible/);assert.equal(session.schema,2);assert.equal(session.reader.updateGate.enter(),1);
});
