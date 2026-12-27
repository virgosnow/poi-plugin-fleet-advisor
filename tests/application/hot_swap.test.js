'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {replace}=require('../../tools/dev/reload-transaction');
const {TRANSFER}=require('../../src/infrastructure/sync/session_handoff');
const {ObservationSession}=require('../../src/infrastructure/sync/observation_session');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
const {listOverviewQuests}=require('../../src/domain/quests/quest_overview');
const fixture=require('../helpers/workbench_fixture');
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function hold(){let finish;const promise=new Promise(resolve=>{finish=resolve;});return {promise,finish};}

// Model the old layout and its same-version rollback loader. Only the new
// generation may migrate or undo the migration of this live session.
class LegacySession extends ObservationSession{
  static schema=1;
  constructor(options){
    super(options);this.schema=new.target.schema;delete this.battleHistory;delete this.historyVerified;
    if(this.schema===1){delete this.battleEvents;delete this.battleMonitoring;}
  }
  setBattleMonitoring(enabled){if(this.schema===3)super.setBattleMonitoring(enabled);}
  reset(){assert.fail('A verified handoff must not reset the legacy session');}
  static adopt(session,{gate,types,readStore}){
    assert.equal(session.schema,this.schema);assert.equal(Object.getPrototypeOf(session),this.prototype);
    assert.equal(session.owner,null);assert(session.gate.closed&&gate.isHeld);
    session.gate=gate;
    session.commitObservers=()=>{
      // The restored module installs its own fresh prototypes on these same objects.
      for(const [name,Type] of Object.entries(types))if(name in session)Object.setPrototypeOf(session[name],Type.prototype);
      session.readStore=readStore;delete session.commitObservers;return ()=>{};
    };
    return session;
  }
}

class RingSession extends LegacySession{static schema=3;}

// Load separate CommonJS generations. Persistence is real and isolated.
async function host(t,{legacy=false,historyType}={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fa-test-swap-')),window=new EventTarget(),timers=new Set();
  const store=fixture();store.info.basic.api_member_id=1;store.info.fleets[0].api_ship=[1,-1,-1,-1,-1,-1];
  store.const.$ships[545]={api_id:545,api_name:'Saratoga Mk.II',api_stype:11,api_aftershipid:550};
  store.const.$ships[550]={api_id:550,api_name:'Saratoga Mk.II Mod.2',api_stype:18};store.info.ships[1].api_ship_id=545;
  const entry=path.resolve(__dirname,'../../index.js');
  window.getStore=()=>store;window.document={};let running,doc=123,reads=0,service;
  const generations=[];
  class Reader{
    constructor({updateGate}){this.updateGate=updateGate;this.sessionKey='verified';this.verifiedSessionKey='verified';this.documentId=123;}
    matchesAccount(state){return state.info.basic.api_member_id===1;}
    matchesSession(state){return this.matchesAccount(state)&&this.documentId===doc;}
    async context(){reads++;return {ready:false};}
    async read(){throw Error('Unexpected read');}async readAll(){throw Error('Unexpected read');}
    observeRequest(){}observeResponse(){}observeFailure(){this.verifiedSessionKey=null;}
    observeStart(){this.verifiedSessionKey=null;this.sessionKey=null;}
    async dispose(){this.closed=true;}
  }
  function load(asLegacy=false){
    const out={},Legacy=asLegacy===3?RingSession:LegacySession;
    const local=name=>{
      if(asLegacy&&name==='./src/infrastructure/sync/observation_session')return {ObservationSession:Legacy};
      if(asLegacy&&name==='./'+protocolFile)return {version:1,schema:Legacy.schema,migrateFrom:asLegacy===3?[1,2]:[]};
      if(name==='./src/infrastructure/sync/battle_history'&&(asLegacy||historyType))return {BattleHistory:historyType||class {}};
      if(name==='react')return {};
      if(name==='os')return {homedir:()=>root};
      if(name==='@fortawesome/fontawesome-svg-core')return {library:{}};
      if(name==='./src/ui/shell/plugin_brand')return {register(){},unregister(){}};
      if(name==='./src/ui/shell/panel')return (react,callbacks)=>{out.callbacks=callbacks;return function FleetAdvisorPanel(){};};
      if(name==='./src/application/fleet_advisor_service')return {FleetAdvisorService:class extends FleetAdvisorService{
        constructor(args){super(args);service=this;generations.push(this);}
      }};
      if(name==='./src/host/quest_reader')return {QuestReader:class extends Reader{}};
      if(name==='./src/infrastructure/quests/quest_progress_observer')return {QuestProgressObserver:class extends require('../../src/infrastructure/quests/quest_progress_observer').QuestProgressObserver{}};
      return name.startsWith('./')?require(path.resolve(path.dirname(entry),name)):require(name);
    };
    vm.runInNewContext(fs.readFileSync(entry,'utf8'),{exports:out,require:local,window,__dirname:path.dirname(entry),
      setInterval:fn=>{timers.add(fn);return fn;},clearInterval:fn=>timers.delete(fn)});
    if(asLegacy===true)out.updateProtocol={version:1,schema:1};
    return out;
  }
  const emit=(type,api,body={},postBody={})=>window.dispatchEvent(Object.assign(new Event(type),{detail:{path:'/kcsapi/'+api,body,postBody}}));
  const response=(...args)=>emit('game.response',...args);
  running=load(legacy);running.pluginDidLoad();
  const ready=async()=>{await service.cacheReady;await service.updateGate.onIdle();await turn();};
  await ready();
  const begin=()=>{
    const original=running,api=original.getUpdateGate();assert.equal(api.inspect().idle,true);
    const release=api.acquireUpdateGate(),ticket=release.ticket,report={},log=[];
    const options={original,ticket,report,
      disable:async mod=>{log.push('disable');assert.equal(running,mod);running=null;mod.pluginWillUnload();},
      enable:async mod=>{log.push('enable');running=mod;mod.pluginDidLoad();},load,
      copy:()=>log.push('copy'),restore:()=>log.push('restore'),validate:async()=>log.push('validate'),verify:()=>log.push('verify')};
    return {release,options,ticket,report,log,run:()=>replace(options)};
  };
  t.after(async()=>{
    if(running)await running.pluginWillUnload().catch(()=>{});
    const transfer=window[TRANSFER];if(transfer?.session&&!transfer.session.owner)await transfer.session.dispose();
    fs.rmSync(root,{recursive:true,force:true});
  });
  return {window,begin,load,store,timers,generations,emit,response,ready,root,
    disable(mod){assert.equal(running,mod);running=null;mod.pluginWillUnload();},
    enable(mod){running=mod;mod.pluginDidLoad();},get reads(){return reads;},get service(){return service;},
    get running(){return running;},navigate(){doc++;}};
}

const protocolFile='src/infrastructure/sync/observation_protocol.json';
function rendererPackages(root){
  const sourceRoot=path.join(root,'src'),installed=path.join(root,'installed'),id='poi-plugin-fleet-advisor';
  const pkg={name:id,main:'index.js',files:['index.js',protocolFile]};
  for(const dir of [sourceRoot,installed]){
    const protocol=path.join(dir,protocolFile);
    fs.mkdirSync(path.dirname(protocol),{recursive:true});
    fs.copyFileSync(path.resolve(__dirname,'../..',protocolFile),protocol);
    fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify(pkg));
    fs.writeFileSync(path.join(dir,'index.js'),dir===installed?'exports.v=1;':'exports.v=2;');
  }
  return {sourceRoot,installed,id};
}

