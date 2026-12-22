'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {prepareMigration}=require('../../src/infrastructure/sync/observation_migration');
const {BattleEvents}=require('../../src/infrastructure/sync/battle_events');
const {SyncDiagnostics}=require('../../src/infrastructure/sync/sync_diagnostics');
const {preflight}=require('../../tools/dev/reload-transaction');
const protocol=require('../../src/infrastructure/sync/observation_protocol.json');

const {UpdateGate}=require('../../src/infrastructure/update_gate');
function fixture(schema){
  const session={schema,owner:{mcpEnabled:true},reader:{updateGate:{enter:()=>1}},readStore:()=>1,diagnostics:{},writes:new UpdateGate()};
  class History{
    dispose(){this.disposed=true;}
    adopt(){this.adopted=true;return ()=>{delete this.adopted;};}
  }
  const types={battleEvents:BattleEvents,battleHistory:History,reader:class Reader{}};
  if(schema===4){session.battleHistory={};session.historyVerified=true;}
  if(schema>=2){
    session.battleMonitoring=true;
    session.battleEvents=new BattleEvents();
  }
  if(schema===2){
    const old=session.battleEvents;
    old.seq=502;old.rows=Array.from({length:500},(_,i)=>({seq:i+3,type:'node'}));
  }
  const commit=()=>prepareMigration(session,types)({},()=>3,{enter:()=>3});
  return {session,types,commit};
}

test('runtime declaration matches the preflight allowlist, including Windows manifest paths',()=>{
  const snapshot={files:[{name:'src\\infrastructure\\sync\\observation_protocol.json',data:Buffer.from(JSON.stringify(protocol)).toString('base64')}]};
  for(const schema of [1,2,3,4,5,0,null]){
    const result=preflight({updateProtocol:{version:1,schema}},snapshot);
    assert.equal(result.mode,schema===4?'adopt':[1,2,3].includes(schema)?'migrate':'reject');
  }
});

test('schema 1 enables a fresh journal only at commit and upgrades diagnostics',()=>{
  const {session,commit}=fixture(1),reader=session.reader,store=session.readStore;
  const revert=commit();assert.equal(session.battleMonitoring,true);assert.equal(session.schema,4);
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
  const revert=commit();assert.equal(session.schema,4);
  session.battleEvents.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:2},body:{api_no:2,api_maparea_id:1,api_mapinfo_no:1}});
  revert();assert.equal(session.schema,2);assert.equal(session.battleEvents,legacy);
  assert.equal(legacy.seq,504);assert.equal(legacy.stream,stream);assert.equal(legacy.run.node,2);
  assert.deepEqual(legacy.rows.map(row=>row.seq),Array.from({length:500},(_,i)=>i+5));
  const again=commit();assert.equal(session.battleEvents.query({cursor:`${stream}:502`}).items.length,2);
  session.battleEvents.reset();again();assert.notEqual(legacy.stream,stream);assert.equal(legacy.rows.length,0);
});

test('schema 3 gains history only at commit and rollback leaves the active ring intact',async()=>{
  const {session,types}=fixture(3),journal=session.battleEvents;
  const staged=prepareMigration(session,types);
  assert(!('battleHistory' in session));
  const revert=staged({},()=>4,{}),history=session.battleHistory;
  assert(history instanceof types.battleHistory);assert.equal(history.adopted,undefined);
  assert.equal(session.battleEvents,journal);assert.equal(session.schema,4);
  journal.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:2},body:{api_no:2,api_maparea_id:1,api_mapinfo_no:1}});
  revert();await session.writes.onIdle();
  assert.equal(session.schema,3);assert.equal(history.disposed,true);assert(!('battleHistory' in session));
  assert.equal(session.battleEvents,journal);assert.equal(journal.seq,2);
});

test('schema 4 adopts nested history state and reverts it without disposing or rewinding it',()=>{
  const {session,types,commit}=fixture(4),history=session.battleHistory;
  const revert=commit();assert.equal(session.battleHistory,history);
  assert(history instanceof types.battleHistory);assert.equal(history.adopted,true);
  history.seq=12;revert();assert.equal(session.battleHistory,history);
  assert.equal(Object.getPrototypeOf(history),Object.prototype);assert.deepEqual(history,{seq:12});
});

test('wrong history layout or a failed constructor cannot leave a partial migration',()=>{
  const current=fixture(4),old=fixture(3);
  delete current.session.battleHistory;assert.throws(current.commit,/Incompatible/);
  old.session.battleHistory={};assert.throws(old.commit,/Incompatible/);delete old.session.battleHistory;
  old.types.battleHistory=class {constructor(){throw Error('history startup failed');}};
  assert.throws(old.commit,/history startup failed/);
  assert.equal(old.session.schema,3);assert(!('battleHistory' in old.session));
  assert.equal(old.session.reader.updateGate.enter(),1);assert.equal(Object.getPrototypeOf(old.session),Object.prototype);
});

test('unknown schema or corrupted journal cannot partially commit',()=>{
  assert.throws(fixture(5).commit,/Unsupported/);
  const {session,commit}=fixture(2);session.battleEvents.rows.pop();
  assert.throws(commit,/Incompatible/);assert.equal(session.schema,2);assert.equal(session.reader.updateGate.enter(),1);
});
