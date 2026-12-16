'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');

// Exercise the real entry point, observers, coordinators and read scheduler.
// Only the game-frame transport and unrelated host services are doubles.
function fixture(initialAccount=null){
  const entry=path.resolve(__dirname,'../../index.js'),out={},timers=new Set(),listeners=new Map(),calls=[],diagnostics=[],probes=[];
  const state={info:{basic:initialAccount?{api_member_id:initialAccount}:null,quests:{activeQuests:{}},fleets:[]}},snapshots=new Map();
  let doc=1,reader=null,service=null,api=null,holdQuest=null,holdIdentity=null,version=1;
  const window={document:{},getStore:()=>state,
    addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
  const key=()=>state.info.basic?`${state.info.basic.api_member_id}:${doc}`:null;
  const taskId=()=>Number(state.info.basic.api_member_id)*100+version;
  class FakeReader{
    constructor(){reader=this;this.sessionKey=null;this.verifiedSessionKey=null;this.closed=false;}
    async context({cached=false}={}){const sessionKey=key();this.sessionKey=sessionKey;probes.push(cached?'session':'live');
      return {ready:!!sessionKey,idle:!!sessionKey&&!cached&&!this.busy,compatible:!!sessionKey,sessionKey,
        identityVerified:!!sessionKey&&this.verifiedSessionKey===sessionKey,backoff:this.backoff,blocked:this.blocked};}
    async read({kind,sessionKey}){
      calls.push({kind,sessionKey});if(kind==='identity'&&holdIdentity)await holdIdentity.promise;
      this.verifiedSessionKey=sessionKey;
      if(kind==='identity')return {identityVerified:true};
      if(kind==='mapinfo')return {mapinfo:{maps:[{api_id:11,api_cleared:1}],airbase:[]}};
      if(kind==='presets')return {presets:{api_max_num:0,api_deck:{}}};
      if(kind==='missions')return {missions:{api_list_items:[{api_mission_id:1,api_state:2}]}};
      if(kind==='practice')return {list:{api_list:[{api_enemy_id:123}]}};
      if(kind==='practice-enemy')return {enemy:{api_member_id:123,api_deck:{api_ships:[]}}};
      throw Error('unexpected read '+kind);
    }
    async readAll({sessionKey}){
      calls.push({kind:'quest',sessionKey});this.verifiedSessionKey=sessionKey;
      const id=taskId();if(holdQuest)await holdQuest.promise;
      return {status:'ready',tasks:[{api_no:id,api_state:1,api_category:4,api_title:`quest ${id}`}],pages:1};
    }
    observeStart(){this.verifiedSessionKey=null;this.sessionKey=null;}
    observeRequest(){} observeResponse(){} observeFailure(){}
    async dispose(){this.closed=true;}
  }
  class PracticeObserver{
    constructor(){this.state={known:false,opponents:[],revision:0};}
    view(){return this.state;}
    acceptList(data){this.state={known:true,listUpdatedAt:Date.now(),opponents:data.api_list.map(x=>({id:x.api_enemy_id,ships:null})),revision:this.state.revision+1};return true;}
    acceptEnemy(data){const row=this.state.opponents.find(x=>x.id===data.api_member_id);row.ships=[];row.fleetUpdatedAt=Date.now();this.state.revision++;return true;}
    resetSession(){this.state={known:false,opponents:[],revision:this.state.revision+1};}
    observe(){} dispose(){}
  }
  class ExpeditionProgress{view(){return {}} observe(){} acceptMissions(){return true} dispose(){}}
  class Service{
    constructor(args){service=this;this.getStore=args.getStore;this.persistenceReady=false;this.activeJobId=null;
      this.diagnosticLogs={migrateRuns(){},sync:code=>diagnostics.push(code)};
      this.questProgress={getQuestSnapshot:key=>snapshots.get(key)||null,saveQuestSnapshot:async(key,value)=>{snapshots.set(key,JSON.parse(JSON.stringify(value)));}};
      this.questProgressObserver={snapshot(){return null},restore(){},remember(){calls.push({kind:'progress-remember',account:state.info.basic?.api_member_id})},resetSession(){calls.push({kind:'progress-reset'})}};}
    reconcileQuestProgress(){} observeQuestProgress(){calls.push({kind:'progress-observe',account:state.info.basic?.api_member_id})} dispose(){} subscribe(){return ()=>{}}
  }
  const originalAuto=require('../../src/infrastructure/quests/quest_auto_read').QuestAutoRead;
  const originalScheduler=require('../../src/infrastructure/sync/read_scheduler').ReadScheduler;
  const mockedRequire=name=>{
    if(name==='react')return {};
    if(name==='@fortawesome/fontawesome-svg-core')return {library:{add(){}}};
    if(name==='./src/ui/shell/plugin_brand')return {register(){},unregister(){}};
    if(name==='./src/ui/shell/panel')return (_react,options)=>{api=options;return ()=>null;};
    if(name==='./src/application/controller')return {Controller:class {constructor(){this.running=false} dispose(){}}};
    if(name==='./src/application/fleet_advisor_service')return {FleetAdvisorService:Service};
    if(name==='./src/infrastructure/persistence/quest_progress')return {QuestProgress:class {
      getQuestSnapshot(key){return snapshots.get(key)||null;}
      async saveQuestSnapshot(key,value){snapshots.set(key,JSON.parse(JSON.stringify(value)));}
    }};
    if(name==='./src/infrastructure/quests/quest_progress_observer')return {QuestProgressObserver:class {
      observe(){calls.push({kind:'progress-observe',account:state.info.basic?.api_member_id});}
      remember(){calls.push({kind:'progress-remember',account:state.info.basic?.api_member_id});}
      resetSession(){calls.push({kind:'progress-reset'});}
    }};
    if(name==='./src/infrastructure/persistence/expedition_progress')return {ExpeditionProgress};
    if(name==='./src/infrastructure/practice/practice_observer')return {PracticeObserver};
    if(name==='./src/host/quest_reader')return {QuestReader:FakeReader};
    if(name==='./src/infrastructure/quests/quest_auto_read')return {QuestAutoRead:class extends originalAuto{constructor(o){super({...o,stableMs:0});}}};
    if(name==='./src/infrastructure/sync/read_scheduler')return {ReadScheduler:class extends originalScheduler{constructor(o){super({...o,spacingMs:0});}}};
    if(name.startsWith('./'))return require(path.resolve(path.dirname(entry),name));
    return require(name);
  };
  const setInterval=fn=>{timers.add(fn);return fn},clearInterval=fn=>timers.delete(fn);
  vm.runInNewContext(fs.readFileSync(entry,'utf8'),{exports:out,require:mockedRequire,window,setInterval,clearInterval,__dirname:path.dirname(entry)});
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  return {out,state,calls,window,probes,diagnostics,get api(){return api},get reader(){return reader},get service(){return service},
    start(){out.pluginDidLoad()},stop(){return out.pluginWillUnload()},setVersion(v){version=v},
    login(account){doc++;state.info.basic={api_member_id:account};listeners.get('game.start')?.({});},
    switchWithoutEvent(account){doc++;state.info.basic={api_member_id:account};},
    response(detail){listeners.get('game.response')?.({detail});},
    async tick(n=1){for(let i=0;i<n;i++){await flush();for(const fn of [...timers])await fn();await flush();}},
    hold(){let resolve;const promise=new Promise(ok=>{resolve=ok});holdQuest={promise,resolve};return ()=>{holdQuest=null;resolve();}},
    holdIdentity(){let resolve;const promise=new Promise(ok=>{resolve=ok});holdIdentity={promise,resolve};return ()=>{holdIdentity=null;resolve();}},
    async until(predicate){for(let i=0;i<40;i++){await this.tick();if(predicate())return;}throw Error('lifecycle did not settle');}};
}

test('unload waits for in-flight tick and repeated unload shares its completion',async()=>{
  const f=fixture(1),release=f.hold();f.start();
  await f.until(()=>f.calls.some(x=>x.kind==='quest'));
  const first=f.stop(),second=f.stop();assert.equal(first,second);
  let finished=false;first.then(()=>{finished=true;});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(finished,false);assert.throws(()=>f.start(),/still unloading/);
  release();await first;assert.equal(finished,true);f.start();await f.stop();
});

test('practice reads start when its page becomes active after login',async t=>{
  const f=fixture(1);f.start();t.after(()=>f.stop());
  await f.until(()=>f.api.getStore().questState.complete&&f.calls.some(x=>x.kind==='missions'));
  assert(!f.calls.some(x=>x.kind==='practice'));
  f.api.setQuestPageActive('practice',true);
  await f.until(()=>f.api.getStore().practiceState.known&&f.calls.some(x=>x.kind==='practice-enemy'));
  assert.deepEqual(f.api.getStore().questState.tasks.map(x=>x.api_no),[101]);
  assert.deepEqual(new Set(f.calls.map(x=>x.kind).filter(kind=>!kind.startsWith('progress-'))),new Set(['identity','mapinfo','presets','missions','quest','practice','practice-enemy']));
});

test('idle rounds probe the session once, but dirty data still requires live preflight and post-read guards',async t=>{
  const f=fixture(1);f.start();t.after(()=>f.stop());f.api.setQuestPageActive('practice',true);
  await f.until(()=>f.diagnostics.includes('practice_cached')&&f.calls.some(x=>x.kind==='missions'));
  const cached=()=>f.diagnostics.filter(code=>code.endsWith('_cached'));
  f.probes.length=0;await f.tick(3);
  assert.deepEqual(f.probes,['session','session','session']);assert.deepEqual(cached(),['quest_cached','practice_cached']);
  f.response({path:'/kcsapi/api_req_practice/battle_result',body:{api_win_rank:'A'}});
  f.reader.busy=true;await f.tick();assert.equal(f.probes.at(-1),'live');
  assert.equal(f.calls.filter(x=>x.kind==='practice').length,1);
  f.reader.busy=false;await f.tick();assert.deepEqual(f.probes.slice(-2),['live','session']);
  assert.equal(f.calls.filter(x=>x.kind==='practice').length,2);
  await f.tick(2);assert.deepEqual(cached(),['quest_cached','practice_cached','practice_cached']);
  f.response({path:'/kcsapi/api_req_mission/result',body:{api_clear_result:1}});
  f.reader.backoff=true;f.probes.length=0;await f.tick();f.reader.backoff=false;f.reader.blocked=true;await f.tick();
  assert.deepEqual(f.probes,['session','session']);assert.equal(f.calls.filter(x=>x.kind==='missions').length,1);
  f.reader.blocked=false;await f.tick();assert.equal(f.calls.filter(x=>x.kind==='missions').length,2);
  assert.deepEqual(cached().slice(3),['quest_cached','practice_cached']);
});

test('losing verification mid-round stops later channels until the next identity check',async t=>{
  const f=fixture(1);f.start();t.after(()=>f.stop());await f.tick(5);
  const read=f.reader.read.bind(f.reader);
  f.reader.read=async args=>{
    if(args.kind!=='missions')return read(args);
    f.reader.verifiedSessionKey=null;return {deferred:true};
  };
  f.response({path:'/kcsapi/api_req_mission/result',body:{api_clear_result:1}});
  f.api.setQuestPageActive('practice',true);await f.tick();assert(!f.calls.some(x=>x.kind==='practice'));
  await f.tick();assert.equal(f.calls.filter(x=>x.kind==='identity').length,2);
  assert.equal(f.calls.filter(x=>x.kind==='practice').length,1);
});

test('cached diagnostics replay on game.start, silent session changes and plugin restart',async t=>{
  const f=fixture(1);f.start();t.after(()=>f.stop());
  for(const [i,change] of [()=>{},()=>f.login(1),()=>f.switchWithoutEvent(2),async()=>{await f.stop();f.start();}].entries()){
    await change();await f.tick(6);
    assert.equal(f.diagnostics.filter(code=>code==='quest_cached').length,i+1);
    assert.equal(f.calls.filter(x=>x.kind==='quest').length,i+1);
    assert.deepEqual(f.api.getStore().questState.tasks.map(x=>x.api_no),[i<2?101:201]);
  }
});

test('plugin starts before login and reacts to game.start without opening a task panel',async t=>{
  const f=fixture();f.start();t.after(()=>f.stop());await f.tick(4);assert.equal(f.calls.length,0);
  f.login(2);await f.until(()=>f.api.getStore().questState.complete);
  assert.deepEqual(f.api.getStore().questState.tasks.map(x=>x.api_no),[201]);
});

test('same-session plugin restart immediately restores tasks and then refreshes them',async t=>{
  const f=fixture(1);f.start();t.after(()=>f.stop());await f.until(()=>f.api.getStore().questState.complete);
  await f.stop();f.setVersion(2);f.start();
  assert.equal(f.api.getStore().questState.complete,true);
  assert.deepEqual(f.api.getStore().questState.tasks.map(x=>x.api_no),[101]);
  await f.until(()=>f.api.getStore().questState.complete&&f.api.getStore().questState.tasks.some(x=>x.api_no===102));
  assert.equal(f.calls.filter(x=>x.kind==='quest').length,2);
});

test('a late response from a previous account cannot overwrite the new account',async t=>{
  const f=fixture(1),release=f.hold();f.start();t.after(()=>f.stop());
  await f.until(()=>f.calls.some(x=>x.kind==='quest'));f.login(2);release();
  await f.until(()=>f.api.getStore().questState.complete);
  assert.deepEqual(f.api.getStore().questState.tasks.map(x=>x.api_no),[201]);
  assert(f.calls.some(x=>x.kind==='quest'&&x.sessionKey==='2:2'));
});

test('account and document change without game.start still discards an old response',async t=>{
  const f=fixture(1),release=f.hold();f.start();t.after(()=>f.stop());
  await f.until(()=>f.calls.some(x=>x.kind==='quest'));f.switchWithoutEvent(2);release();
  await f.until(()=>f.api.getStore().questState.complete);
  assert.deepEqual(f.api.getStore().questState.tasks.map(x=>x.api_no),[201]);
});

test('in-flight voyages and progress events are not recovered until the current account is verified',async t=>{
  const f=fixture(1),release=f.holdIdentity();f.start();t.after(()=>f.stop());
  await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));
  assert(f.calls.some(x=>x.kind==='identity'&&x.sessionKey==='1:1'));
  f.response({path:'/kcsapi/api_req_mission/result',body:{api_clear_result:1}});
  assert(!f.calls.some(x=>x.kind==='progress-remember'||x.kind==='progress-observe'));
  f.login(2);release();await f.until(()=>f.api.getStore().questState.complete);
  assert(f.calls.some(x=>x.kind==='progress-reset'));
  assert(f.calls.some(x=>x.kind==='progress-remember'&&x.account===2));
  assert(!f.calls.some(x=>x.kind==='progress-remember'&&x.account===1));
  f.response({path:'/kcsapi/api_get_member/questlist',body:{api_list:[]}});
  assert(f.calls.some(x=>x.kind==='progress-observe'&&x.account===2));
});