async function renderer(t){
  const f=await host(t),{sourceRoot,installed,id}=rendererPackages(f.root),old={id,pluginPath:installed};
  const saved={mode:'normal',workbenches:['manual','normal','expedition','practice'].map((kind,i)=>({kind,
    values:i?{fleet:i,slots:[{id:i,slots:[-1,-1],ex:-1,keep:{0:true},pin:true},null,null,null,null,null]}:{sourceFleet:2}}))};
  const updater=require('../../tools/dev/reload-transaction'),original=f.running,log=[];
  let draft=structuredClone(saved),next=0;
  const ui={identity:()=>{},document:async doc=>assert.equal(doc,123),check:mod=>assert.equal(mod,f.running),
    capture:()=>structuredClone(draft),freeze:()=>log.push('freeze'),gameState:()=>f.store.info.ships[1].api_cond,
    disable:async mod=>{log.push('disable');f.disable(mod);},enable:async mod=>{log.push('enable');f.enable(mod);draft=null;},
    load:()=>{next++;return f.load();},mount:async()=>{assert(f.service.updateGate.isHeld);},
    preview:async()=>{log.push('preview');f.store.info.ships[1].api_cond--;},
    restore:async(value,check)=>{check();assert(f.service.updateGate.isHeld);draft=structuredClone(value);},
    restored:value=>JSON.stringify(value)===JSON.stringify(draft)};
  const api=original.getUpdateGate();
  assert.equal(api.updateGateCoverage,'complete-v1');assert(Object.isFrozen(api));
  const run=async options=>updater.run({original,old,ui,sourceRoot,report:{},...options});
  const dry=await run({dryRun:true});assert.equal(dry.workbenchDrafts,4);assert.deepEqual(dry.changedFiles,['index.js']);
  const args={expectedDigest:dry.snapshotDigest,expectedInstanceId:api.instanceId,expectedDocumentId:123,report:{}};
  t.after(()=>{if(args.report.backup){assert.equal(path.dirname(args.report.backup),os.tmpdir());
    assert(path.basename(args.report.backup).startsWith('poi-fleet-advisor-update-'));fs.rmSync(args.report.backup,{recursive:true,force:true});}});
  return {f,args,log,ui,api,run,saved,sourceRoot,dir:installed,get draft(){return draft;},get loads(){return next;}};
}

test('the actual renderer script switches four React drafts, releases the panel and never sends game input',async t=>{
  const f=await host(t),{window,root,store}=f;
  const {sourceRoot,installed,id}=rendererPackages(root),runtime=path.resolve(__dirname,'../..');
  const wc={id:1,getOSProcessId:()=>1234,getURL:()=> 'https://play.games.dmm.com/game/kancolle/',debugger:{isAttached:()=>false},
    mainFrame:{framesInSubtree:[{url:'https://test.kancolle-server.com/kcs2/index.php',executeJavaScript:async script=>{
      assert.equal(script,'performance.timeOrigin');return 123;
    }}]}};
  const plugin={id,enabled:true,isRead:true,isBroken:false,pluginPath:installed,reactClass:f.running.reactClass};
  window.getStore=key=>key?{getWebContentsId:()=>1}:{...store,plugins:[plugin]};
  let panel,next,mode='常规海域';const changed=[],cards={};
  function CurrentFleet(){const [sourceFleet,setSourceFleet]=React.useState(1);}
  function Workbench(){const [slots,setSlots]=React.useState([]),[fleet,setFleet]=React.useState(1),[mapRoute,setMapRoute]=React.useState(''),[expeditionCompleted,setCompleted]=React.useState(false);}
  function PracticePage(){const [slots,setSlots]=React.useState([]),[fleet,setFleet]=React.useState(1);}
  function mount(mod,initial){
    const rootFiber={type:mod.reactClass};let previous;
    for(const [i,kind] of ['manual','normal','expedition','practice'].entries()){
      const slots=[null,null,{id:i,slots:[-1,-1],keep:{0:true},pin:true},null,null,null];
      const values=kind==='manual'?[1]:[initial?slots:Array(6).fill(null),initial?i:1];
      if(kind==='normal'||kind==='expedition')values.push(initial?'guide:6-5-01':'',initial);
      cards[kind]=values;
      const hooks=values.map((value,index)=>({memoizedState:value,queue:{dispatch(next){values[index]=next;hooks[index].memoizedState=next;}}}));
      hooks.forEach((hook,index)=>{hook.next=hooks[index+1];});
      const fiber={type:kind==='manual'?CurrentFleet:kind==='practice'?PracticePage:Workbench,memoizedProps:{kind},memoizedState:hooks[0]};
      if(previous)previous.sibling=fiber;else rootFiber.child=fiber;previous=fiber;
    }
    const tab=label=>({getAttribute:()=>label,click:()=>{mode=label;}});
    panel={__reactFiber$test:rootFiber,inert:false,
      querySelector:selector=>selector==='.paa-current-status'?{}:selector.includes('aria-pressed')?tab(mode):null,
      querySelectorAll:selector=>selector==='.paa-tabs button'?[tab('当前舰队'),tab('常规海域')]:[{}]};
  }
  mount(f.running,true);const original=structuredClone(cards);
  const manager={async disablePlugin(){changed.push('disable');plugin.enabled=false;f.disable(f.running);panel=null;},
    async enablePlugin(){changed.push('enable');f.enable(next);
      plugin.enabled=true;plugin.reactClass=next.reactClass;mode='当前舰队';mount(next,false);}};
  const local=name=>{
    if(name.endsWith(path.join('views','services','plugin-manager','index.js')))return {default:manager};
    if(name==='@electron/remote')return {webContents:{fromId:()=>wc}};
    if(name===installed)return f.running||(next=f.load());
    if(name.startsWith(installed+path.sep))return require(path.join(runtime,path.relative(installed,name)));
    return require(name);
  };
  local.resolve=name=>require.resolve(path.join(runtime,path.relative(sourceRoot,name)));local.cache={};
  await vm.runInNewContext(fs.readFileSync(path.join(runtime,'tools/dev/hot-reload.js'),'utf8'),{
    window,document:{querySelector:selector=>selector==='.paa'?panel:null},require:local,URL,
    location:{href:require('node:url').pathToFileURL(path.join(root,'index.html')).href},setTimeout,clearTimeout});
  assert.equal(f.running.getUpdateGate().updateGateCoverage,'complete-v1');
  const dry=await window.__hotReload({sourceRoot,dryRun:true});assert.equal(dry.ok,true,dry.error);assert.equal(dry.workbenchDrafts,4);
  const result=await window.__hotReload({sourceRoot,expectedDigest:dry.snapshotDigest,expectedInstanceId:dry.gate.instanceId,expectedDocumentId:123});
  t.after(()=>{if(result.backup&&path.dirname(result.backup)===os.tmpdir()&&path.basename(result.backup).startsWith('poi-fleet-advisor-update-'))
    fs.rmSync(result.backup,{recursive:true,force:true});});
  assert.equal(result.ok,true,result.error);assert(result.preview&&result.draftPreserved&&result.maintenanceProtected);
  assert.deepEqual(JSON.parse(JSON.stringify(cards)),original);assert.equal(mode,'常规海域');
  assert.equal(panel.inert,false);assert.equal(window.__fleetAdvisorUpdateBusy,false);assert.deepEqual(changed,['disable','enable']);
  await f.ready();assert(f.running.getUpdateGate().inspect().idle);
});

