'use strict';
const path=require('path'),os=require('os');
const React=require('react');
const {Controller}=require('./src/application/controller');
const {FleetAdvisorService}=require('./src/application/fleet_advisor_service');
const controlObserver=require('./src/execution/control_observer');
const pluginBrand=require('./src/ui/shell/plugin_brand');
const {PoiHost}=require('./src/host/poi_host');
const {readStore}=require('./src/host/store');
const {WorkerObserver}=require('./src/vision/worker_observer');
const {UpdateGate,instanceId:newInstanceId}=require('./src/infrastructure/update_gate');
const {ObservationSession}=require('./src/infrastructure/sync/observation_session');
const protocol=require('./src/infrastructure/sync/observation_protocol.json');
const {TRANSFER,beginTransfer}=require('./src/infrastructure/sync/session_handoff');
const storageDir=path.join(os.homedir(),'.poi-plugin-fleet-advisor');
const lifecycle=Symbol.for('poi-plugin-fleet-advisor.lifecycle.v1');
exports.HOT_PROBE='observation-session-v1';
// A module loaded by the updater is only armed after it has proved that it
// supports this exact handoff protocol. The host still owns both callbacks.
exports.updateProtocol={...protocol,migrateFrom:[...protocol.migrateFrom]};
let current=null,unloadCompletion=null;
const readRaw=()=>readStore(window);
const currentStore=()=>current?.session?.view()??readRaw();
function observationTypes(){
  return {
    raw:require('./src/host/quest_reader').QuestReader,
    reader:require('./src/infrastructure/sync/read_scheduler').ReadScheduler,
    auto:require('./src/infrastructure/quests/quest_auto_read').QuestAutoRead,
    quest:require('./src/infrastructure/quests/quest_observer').QuestObserver,
    questProgress:require('./src/infrastructure/persistence/quest_progress').QuestProgress,
    questProgressObserver:require('./src/infrastructure/quests/quest_progress_observer').QuestProgressObserver,
    expedition:require('./src/infrastructure/persistence/expedition_progress').ExpeditionProgress,
    practice:require('./src/infrastructure/practice/practice_observer').PracticeObserver,
    practiceSync:require('./src/infrastructure/practice/practice_sync').PracticeSync,
    basic:require('./src/infrastructure/persistence/basic_data_sync').BasicDataSync,
    sauryHistory:require('./src/infrastructure/persistence/saury_history').SauryHistory,
    battleEvents:require('./src/infrastructure/sync/battle_events').BattleEvents,
    battleHistory:require('./src/infrastructure/sync/battle_history').BattleHistory,
    sortieReturnObserver:require('./src/infrastructure/sync/sortie_return').SortieReturnObserver
  };
}
function recommendationHost(state){
  if(!state.host){
    const remote=require('@electron/remote');
    const host=remote.require(path.join(__dirname,'src/host/recommendation_process.js'))
      .createRecommendationHost(remote.getCurrentWebContents().id);
    state.host=host;
  }
  if(typeof state.host.waitForRelease!=='function')throw Error('推荐后台版本过旧，请重启 poi');
  return state.host;
}
function tick(state){
  if(current!==state||!state.started||state.pending||state.gate.isHeld||state.gate.closed)return;
  state.pending=state.gate.track(()=>Promise.resolve().then(()=>state.session.tick())
    .catch(()=>state.session.diagnostics.report('tick_failed')).finally(()=>{state.pending=null;}),'background_read');
  return state.pending;
}
function setQuestPageActive(owner,active){
  if(!current?.session||!['login','manual','normal','practice','expedition'].includes(owner))return;
  const state=current,{session}=state;
  session.auto.setActive(owner,active);
  if(active)session.pages.add(owner);else session.pages.delete(owner);
  if(owner==='practice'&&!active&&!session.practiceSync.listDirty)session.practiceSync.suspend();
  if(!state.started)return;
  if(session.pages.size&&!state.timer){state.timer=setInterval(()=>tick(state),1500);tick(state);}
  if(!session.pages.size&&state.timer){clearInterval(state.timer);state.timer=null;}
}
function start(state){
  const {service,session}=state;
  if(current!==state||state.started||state.gate.isHeld||state.gate.closed)throw Error('Invalid plugin activation');
  service.activate?.();
  service.diagnosticLogs?.migrateRuns(path.join(__dirname,'logs'));
  session.diagnostics.resetSession();session.diagnostics.report('started');
  state.started=true;
  if(service.persistenceReady&&service.mcpEnabled){
    void service.startMcpServer().catch(error=>{if(current===state)service.bridgeError=error.message;});
  }
  setQuestPageActive('login',true);
  service.emit?.({type:'updateReady'});
}
function status(state){
  const {service,session,gate}=state;
  if(!service||!session||!state.started||current!==state||gate.closed)return 'initializing';
  if(gate.isHeld||state.ticket)return 'maintenance';
  const reason=service.updateBlocker();
  if(reason)return reason;
  if(state.pending)return 'background_read';
  if(session.writes.active)return 'observation_write';
  if(!session.identity())return 'session_unverified';
  return null;
}
function gateApi(state){
  const {service,instanceId}=state;
  // Only the mounted coordinator owns both admission counters and the live
  // event session. An isolated service or a legacy module is not a gate.
  const supported=service.updateGate===state.gate&&service.observations===state.session&&service.questProgress===state.session.questProgress&&
    service.questProgressObserver===state.session.questProgressObserver&&service.sortieReturnObserver===state.session.sortieReturnObserver&&
    service.sauryHistory===state.session.sauryHistory&&state.session.hub.active&&typeof service.updateBlocker==='function';
  if(!supported)return null;
  return Object.freeze({
    instanceId,updateGateCoverage:'complete-v1',
    inspect(){const reason=status(state);return {idle:!reason,reason};},
    acquireUpdateGate(){
      if(status(state))throw Object.assign(Error('Plugin not idle or session not verified'),{code:'BUSY'});
      const release=state.gate.acquire();
      try{state.ticket=beginTransfer(window,state.session,instanceId);}
      catch(error){release();throw error;}
      const ticket=state.ticket;
      service.emit?.({type:'updatePaused'});
      return Object.assign(()=>{
        if(current===state&&state.ticket===ticket&&ticket.phase==='reserved'){
          ticket.finish(instanceId);state.ticket=null;release();service.emit?.({type:'updateReady'});
        }else if(state.gate.closed)release();
      },{ticket});
    },
    // A staged instance never accepts public work until its component,
    // session, draft and file checks (or rollback) have all passed.
    isStaged(ticket){return current===state&&state.ticket===ticket&&ticket.phase==='staged'&&ticket.instanceId===instanceId&&
      ticket.next===exports&&state.gate.isHeld&&!state.gate.closed&&!state.started&&state.session.owner===service;},
    activate(ticket){
      if(!this.isStaged(ticket)||state.session.writes.active)throw Error('Cannot activate unverified replacement');
      ticket.check();
      const revert=state.session.commitObservers();
      try{
        if(state.session.schema!==protocol.schema)throw Error('Observation migration did not commit');
        state.releaseStartup();
        start(state);ticket.finish(instanceId);state.ticket=null;
      }catch(error){state.gate.close();revert();throw error;}
      // Older schema-4 sessions recorded unconditionally. Retire their pending
      // prediction and unfinished sortie only after activation cannot roll back.
      if(!service.experimentalSettings?.battleHistory)state.session.resetBattleHistory?.();
    }
  });
}
exports.getUpdateGate=()=>current?.api??null;
exports.getUnloadCompletion=()=>unloadCompletion;
exports.pluginDidLoad=()=>{
  if(current?.service)return;
  if(current||window[lifecycle])throw Error('Previous plugin instance is still unloading');
  const ticket=window[TRANSFER]||null,gate=new UpdateGate();
  const instanceId=newInstanceId();
  if(ticket)ticket.start(exports,instanceId);
  const state={instanceId,ticket,gate,started:false,pending:null,timer:null,host:null,service:null,session:null};
  current=state;window[lifecycle]=state;unloadCompletion=null;
  const release=ticket?gate.acquire():gate.enter('initializing');
  if(ticket)state.releaseStartup=release;
  try{
    const options={target:window,storageDir,types:observationTypes(),readStore:readRaw,gate,
      log:message=>console.info(message),getRemote:()=>require('@electron/remote')};
    const session=state.session=ticket?ObservationSession.adopt(ticket.session,options):new ObservationSession(options);
    pluginBrand.register(require('@fortawesome/fontawesome-svg-core').library,window.document);
    const controller=state.controller=new Controller({getStore:currentStore,updateGate:gate,
      createHost:()=>new PoiHost({window,remote:require('@electron/remote'),getStore:currentStore}),
      createObserver:(host,mode)=>mode==='controls'?new (controlObserver.ControlObserver)(host):
        new WorkerObserver({createWorker:filename=>host.createObserverWorker(filename)}),
      onProgress:value=>state.service?.progress(value),onDiagnostic:value=>state.service?.recordDiagnostic(value)});
    const service=state.service=new FleetAdvisorService({controller,getStore:currentStore,hostLocale:window.language,updateGate:gate,
      observations:session,eventTarget:null,deferredStart:!!ticket,
      isSaurySessionVerified:()=>session.verified(readRaw()),readQuests:()=>session.reader.readAll(),
      createRecommendationWorker:(filename,options)=>{
        const host=recommendationHost(state);
        return typeof host.createPacked==='function'?host.createPacked(require('v8').serialize(options)):host.create(options);
      },
      prepareRecommendationWorker:()=>recommendationHost(state).prewarm({managed:true}),
      releaseRecommendationWorker:()=>state.host?.release(),waitForRecommendationWorkerExit:()=>state.host?.waitForRelease(),storageDir});
    session.attach(service);
    require('./src/shared/i18n').setLocale(service.getLanguage?.()||'zh-CN');
    state.api=gateApi(state);
    if(ticket)ticket.staged(instanceId);else start(state);
  }finally{if(!ticket)release();}
};
async function shutdown(state){
  const {service,session,ticket,gate}=state;
  state.started=false;
  if(state.timer)clearInterval(state.timer);
  if(ticket)ticket.retire(state.instanceId);
  gate.close();
  session?.detach();
  pluginBrand.unregister(window.document);
  const work=[state.pending,service?service.dispose():state.controller?.dispose()];
  if(!ticket&&session)work.push(session.dispose());
  const results=await Promise.allSettled(work);
  try{await state.host?.dispose();}catch(reason){results.push({status:'rejected',reason});}
  const failures=results.filter(result=>result.status==='rejected').map(result=>result.reason);
  if(failures.length)throw new AggregateError(failures,'Plugin unload did not complete safely');
  await gate.onIdle();
  if(ticket){await ticket.drain();ticket.retired();}
  if(window[lifecycle]===state)delete window[lifecycle];
}
exports.pluginWillUnload=()=>{
  if(!current)return unloadCompletion;
  const state=current;current=null;
  // poi does not await this hook. Install the completion before any teardown
  // callback can reenter, and retain rejection for the updater to observe.
  let resolve,reject;
  unloadCompletion=new Promise((yes,no)=>{resolve=yes;reject=no;});
  unloadCompletion.catch(()=>{});
  shutdown(state).then(resolve,reject);
  return unloadCompletion;
};
exports.reactClass=require('./src/ui/shell/panel')(React,{
  getController:()=>current?.service??null,
  getStore:currentStore,
  subscribe:listener=>current?.service?.subscribe(listener)??(()=>{}),
  getMcpStatus:()=>current?.service?.getPanelStatus(),
  setMcpEnabled:async value=>{
    const service=current?.service;if(!service)return false;
    const enabled=service.setMcpEnabled(value);
    if(enabled){try{await service.startMcpServer();}catch(_){/* Visible in bridge status. */}}
    else await service.stopMcpServer();
    return enabled;
  },
  setMcpHttpPort:port=>current?.service?.setHttpPort(port),
  setQuestPageActive,
  appendLog:entry=>{try{current?.service?.diagnosticLogs?.write('run',entry);}catch(_){}}
});