test('renderer binds files, document and instance; activity between inspection and admission never disables the plugin',async t=>{
  const h=await renderer(t),{args,ui,f}=h;
  await assert.rejects(h.run({...args,expectedDigest:'0'.repeat(64)}),/digest/);
  await assert.rejects(h.run({...args,expectedInstanceId:'different'}),/busy, unprotected, or changed/);
  ui.document=async()=>{};
  await assert.rejects(h.run({...args,expectedDocumentId:456}),/document not confirmed/);
  let done;ui.document=async()=>{done=f.service.updateGate.enter();};
  await assert.rejects(h.run(args),{code:'BUSY'});done();assert.equal(h.api.inspect().idle,true);
  assert.equal(f.window[TRANSFER],undefined);assert.deepEqual(h.log,[]);assert.equal(args.report.backup,undefined);
});

for(const [reason,patch,toSchema] of [
  ['missing_declaration',null,null],
  ['unsupported_protocol',{version:2},4],
  ['invalid_schema',{schema:undefined},null],
  ['invalid_migration_declaration',{migrateFrom:[1,2]},4],
  ['downgrade',{schema:3},3],
  ['unsupported_schema',{schema:5},5]
])test(`renderer reports ${reason} in dry-run and rejects the reviewed snapshot without writes`,async t=>{
  const h=await renderer(t),entry=path.join(h.sourceRoot,patch?protocolFile:'package.json');
  const declaration=JSON.parse(fs.readFileSync(entry,'utf8'));
  // Leave a valid file on disk when the manifest does not include it in the snapshot.
  if(patch)Object.assign(declaration,patch);else declaration.files=['index.js'];
  fs.writeFileSync(entry,JSON.stringify(declaration));
  const apply=t.mock.method(require('../../tools/dev/live-update-files'),'apply');
  const dry=await h.run({dryRun:true});
    assert.equal(dry.ok,true);assert.notEqual(dry.snapshotDigest,h.args.expectedDigest);
    assert.deepEqual(dry.compatibility,{compatible:false,fromSchema:4,toSchema,mode:'reject',reason});
  await assert.rejects(h.run({...h.args,expectedDigest:dry.snapshotDigest}),/incompatible/);
  assert.equal(apply.mock.callCount(),0);assert.equal(h.args.report.backup,undefined);
  assert.deepEqual(h.log,[]);assert.equal(h.loads,0);assert(h.api.inspect().idle);
  assert.equal(h.f.window[TRANSFER],undefined);assert.equal(fs.readFileSync(path.join(h.dir,'index.js'),'utf8'),'exports.v=1;');
});

test('the live session must match the inspected schema before freezing the UI or touching files',async t=>{
  const h=await renderer(t),session=h.f.service.observations;
  session.schema=2;
  try{await assert.rejects(h.run(h.args),/incompatible with preflight/);}finally{session.schema=4;}
  assert.deepEqual(h.log,[]);assert.equal(h.args.report.backup,undefined);assert(h.api.inspect().idle);
});

test('runtime migration support must match the approved declaration before enabling the replacement',async t=>{
  const h=await renderer(t),load=h.ui.load;
  h.ui.load=()=>{const mod=load();if(h.loads===1)mod.updateProtocol.migrateFrom=[];return mod;};
  await assert.rejects(h.run(h.args),/migration declaration differs/);await h.f.ready();
  assert.equal(h.args.report.rollback,true);assert.equal(h.loads,2);
  assert.equal(h.f.generations.length,2);assert.equal(h.f.running.getUpdateGate().inspect().idle,true);
});

test('matching files never acquire a maintenance lease, make a backup or disable the panel',async t=>{
  const h=await renderer(t);
  fs.copyFileSync(path.join(h.f.root,'src','index.js'),path.join(h.dir,'index.js'));
  const dry=await h.run({dryRun:true});assert.deepEqual(dry.changedFiles,[]);
  const result=await h.run({...h.args,expectedDigest:dry.snapshotDigest});
  assert(result.skipped);assert.equal(result.reason,'no_changes');assert.deepEqual(h.log,[]);
  assert.equal(h.f.window[TRANSFER],undefined);assert.equal(result.backup,undefined);
});

test('renderer verifies four drafts and a real file swap even when the game progresses naturally',async t=>{
  const h=await renderer(t),result=await h.run(h.args);await h.f.ready();
  assert(result.ok&&result.maintenanceProtected&&result.gameIdentityUnchanged&&result.draftPreserved);
  assert.equal(result.gameUnchanged,false);assert.deepEqual(h.draft,h.saved);
  assert.equal(fs.readFileSync(path.join(h.dir,'index.js'),'utf8'),'exports.v=2;');
  assert.deepEqual(h.log,['freeze','disable','enable','freeze','preview']);assert.equal(h.loads,1);
  assert.equal(h.f.running.getUpdateGate().inspect().idle,true);assert.equal(h.f.window[TRANSFER],undefined);
});

test('draft mismatch restores the exact previous files and re-verifies the rollback instance before reopening',async t=>{
  const h=await renderer(t),restored=h.ui.restored;
  h.ui.restored=value=>h.loads>1&&restored(value);
  await assert.rejects(h.run(h.args),/draft mismatch/);await h.f.ready();
  assert.equal(h.args.report.rollback,true);assert.equal(h.loads,2);assert.deepEqual(h.draft,h.saved);
  assert.equal(fs.readFileSync(path.join(h.dir,'index.js'),'utf8'),'exports.v=1;');
  assert(h.f.running.getUpdateGate().inspect().idle);assert.equal(h.f.window[TRANSFER],undefined);
});

test('a second validation failure leaves the rollback instance in maintenance with a recoverable backup',async t=>{
  const h=await renderer(t);h.ui.restored=()=>false;
  await assert.rejects(h.run(h.args),/draft mismatch/);
  assert.equal(h.args.report.rollback,false);assert.equal(h.loads,2);assert(h.f.service.updateGate.isHeld);
  assert(!h.f.service.activated);assert.equal(h.f.timers.size,0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h.args.report.backup,'draft.json'))),h.saved);
});

test('the active service, reader, observer writes and a retained lease exclude competing reloads',async t=>{
  const f=await host(t),gate=f.running.getUpdateGate();
  const finish=f.service.updateGate.enter('cache');assert.equal(gate.inspect().idle,false);assert.throws(()=>gate.acquireUpdateGate(),{code:'BUSY'});
  assert.equal(gate.inspect().reason,'cache');f.service.activeJobId='private-job';
  assert.deepEqual({...gate.inspect()},{idle:false,reason:'execution'});f.service.activeJobId=null;finish();
  const hold=f.begin();assert.throws(()=>gate.acquireUpdateGate(),{code:'BUSY'});
  assert.throws(()=>f.service.setLanguage('ja-JP'),{code:'BUSY'});
  await assert.rejects(f.service.getComputationStatus(),{code:'BUSY'});
  const reads=f.reads;for(const tick of f.timers)await tick();assert.equal(f.reads,reads);
  const write=hold.ticket.session.writes.enter();hold.release();hold.release();assert(!gate.inspect().idle);write();
  assert(gate.inspect().idle);assert.equal(f.window[TRANSFER],undefined);
});

test('history opt-in stops passive recording, not MCP, and does not change on a failed save',async t=>{
  const f=await host(t),s=f.service,session=s.observations,history=session.battleHistory;
  const requests=t.mock.method(history,'observeRequest'),responses=t.mock.method(history,'observe');
  const post={api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1};
  const start=()=>{f.emit('game.request','api_req_map/start',post);f.response('api_req_map/start',{api_no:1},post);};
  s.setMcpEnabled(true);await f.ready();start();assert.equal(requests.mock.callCount(),0);assert.equal(responses.mock.callCount(),0);
  assert.equal(session.battleEvents.seq,2);assert.equal(history.key,null);
  s.setExperimentalSettings({battleHistory:true});start();assert(history.recorder.run);
  const persist=t.mock.method(s,'persist',()=>{throw Error('read-only');});
  assert.throws(()=>s.setExperimentalSettings({battleHistory:false}),{code:'PERSISTENCE_UNAVAILABLE'});
  persist.mock.restore();f.response('api_req_sortie/battle',{api_deck_id:1});assert.equal(responses.mock.callCount(),2);
  s.setExperimentalSettings({battleHistory:false});assert.equal(history.recorder.run,null);assert.equal(history.key,null);
  f.response('api_req_sortie/battleresult',{api_win_rank:'S'});f.response('api_port/port',{api_basic:{api_member_id:1}});
  assert.equal(responses.mock.callCount(),2);assert.equal((await history.archive.inspect()).files,0);
  assert.equal(session.battleMonitoring,true);assert(session.battleEvents.seq>2);
});

test('an existing schema-4 observer becomes opt-in only after successful handoff',async t=>{
  const f=await host(t),session=f.service.observations,history=session.battleHistory;
  session.setHistoryRecording(true); // Model the unconditional recorder before this update.
  f.response('api_req_map/start',{api_no:1},{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1});
  const run=history.recorder.run;assert(run);await f.ready();
  const tx=f.begin();tx.options.validate=async()=>{assert.equal(history.recorder.run,run);};
  await tx.run();tx.release();await f.ready();assert.equal(history.recorder.run,null);
  f.response('api_req_sortie/battle',{api_deck_id:1});assert.equal(history.recorder.run,null);
  assert.equal(f.service.getExperimentalSettings().battleHistory,false);
});

test('a failed opt-in handoff keeps the old recording policy and the same unfinished sortie',async t=>{
  const f=await host(t),session=f.service.observations,history=session.battleHistory;
  f.service.setExperimentalSettings({battleHistory:true});
  f.response('api_req_map/start',{api_no:1},{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1});
  const run=history.recorder.run;assert(run);await f.ready();
  const tx=f.begin();tx.options.validate=async(mod,restoring)=>{
    if(restoring)return;
    f.service.experimentalSettings.battleHistory=false;
    f.service.activate=()=>{throw Error('activation failed');};
  };
  await assert.rejects(tx.run(),/activation failed/);assert(tx.report.rollback);tx.release();await f.ready();
  assert.equal(f.service.getExperimentalSettings().battleHistory,true);assert.equal(history.recorder.run,run);
  f.response('api_req_sortie/battle',{api_deck_id:1});assert.deepEqual(run.nodes[0].phases,['day']);
});

test('local history observes verified events once with MCP off and drops pending state across proof gaps',async t=>{
  const f=await host(t),session=f.service.observations,history=session.battleHistory;
  f.service.setExperimentalSettings({battleHistory:true});
  const requests=t.mock.method(history,'observeRequest'),responses=t.mock.method(history,'observe'),reset=t.mock.method(history,'resetSession');
  const start=()=>f.emit('game.request','api_req_map/start',{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1});
  assert.equal(session.battleMonitoring,false);
  const notices=[];f.service.subscribe(e=>{if(e.type==='battleHistory')notices.push(session.historyVerified);});
  session.basic.observe({path:'/kcsapi/api_get_member/mapinfo',body:{api_map_info:[{api_id:11}],api_air_base:[]}},f.store);
  start();f.response('api_req_map/start',{api_no:1});
  assert.equal(requests.mock.callCount(),1);assert.equal(responses.mock.callCount(),1);
  for(const spy of [requests,responses])assert.equal(spy.mock.calls[0].arguments[1].airbaseSync.complete,true);
  assert.equal(session.hub.sequence,2);
  assert.equal(session.battleEvents.seq,0);
  session.raw.verifiedSessionKey=null;start();f.response('api_req_sortie/battle');
  assert(reset.mock.callCount()>0);assert.equal(session.failure,null);assert.deepEqual(notices,[true,false]);
  session.raw.verifiedSessionKey='verified';f.response('api_port/port',{api_basic:{api_member_id:2}});
  assert.equal(session.failure,'foreign_port');assert.equal(session.raw.verifiedSessionKey,null);
  session.raw.verifiedSessionKey='verified';f.store.info.basic.api_member_id=2;start();
  assert.equal(session.failure,'session_changed');assert.equal(session.raw.verifiedSessionKey,null);
  assert.equal(requests.mock.callCount(),1);assert.equal(responses.mock.callCount(),1);
});

test('a verified sortie drains to its own archive on unload without MCP or a second listener',async t=>{
  const f=await host(t),session=f.service.observations,history=session.battleHistory;
  f.service.setExperimentalSettings({battleHistory:true});
  const {BattleArchive}=require('../../src/infrastructure/persistence/battle_archive');
  const post={api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1};
  f.emit('game.request','api_req_map/start',post);f.response('api_req_map/start',{api_no:1},post);
  const phase=t.mock.method(history,'observe');
  f.response('api_req_sortie/battle',{api_deck_id:1});
  assert.equal(phase.mock.calls[0].arguments[1].airbaseSync,undefined);
  f.response('api_req_sortie/battleresult',{api_win_rank:'S'});
  f.response('api_port/port',{api_basic:{api_member_id:1}});
  const key=history.key;assert(key);assert(session.writes.active);assert.equal(session.hub.sequence,5);
  await f.running.pluginWillUnload();assert.equal(session.writes.active,0);assert(history.archive.closed);
  const archive=new BattleArchive(session.storageDir);
  try{
    const rows=await archive.list(key);assert.equal(rows.length,1);assert.equal(rows[0].area,'1-1');
    assert.equal(rows[0].nodes[0].rank,'S');
  }finally{await archive.dispose();}
});

test('history faults do not interrupt later observers, leak response data or invalidate the shared session',async t=>{
  const f=await host(t),session=f.service.observations,logs=[];
  f.service.setExperimentalSettings({battleHistory:true});
  session.diagnostics.write=message=>logs.push(message);
  const fail=()=>{throw Error('private payload');};
  for(const method of ['observeRequest','observe','resetSession'])t.mock.method(session.battleHistory,method,fail);
  const requests=t.mock.method(session.questProgressObserver,'observeRequest');
  f.emit('game.request','api_req_map/start');f.response('api_req_map/start',{api_no:1});
  f.response('api_port/port',{api_basic:{api_member_id:1}});
  assert.equal(requests.mock.callCount(),1);assert.equal(f.service.getSortieReturn().revision,1);
  assert.equal(session.identity(),'verified');assert.equal(session.failure,null);
  assert.equal(logs.filter(message=>message.includes('battle_event_failed')).length,1);assert.doesNotMatch(logs.join(' '),/private payload/);
});

test('history writes use the passive gate, suppress paused notifications and drain before plugin shutdown',async t=>{
  const pending=hold(),notifications=[];
  class History{
    constructor(dir,options){Object.assign(this,options);}
    observe(){this.updateGate.track(()=>pending.promise);this.onChange();}
    dispose(){this.disposed=true;}
  }
  const f=await host(t,{historyType:History}),session=f.service.observations,history=session.battleHistory,gate=f.running.getUpdateGate();
  f.service.setExperimentalSettings({battleHistory:true});
  f.service.subscribe(event=>{if(event.type==='battleHistory')notifications.push(event.type);});
  assert.equal(history.getCacheLimit(),f.service.computationSettings.cacheLimitMiB*1024**2);
  const tx=f.begin();f.response('api_req_sortie/battle');tx.release();assert.deepEqual(notifications,[]);
  assert.equal(gate.inspect().reason,'observation_write');assert.throws(()=>gate.acquireUpdateGate(),{code:'BUSY'});
  history.onChange();assert.deepEqual(notifications,['battleHistory']);
  let done=false;const shutdown=f.running.pluginWillUnload().then(()=>{done=true;});
  await turn();assert(history.disposed);assert(!done);assert(!session.hub.active);
  pending.finish();await shutdown;assert.equal(session.writes.active,0);assert(session.writes.closed);
});

test('a local quest edit is bound to the active session, task and cycle and drains before maintenance',async t=>{
  const f=await host(t),service=f.service,session=service.observations,gate=f.running.getUpdateGate();
  const q=require('../../data/quests/requirements.json').quests.find(row=>row.code==='Bd7');
  const live={api_no:q.ids[0],api_title:q.title,api_category:2,api_state:2,api_progress_flag:1};
  session.quest.acceptComplete([live],f.store);await session.writes.onIdle();
  const view=session.view(),task=listOverviewQuests({state:view}).tasks[0],goal=task.goals[0];
  const edit=(owner=service)=>{
    const editor=owner.beginQuestProgressEdit(task,view);
    return editor?value=>editor.save(new Map([[goal.key,value]])):null;
  };
  const save=edit();assert.equal(typeof save,'function');
  assert.equal(service.beginQuestProgressEdit({...task,goals:[{...goal,count:99}]},view),null);
  for(const value of [-1,1.5,'2',NaN,goal.count+1])assert.equal(await save(value),false);
  const reserved=f.begin();assert.equal(edit(),null);await assert.rejects(save(1),{code:'BUSY'});reserved.release();
  const notices=[];service.subscribe(e=>{if(e.type==='questProgress')notices.push(gate.inspect().reason);});
  const writing=save(2);assert.throws(()=>gate.acquireUpdateGate(),{code:'BUSY'});assert(await writing);
  assert.deepEqual(notices,['ui']);assert.equal(service.getQuestGoalProgress(task,goal),2);
  assert.equal(await save(4),false);assert.equal(service.getQuestProgressError(),null);
  const stale=edit(),clock=service.now;service.now=()=>clock()+86400000;
  assert.equal(await stale(0),false);service.now=clock;
  session.quest.acceptComplete([{...live,api_state:3}],f.store);assert.equal(await stale(0),false);
  session.quest.acceptComplete([live],f.store);await session.writes.onIdle();
  const tx=f.begin();await tx.run();tx.release();await f.ready();
  assert.equal(f.service.getQuestGoalProgress(task,goal),2);await assert.rejects(stale(0),{code:'PLUGIN_OFFLINE'});
  const beforeSwitch=edit(f.service);
  f.store.info.basic.api_member_id=2;assert.equal(await beforeSwitch(1),false);
  assert.equal(session.failure,null);assert.equal(live.api_progress_flag,1);
});

test('Bq8 saves changed objectives together without overwriting a concurrent observation on another row',async t=>{
  const f=await host(t),{service}=f,session=service.observations,progress=service.questProgress;
  const q=require('../../data/quests/requirements.json').quests.find(row=>row.code==='Bq8');
  session.quest.acceptComplete([{api_no:q.ids[0],api_title:q.title,api_category:2,api_state:2}],f.store);await session.writes.onIdle();
  const view=session.view(),task=listOverviewQuests({state:view}).tasks[0],[first,second,g,m]=task.goals;
  const read=()=>task.goals.map(goal=>service.getQuestGoalProgress(task,goal));
  const edit=()=>service.beginQuestProgressEdit(task,view),notices=[];
  service.subscribe(e=>{if(e.type==='questProgress')notices.push(e.type);});
  const dialog=edit();await progress.increment(view,task,second);
  const writes=t.mock.method(progress,'persist');
  assert.equal(await dialog.save(new Map([[first.key,3],['unknown',1]])),false);
  assert.equal(await dialog.save(new Map([[first.key,3],[m.key,4]])),false);
  assert.equal(await dialog.save(new Map([[first.key,3],[second.key,2]])),false);
  assert.equal(writes.mock.callCount(),0);assert.deepEqual(read(),[0,1,0,0]);
  assert(await dialog.save(new Map([[first.key,3],[m.key,2],[g.key,1]])));
  assert.equal(writes.mock.callCount(),1);assert.deepEqual(notices,['questProgress']);assert.deepEqual(read(),[3,1,1,2]);
  const {QuestProgress}=require('../../src/infrastructure/persistence/quest_progress');
  const reopened=new QuestProgress(path.dirname(progress.file));
  assert.deepEqual(task.goals.map(goal=>reopened.get(view,task,goal)),[3,1,1,2]);
  const corrected=new Set();service.getQuestGoalProgressForTasks([task],corrected);
  assert.equal(corrected.size,3);assert(!corrected.has(`${task.id}:${second.key}`));
  await progress.increment(view,task,g);assert.deepEqual(read(),[3,1,2,2]);
});

for(const [outcome,failure] of [['commits on activation',null],['rolls back a failed preview','preview'],
  ['reverts the committed layout after startup fails','startup']])test(`schema 1 to 4 ${outcome} without losing passive observations`,async t=>{
  const f=await host(t,{legacy:true}),{options,ticket,run,release,report,log}=f.begin(),{session}=ticket;
  const {raw,questProgressObserver,sortieReturnObserver,readStore}=session;
  const readerPrototype=Object.getPrototypeOf(raw),observerPrototype=Object.getPrototypeOf(questProgressObserver);
  function legacyLayout(){
    assert.equal(session.schema,1);assert.equal(Object.getPrototypeOf(session),LegacySession.prototype);
    assert.equal('battleEvents' in session,false);assert.equal('battleMonitoring' in session,false);assert(!('battleHistory' in session));
    assert.equal(Object.getPrototypeOf(raw),readerPrototype);assert.equal(Object.getPrototypeOf(questProgressObserver),observerPrototype);
    assert.equal(session.readStore,readStore);
  }
  function migratedLayout(){
    assert.equal(session.schema,4);assert(session.battleHistory);assert.equal(Object.getPrototypeOf(session),ObservationSession.prototype);
    assert.notEqual(Object.getPrototypeOf(raw),readerPrototype);assert.notEqual(Object.getPrototypeOf(questProgressObserver),observerPrototype);
    assert.equal(session.battleMonitoring,false);assert.deepEqual(session.battleEvents.query().items,[]);
  }
  options.compatibility={compatible:true,fromSchema:1,toSchema:4,mode:'migrate',reason:null};
  options.load=()=>f.load(log.includes('restore'));
  options.validate=async(mod,rollback)=>{
    legacyLayout();assert(mod.getUpdateGate().isStaged(ticket));
    if(rollback){assert.equal(f.service.getSortieReturn().revision,1);return;}
    assert.deepEqual(JSON.parse(JSON.stringify(mod.updateProtocol)),{schema:4,version:1,migrateFrom:[1,2,3]});
    f.response('api_req_map/start',{api_no:1},{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1});
    const port=()=>f.response('api_port/port',{api_basic:{api_member_id:1}});
    if(failure==='startup'){
      // Deliver the return *after* commit: even reverting to the preview state would lose it.
      f.service.activate=()=>{migratedLayout();port();throw Error('startup failure');};
    }else{
      port();if(failure==='preview')throw Error('preview failure');
    }
  };
  if(failure){
    const restore=options.restore;
    options.restore=()=>{legacyLayout();assert.equal(sortieReturnObserver.revision,1);restore();};
    await assert.rejects(run(),new RegExp(failure+' failure'));
    assert.equal(report.rollback,true,report.rollbackError);assert.equal(report.filesRestored,true);
    assert.equal(f.running.updateProtocol.schema,1);assert.equal(session.schema,1);
    assert.equal(Object.getPrototypeOf(session),LegacySession.prototype);assert(!('battleEvents' in session));
    assert.notEqual(Object.getPrototypeOf(raw),readerPrototype);assert.notEqual(Object.getPrototypeOf(questProgressObserver),observerPrototype);
    assert.notEqual(session.readStore,readStore);assert.equal(session.readStore().info,f.store.info);
  }else{
    await run();assert(report.maintenanceProtected);migratedLayout();
    assert.equal(f.running.updateProtocol.schema,4);
  }
  release();await f.ready();
  assert.equal(f.service.observations,session);assert.equal(session.raw,raw);assert.equal(session.questProgressObserver,questProgressObserver);
  assert.equal(session.sortieReturnObserver,sortieReturnObserver);assert.equal(f.service.getSortieReturn().revision,1);
  assert.equal(session.hub.sequence,2);assert.equal(ticket.phase,'finished');assert(f.running.getUpdateGate().inspect().idle);
});

test('schema 2 migration includes events observed during staging and continues the cursor',async t=>{
  const f=await host(t),session=f.service.observations,legacy=session.battleEvents;
  f.service.setMcpEnabled(true);await f.ready();
  session.schema=f.running.updateProtocol.schema=2;delete session.battleHistory;delete session.historyVerified;
  // Model a full schema 2 FIFO. The old generation is still the writer during preview.
  legacy.rows=Array.from({length:500},(_,i)=>({seq:501+i,type:'node'}));legacy.seq=1000;
  const cursor=`${legacy.stream}:1000`;
  const tx=f.begin();
  tx.options.compatibility={compatible:true,fromSchema:2,toSchema:4,mode:'migrate',reason:null};
  tx.options.validate=async()=>{
    assert.equal(session.battleEvents,legacy);assert.equal(session.schema,2);
    legacy.rows.shift();legacy.rows.push({seq:++legacy.seq,type:'day'});
    f.service.startMcpServer=async()=>{};
  };
  await tx.run();tx.release();await f.ready();
  assert.equal(session.schema,4);assert(session.battleHistory);assert.notEqual(session.battleEvents,legacy);
  const page=f.service.queryBattleEvents({cursor});assert.equal(page.gap,null);
  assert.deepEqual(page.items,[{seq:1001,type:'day'}]);
  assert.equal(session.battleEvents.rows.length,500);
});

for(const rollback of [false,true])test(`schema 3 to 4 ${rollback?'drains history before rollback':'adds history only on activation'} and retains the MCP cursor`,async t=>{
  const f=await host(t,{legacy:3}),session=f.service.observations,journal=session.battleEvents;
  f.service.setMcpEnabled(true);await f.ready();
  f.response('api_req_map/start',{api_no:1},{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1});
  const cursor=journal.query().nextCursor,tx=f.begin(),disposing=hold(),pending=hold();
  tx.options.compatibility={compatible:true,fromSchema:3,toSchema:4,mode:'migrate',reason:null};
  tx.options.load=()=>f.load(tx.log.includes('restore')?3:false);
  tx.options.validate=async(mod,restoring)=>{
    assert.equal(session.schema,3);assert(!('battleHistory' in session));assert.equal(session.battleEvents,journal);
    f.service.startMcpServer=async()=>{};
    if(restoring)return;
    f.response('api_req_sortie/battle',{api_deck_id:1});
    if(rollback)f.service.activate=()=>{
      assert.equal(session.schema,4);const history=session.battleHistory,dispose=history.dispose.bind(history);
      history.dispose=async()=>{disposing.finish();await pending.promise;await dispose();};
      throw Error('activation failed');
    };
  };
  if(rollback){
    const result=assert.rejects(tx.run(),/activation failed/);
    await disposing.promise;await turn();
    try{assert(session.writes.active);assert(!tx.log.includes('restore'));}finally{pending.finish();}
    await result;assert(tx.report.rollback,tx.report.rollbackError);assert.equal(session.schema,3);assert(!('battleHistory' in session));
  }else{
    await tx.run();assert.equal(session.schema,4);assert(session.battleHistory);
  }
  tx.release();await f.ready();assert.equal(session.battleEvents,journal);assert.equal(session.writes.active,0);
  assert.deepEqual(journal.query({cursor}).items.map(row=>row.type),['day']);assert(f.running.getUpdateGate().inspect().idle);
});

test('schema 4 to 4 keeps the same battle history, cursor and sortie across detach, preview and activation',async t=>{
  const f=await host(t),session=f.service.observations,journal=session.battleEvents,history=session.battleHistory;
  f.service.setExperimentalSettings({battleHistory:true});
  const observed=t.mock.method(history,'observe');
  assert(f.service.setMcpEnabled(true));
  f.response('api_req_map/start',{api_no:1},{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1});
  const before=f.service.queryBattleEvents({});assert.deepEqual(before.items.map(row=>row.type),['sortie_start','node']);
  await f.ready();
  const {options,run,release}=f.begin();
  options.copy=()=>{assert.equal(session.owner,null);f.response('api_req_sortie/battle',{api_deck_id:1});};
  options.validate=async()=>{
    f.service.startMcpServer=async()=>{}; // Exercise the persisted switch without opening a listener.
    f.response('api_req_sortie/battleresult',{api_win_rank:'S'});
  };
  await run();release();await f.ready();
  assert.equal(f.service.observations,session);assert.equal(session.schema,4);assert.equal(session.battleEvents,journal);
  assert.equal(session.battleHistory,history);
  f.response('api_port/port',{api_basic:{api_member_id:1}});
  assert.equal(observed.mock.callCount(),4);
  const after=f.service.queryBattleEvents({cursor:before.nextCursor});
  assert.equal(after.gap,null);assert.deepEqual(after.items.map(row=>row.type),['day','result','return']);
  assert(after.items.every((row,i)=>row.seq===i+3&&row.runId===before.items[0].runId&&!row.partial));
  assert.deepEqual(f.service.queryBattleEvents({cursor:after.nextCursor}).items,[]);
});

test('a v1 read gate inherited without categories follows the new generation and reports background reads',async t=>{
  const f=await host(t),old=f.service.updateGate,tx=f.begin(),{session}=tx.ticket;
  const readers=[session.raw,session.reader,session.auto,session.practiceSync,session.basic];
  // The original v1 proxy forwarded calls without a category, ignoring any arguments.
  const proxy=session.reader.updateGate;
  proxy.enter=()=>session.gate.enter();proxy.track=op=>session.gate.track(op);
  tx.options.validate=async()=>{
    for(const reader of readers)assert.throws(()=>reader.updateGate.enter(),{code:'BUSY'});
  };
  await tx.run();tx.release();await f.ready();
  assert(old.closed);assert.throws(()=>old.enter(),{code:'BUSY'});
  const api=f.running.getUpdateGate();
  for(const reader of readers){
    const release=reader.updateGate.enter();
    try{assert.equal(api.inspect().reason,'background_read');assert.throws(()=>api.acquireUpdateGate(),{code:'BUSY'});}
    finally{release();}
    assert(api.inspect().idle);
  }
  const wait=hold(),task=session.reader.updateGate.track(()=>wait.promise);
  try{assert.equal(api.inspect().reason,'background_read');}finally{wait.finish();await task;}
  assert(api.inspect().idle);
});

test('one live consumer keeps sortie evidence, request-time slots and exact return events through asynchronous unload and activation',async t=>{
  const f=await host(t),old=f.service,task=require('../../data/quests/requirements.json').quests.find(x=>x.code==='B106');
  const q={api_no:task.ids[0],api_title:task.title,api_state:2,api_category:2};
  const {ticket,release,options,log,run,report}=f.begin(),session=ticket.session,reader=session.raw,prior=Object.getPrototypeOf(session.questProgressObserver);
  const native=[];f.window.addEventListener('game.response',e=>native.push(e.detail.path));
  session.quest.acceptComplete([q],f.store);await ticket.drain();
  const definition=listOverviewQuests({state:session.view(),now:Date.now()}).tasks.find(row=>row.code==='B106');
  assert(definition);
  f.response('api_req_map/start',{api_no:3,api_bosscell_no:3},{api_deck_id:1,api_maparea_id:6,api_mapinfo_no:5});
  const wait=hold(),dispose=old.dispose.bind(old);old.dispose=async()=>{await wait.promise;await dispose();log.push('unloaded');};
  options.validate=async mod=>{
    assert(mod.getUpdateGate().isStaged(ticket));assert.equal(f.timers.size,0);
    assert.equal(f.service.activated,false);assert.equal(f.service.bridge,null);
    assert.equal(session.raw,reader);assert.equal(Object.getPrototypeOf(session.questProgressObserver),prior);
    assert.equal(f.service.questProgress,old.questProgress);
    await assert.rejects(f.service.run('fleet',{}),{code:'BUSY'});
    f.response('api_req_air_corps/set_plane',{api_plane_info:[{api_squadron_id:1,api_slotid:120,api_state:1}]});
    assert.equal(session.basic.relocations[0].itemId,110);
    f.response('api_port/port',{api_basic:{api_member_id:1}});
    assert.equal(f.service.getSortieReturn().revision,1);
  };
  const transition=run();await turn();assert.deepEqual(log,['disable']);assert(!f.running);assert.equal(f.timers.size,0);
  f.store.info.ships[1].api_ship_id=550;
  f.response('api_req_sortie/battleresult',{api_win_rank:'S'});
  f.response('api_req_sortie/battleresult',{api_win_rank:'S'});
  f.store.info.airbase=[{api_area_id:6,api_rid:1,api_plane_info:[{api_squadron_id:1,api_slotid:110,api_state:1}]}];
  f.emit('game.request','api_req_air_corps/set_plane',{api_area_id:6,api_base_id:1,api_squadron_id:1,api_item_id:120});
  f.store.info.airbase[0].api_plane_info[0].api_slotid=120;
  const writes=hold(),block=session.writes.track(()=>writes.promise);wait.finish();await turn();
  assert(!log.includes('copy'));assert.throws(()=>f.load().pluginDidLoad(),/still unloading/);
  writes.finish();await block;await transition;release();await f.ready();
  assert.deepEqual(log,['disable','unloaded','copy','enable','verify']);assert(report.maintenanceProtected);
  assert.notEqual(Object.getPrototypeOf(session.questProgressObserver),prior);
  assert.equal(native.length,5);assert.equal(session.hub.sequence,6);assert.equal(f.timers.size,1);
  assert.equal(session.questProgress.get(session.view(),definition,definition.goals[0]),1);
  assert(f.service.activated);assert(f.running.getUpdateGate().inspect().idle);
  assert.throws(()=>old.updateGate.enter(),{code:'BUSY'});
  const again=f.begin();await again.run();again.release();await f.ready();assert.equal(f.service.getSortieReturn().revision,1);
  assert.equal(f.generations.length,3);assert.equal(session.hub.sequence,6);
});

test('a failed preview unloads the replacement before rollback and does not rewind observed events',async t=>{
  const f=await host(t),{options,ticket,run,report,release,log}=f.begin(),wait=hold(),started=hold();
  options.validate=async(mod,rollback)=>{
    if(rollback){assert.equal(f.service.getSortieReturn().revision,1);return;}
    f.response('api_req_map/start',{api_no:1},{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1});
    const dispose=f.service.dispose.bind(f.service);f.service.dispose=async()=>{started.finish();await wait.promise;await dispose();};
    throw Error('preview failure');
  };
  const result=assert.rejects(run(),/preview failure/);await started.promise;
  assert(!log.includes('restore'));f.response('api_port/port',{api_basic:{api_member_id:1}});
  wait.finish();await result;release();await f.ready();
  assert.equal(report.rollback,true);assert.equal(report.filesRestored,true);assert.equal(ticket.phase,'finished');
  assert.deepEqual(log,['disable','copy','enable','disable','restore','enable','verify']);
  assert(f.running.getUpdateGate().inspect().idle);assert.equal(f.timers.size,1);
});

for(const event of ['login','account','document','network'])test(`a changed ${event} never imports the previous draft`,async t=>{
  const f=await host(t),{options,ticket,run,report,log}=f.begin(),disable=options.disable;
  options.disable=async mod=>{
    await disable(mod);
    if(event==='login')f.emit('game.start','login');
    if(event==='account')f.store.info.basic.api_member_id=2;
    if(event==='document')f.navigate();
    if(event==='network')f.emit('network.error','failed');
  };
  await assert.rejects(run(),/session changed/);
  assert.equal(report.rollback,false);assert(!log.includes('copy'));assert(!log.includes('enable'));
  assert.equal(ticket.session.owner,null);assert.equal(ticket.session.hub.active,true);
});

test('events during host enable drain before swapping observers; stale callbacks cannot resume the retired service',async t=>{
  const f=await host(t),{options,ticket,run,release}=f.begin(),old=f.service,wait=hold(),validation=hold();
  const {session}=ticket,prior=Object.getPrototypeOf(session.raw),enable=options.enable;
  options.enable=async mod=>{
    session.writes.track(()=>wait.promise);
    await enable(mod);
    assert.equal(Object.getPrototypeOf(session.raw),prior);
  };
  options.validate=async()=>validation.finish();
  const task=run();await validation.promise;await turn();
  assert(f.service.updateGate.isHeld);assert(!f.service.activated);assert.equal(f.timers.size,0);
  assert.throws(()=>old.setLanguage('ja-JP'),{code:'PLUGIN_OFFLINE'});
  wait.finish();await task;release();await f.ready();
  assert.notEqual(Object.getPrototypeOf(session.raw),prior);assert.equal(f.timers.size,1);
});

test('an incompatible version is rejected before its host lifecycle starts and restores the old code',async t=>{
  const f=await host(t),{options,run,report,log,release}=f.begin(),load=options.load;
  let tries=0;options.load=()=>{const mod=load();if(!tries++)mod.updateProtocol.schema++;return mod;};
  await assert.rejects(run(),/startup maintenance handshake/);release();await f.ready();
  assert.deepEqual(log,['disable','copy','restore','enable','validate','verify']);
  assert(report.rollback);assert.equal(f.generations.length,2);assert.equal(f.timers.size,1);
});

test('late cleanup timeout never becomes permission to start a rollback instance',async t=>{
  const f=await host(t),{options,run,report,log}=f.begin(),wait=hold(),dispose=f.service.dispose.bind(f.service);
  options.timeout=10;f.service.dispose=async()=>{await wait.promise;return dispose();};
  await assert.rejects(run(),/unload timed out/);assert.equal(report.rollback,false);
  wait.finish();await options.original.getUnloadCompletion();assert.deepEqual(log,['disable']);assert.equal(f.timers.size,0);
});

test('failed passive persistence during replacement invalidates its proof without redirecting a later event',async t=>{
  const f=await host(t),{options,ticket,run,report}=f.begin(),{session}=ticket;
  options.validate=async()=>{
    const attempted=session.questProgress.enqueue(async()=>{throw Error('disk unavailable');});
    await assert.rejects(attempted,/disk unavailable/);
    assert.equal(session.failure,'quest_write');assert.equal(session.quest.fresh,false);
    assert.equal(session.identity(),null);assert(session.basic.pending.has('missions'));
    assert.equal(session.practiceSync.listDirty,true);
  };
  await assert.rejects(run(),/session changed/);
  assert.equal(report.rollback,false);assert(report.filesRestored);assert.equal(f.running,null);
  assert.equal(f.timers.size,0);assert.equal(session.writes.active,0);
});

test('a saturated live request ledger cannot lose an unexpired event silently',async t=>{
  const f=await host(t),{ticket,release}=f.begin(),{session}=ticket;
  const pending=session.questProgressObserver.pendingModernizations;
  for(let i=0;i<21;i++)pending.set(String(i),{at:Date.now()});
  session.questProgressObserver.trimRequests(pending);
  assert.equal(session.failure,'request_overflow');assert.throws(ticket.check,/session changed/);
  release();assert.equal(f.running.getUpdateGate().inspect().idle,false);
});

test('a missing unload receipt cannot start a second writer or copy files',async t=>{
  const f=await host(t),{options,run,report,log}=f.begin();const prior=options.original;
  prior.getUnloadCompletion=()=>null;
  await assert.rejects(run(),/completion signal/);assert.equal(report.rollback,false);
  assert.deepEqual(log,['disable']);assert.equal(f.generations.length,1);await turn();
});

test('menus leave shared work alone, departure cancels immediately and blocks further work until return',async t=>{
  const f=await host(t),service=f.service,worker=service.recommendations;
  const stop=t.mock.method(worker,'stopPrecompute'),start=t.mock.method(worker,'precomputeShared',async()=>true);
  service.recommendationPages.add('normal');
  for(const path of ['api_req_hensei/change','api_req_kaisou/slotset','api_req_hokyu/charge']){
    f.emit('game.request',path);
  }
  assert.equal(stop.mock.callCount(),0);
  f.emit('game.request','api_req_map/start',{api_deck_id:1});
  assert.equal(stop.mock.callCount(),1,'no timer tick or response required');
  f.response('api_req_map/start',{api_no:1},{api_deck_id:1});
  assert.equal(service.sortieReturnObserver.active,true);
  for(let i=0;i<10;i++){
    f.store.info.ships[1].api_cond--;
    assert.equal(await service.precomputeShared(()=>true),false);
  }
  f.response('api_port/port',{api_basic:{api_member_id:1}});
  assert.equal(await service.precomputeShared(()=>true),false);
  assert.equal(start.mock.callCount(),0);
});
