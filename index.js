'use strict';
const sessionHandoff=require('./src/infrastructure/sync/session_handoff');
const questSync=require('./src/infrastructure/quests/quest_sync');
const controlObserver=require('./src/execution/control_observer');
const pluginBrand=require('./src/ui/shell/plugin_brand');
// Build marker for diagnostics; verify file hashes AND the mounted component
// alongside this value when updating without restarting poi.
exports.HOT_PROBE='unified-borrow-2026-09-22-name-variants';
const path=require('path'),os=require('os');
const React=require('react');
const {Controller}=require('./src/application/controller');
const {FleetAdvisorService}=require('./src/application/fleet_advisor_service');
function appendLog(entry){try{service?.diagnosticLogs?.write('run',entry);}catch(e){}}
const {PoiHost}=require('./src/host/poi_host');
const {readStore}=require('./src/host/store');
const {WorkerObserver}=require('./src/vision/worker_observer');
const questProgressHandoff=Symbol.for('poi-plugin-fleet-advisor.quest-progress-handoff');
const syncHandoff=Symbol.for('poi-plugin-fleet-advisor.sync-handoff-v3');
let controller=null,service=null,expeditionProgress=null,questObserver=null,practiceObserver=null,progressListener=null;
let recommendationHost=null;
function getRecommendationHost(){
  if(!recommendationHost){
    const remote=require('@electron/remote');
    recommendationHost=remote.require(path.join(__dirname,'src/host/recommendation_process.js'))
      .createRecommendationHost(remote.getCurrentWebContents().id);
  }
  return recommendationHost;
}
let questAutoRead=null,questReader=null,rawQuestReader=null,practiceSync=null,basicDataSync=null,questTimer=null,requestListener=null,networkListener=null,startListener=null;
let observedSession=null,sessionGeneration=0,pendingHandoff=null,pendingProgressHandoff=null;
let backgroundTicking=false;
const syncDiagnostics=new (require('./src/infrastructure/sync/sync_diagnostics').SyncDiagnostics)({
  write:(message,code)=>{try{console.info(message);}catch(error){}service?.diagnosticLogs?.sync(code,message);}
});
let lastQuestView=null,lastQuestComplete=false,publicQuestView=null;
const unknownPractice=Object.freeze({known:false,opponents:Object.freeze([]),revision:0});
function questView(state){
  const view=questObserver.view(state),complete=questObserver.hasComplete(state);
  if(view!==lastQuestView||complete!==lastQuestComplete||!publicQuestView){
    lastQuestView=view;lastQuestComplete=complete;publicQuestView=Object.freeze({...view,complete});
  }
  return publicQuestView;
}
const questPages=new Set();
function observeSession(context){
  if(!context?.ready||!context.sessionKey)return;
  const session=context.sessionKey;
  if(observedSession&&session!==observedSession){
    syncDiagnostics.resetSession();
    sessionGeneration++;pendingHandoff=null;pendingProgressHandoff=null;questObserver?.resetSession();questAutoRead?.resetSession();
    practiceObserver?.resetSession();practiceSync?.reset();basicDataSync?.reset();service?.questProgressObserver?.resetSession?.();service?.sauryHistory?.resetSession?.();
  }
  observedSession=session;
}
async function tickQuests(){
  if(backgroundTicking)return;backgroundTicking=true;
  try{
    const reader=questReader;if(!reader)return;
    const context=await reader.context({cached:true});
    if(reader!==questReader)return;
    if(context.blocked||context.backoff||!context.ready||!context.compatible||!context.sessionKey){
      questAutoRead?.suspend();
      if(context.blocked||context.backoff)syncDiagnostics.report(context.blocked?'session_paused':'session_backoff');
      return;
    }
    const session=context.sessionKey,generation=sessionGeneration;
    const current=()=>reader===questReader&&sessionGeneration===generation;
    const verified=()=>current()&&rawQuestReader?.sessionKey===session&&rawQuestReader.verifiedSessionKey===session;
    if(!context.identityVerified){
      const identity=await reader.read({sessionKey:session,kind:'identity'});
      if(!verified()||!identity?.identityVerified)return;
      // The workbench may have rendered while account verification was still
      // pending. Refresh it as soon as the already persisted history is safe.
      service?.emit?.({type:'sauryHistory'});
    }
    if(!verified())return;
    const store=currentStore();
    if(pendingProgressHandoff){const handoff=pendingProgressHandoff;pendingProgressHandoff=null;
      try{if(handoff.sessionKey===session)service?.questProgressObserver?.restore?.(handoff,store);}catch(error){/* Ignore unsafe handoffs. */}}
    service?.questProgressObserver?.remember?.(store);
    // Only skip probes when the entire round can finish synchronously. Never
    // reuse this context for a read, after a handoff, or on a subsequent tick.
    const checkPractice=questPages.has('practice')||practiceSync?.listDirty;
    if(context.identityVerified&&!pendingHandoff&&basicDataSync.isCached(session,store)&&
      questObserver.hasFreshComplete(store)&&(!checkPractice||practiceSync.isCached(session,store.practiceState))){
      questAutoRead.cached(session);
      syncDiagnostics.report('quest_cached');
      if(checkPractice)syncDiagnostics.report('practice_cached');
      return;
    }
    if(pendingHandoff){
      if(pendingHandoff.sessionKey!==session)pendingHandoff=null;
      else{
        const value=pendingHandoff,observer=questObserver;
        const restored=await sessionHandoff.restoreHandoff({value,reader,quest:observer,basic:basicDataSync,
          getStore:()=>readStore(window),isCurrent:()=>verified()&&questObserver===observer}).catch(()=>false);
        if(!verified())return;
        if(restored&&pendingHandoff===value)pendingHandoff=null;
      }
    }
    await basicDataSync.tick().catch(()=>{});
    if(!verified())return;
    const quest=await questAutoRead.tick().catch(()=>({status:'failed'}));
    if(!current())return;
    if(quest.status!=='cached'||verified())syncDiagnostics.report('quest_'+quest.status);
    if(verified()&&(questPages.has('practice')||practiceSync.listDirty)){
      const practice=await practiceSync.tick().catch(()=>({status:'failed'}));
      if(current()&&(practice.status!=='cached'||verified()))syncDiagnostics.report('practice_'+practice.status);
    }
  }catch(error){syncDiagnostics.report('tick_failed');}finally{backgroundTicking=false;}
}
function setQuestPageActive(owner,active){
  if(!['login','manual','normal','practice','expedition'].includes(owner)||!questAutoRead)return;
  questAutoRead.setActive(owner,active);
  if(active)questPages.add(owner);else questPages.delete(owner);
  if(owner==='practice'&&!active&&!practiceSync?.listDirty)practiceSync?.suspend();
  if(questPages.size&&!questTimer){questTimer=setInterval(tickQuests,1500);tickQuests();}
  if(!questPages.size&&questTimer){clearInterval(questTimer);questTimer=null;}
}
const currentStore=()=>{
  const raw=readStore(window),state=basicDataSync?basicDataSync.view(raw):raw;
  const verified=!!rawQuestReader?.sessionKey&&rawQuestReader.verifiedSessionKey===rawQuestReader.sessionKey;
  return {...state,...(expeditionProgress?{expeditionProgress:expeditionProgress.view(state)}:{}),
    ...(practiceObserver?{practiceState:verified?practiceObserver.view(state):unknownPractice}:{}),
    ...(questObserver?{questState:questView(state)}:{})};
};
exports.pluginDidLoad=()=>{
  if(service)return;
  pluginBrand.register(require('@fortawesome/fontawesome-svg-core').library,window.document);
  expeditionProgress=new (require('./src/infrastructure/persistence/expedition_progress').ExpeditionProgress)(path.join(os.homedir(),'.poi-plugin-fleet-advisor'),{
    getStore:()=>readStore(window)});
  questObserver=new (require('./src/infrastructure/quests/quest_observer').QuestObserver)({getState:()=>readStore(window)});
  practiceObserver=new (require('./src/infrastructure/practice/practice_observer').PracticeObserver)(path.join(os.homedir(),'.poi-plugin-fleet-advisor','practice-history'));
  pendingHandoff=window[syncHandoff]||null;delete window[syncHandoff];
  pendingProgressHandoff=window[questProgressHandoff]||null;delete window[questProgressHandoff];
  rawQuestReader=new (require('./src/host/quest_reader').QuestReader)({window,
    getRemote:()=>require('@electron/remote'),getStore:()=>readStore(window),
    onDiagnostic:code=>syncDiagnostics.report(code),
    isBusy:()=>!!(controller?.running||service?.activeJobId||window.__fleetAdvisorUpdateBusy)});
  questReader=new (require('./src/infrastructure/sync/read_scheduler').ReadScheduler)({reader:rawQuestReader});
  const scheduledReader=questReader,readContext=scheduledReader.context.bind(scheduledReader);
  scheduledReader.context=async options=>{
    const context=await readContext(options);
    if(questReader===scheduledReader)observeSession(context);
    return context;
  };
  questAutoRead=new (require('./src/infrastructure/quests/quest_auto_read').QuestAutoRead)({
    getContext:async({cached=false}={})=>{
      const quick=await questReader.context({cached:true});
      if(cached||!quick.ready||questObserver.hasFreshComplete())return quick;
      return questReader.context();
    },
    getQuestState:()=>({known:questObserver.hasFreshComplete()}),
    read:async options=>{
      const observer=questObserver,reader=questReader;
      return questSync.syncQuests({observer,reader,service,
        isCurrent:()=>questObserver===observer&&questReader===reader,...options});
    }});
  practiceSync=new (require('./src/infrastructure/practice/practice_sync').PracticeSync)({reader:questReader,observer:practiceObserver,getStore:()=>readStore(window),isActive:()=>questPages.has('practice')||practiceSync?.listDirty===true});
  basicDataSync=new (require('./src/infrastructure/persistence/basic_data_sync').BasicDataSync)({reader:questReader,getStore:()=>readStore(window),expedition:expeditionProgress});
  progressListener=event=>{
    sessionHandoff.observeHandoff(pendingHandoff,event);
    try{questReader?.observeResponse(event.detail);}catch(error){}
    try{expeditionProgress?.observe(event.detail,readStore(window));}catch(error){}
    try{if(rawQuestReader?.sessionKey&&rawQuestReader.verifiedSessionKey===rawQuestReader.sessionKey)service?.observeQuestProgress(event.detail);}catch(error){}
    try{if(rawQuestReader?.sessionKey&&rawQuestReader.verifiedSessionKey===rawQuestReader.sessionKey)service?.observeSauryHistory(event.detail);}catch(error){}
    try{if(rawQuestReader?.sessionKey&&rawQuestReader.verifiedSessionKey===rawQuestReader.sessionKey)questObserver?.observe(event.detail,readStore(window));}catch(error){}
    try{practiceObserver?.observe(event.detail,readStore(window));}catch(error){}
    try{practiceSync?.observeResult(event.detail);}catch(error){}
    try{basicDataSync?.observe(event.detail,readStore(window));}catch(error){}
  };
  requestListener=event=>{
    sessionHandoff.observeHandoff(pendingHandoff,event);
    try{questReader?.observeRequest(event.detail);}catch(error){}
    try{basicDataSync?.observeRequest(event.detail,readStore(window));}catch(error){}
  };
  networkListener=event=>{sessionHandoff.observeHandoff(pendingHandoff,event);try{questReader?.observeFailure({suspend:true});}catch(error){}};
  startListener=()=>{
    syncDiagnostics.resetSession();
    try{sessionGeneration++;observedSession=null;pendingHandoff=null;pendingProgressHandoff=null;questReader?.observeStart();questObserver?.resetSession();questAutoRead?.resetSession();
      practiceObserver?.resetSession();practiceSync?.reset();basicDataSync?.reset();service?.questProgressObserver?.resetSession?.();service?.sauryHistory?.resetSession?.();}catch(error){}
  };
  window.addEventListener('game.response',progressListener);
  window.addEventListener('game.request',requestListener);
  window.addEventListener('network.error',networkListener);
  window.addEventListener('network.invalid.result',networkListener);
  window.addEventListener('game.start',startListener);
  pendingHandoff?.finishGap?.();
  // A running older plugin may provide a guarded handoff without a receipt time.
  if(pendingHandoff?.gapSafe&&pendingHandoff.receivedAt==null)pendingHandoff.receivedAt=Date.now();
  expeditionProgress.view(readStore(window));
  controller=new Controller({getStore:currentStore,
    createHost:()=>new PoiHost({window,remote:require('@electron/remote'),getStore:currentStore}),
    createObserver:(host,mode)=>mode==='controls'?new(controlObserver.ControlObserver)(host):
      new WorkerObserver({createWorker:filename=>host.createObserverWorker(filename)}),
    onProgress:value=>service?.progress(value),onDiagnostic:value=>service?.recordDiagnostic(value)});
  service=new FleetAdvisorService({controller,getStore:currentStore,hostLocale:window.language,
    isSaurySessionVerified:()=>!!rawQuestReader?.sessionKey&&rawQuestReader.verifiedSessionKey===rawQuestReader.sessionKey,
    readQuests:()=>questReader?questReader.readAll():Promise.resolve({status:'unavailable'}),
    // The main process owns lifecycle only; the coordinator and its existing
    // thread pool run in an independent, disposable utility process.
    createRecommendationWorker:(filename,options)=>{
      // Another open poi window may still own the previous main-process host.
      const host=getRecommendationHost();
      return typeof host.createPacked==='function'?host.createPacked(require('v8').serialize(options)):host.create(options);
    },
    prepareRecommendationWorker:()=>getRecommendationHost().prewarm(),
    releaseRecommendationWorker:()=>recommendationHost?.release(),
    storageDir:path.join(os.homedir(),'.poi-plugin-fleet-advisor')});
  questObserver.setCache(service.questProgress);
  require('./src/shared/i18n').setLocale(service.getLanguage?.()||'zh-CN');
  service.diagnosticLogs?.migrateRuns(path.join(__dirname,'logs'));
  syncDiagnostics.resetSession();syncDiagnostics.report('started');
  if(service.persistenceReady&&service.mcpEnabled){
    void service.startMcpServer().catch(error=>{if(service)service.bridgeError=error.message;});
  }
  setQuestPageActive('login',true);
};
exports.pluginWillUnload=()=>{const previous=service,progress=expeditionProgress,computeHost=recommendationHost;
  recommendationHost=null;
  try{
    const handoff=sessionHandoff.captureHandoff({reader:rawQuestReader,quest:questObserver,basic:basicDataSync,
      pending:window.__fleetAdvisorUpdateBusy?pendingHandoff:null});
    if(handoff){if(window.__fleetAdvisorUpdateBusy)sessionHandoff.watchGap(window,handoff);window[syncHandoff]=handoff;}
    else delete window[syncHandoff];
  }catch(error){delete window[syncHandoff];}
  pluginBrand.unregister(window.document);
  if(progressListener)window.removeEventListener('game.response',progressListener);
  if(requestListener)window.removeEventListener('game.request',requestListener);
  if(networkListener){window.removeEventListener('network.error',networkListener);window.removeEventListener('network.invalid.result',networkListener);}
  if(startListener)window.removeEventListener('game.start',startListener);
  if(questTimer)clearInterval(questTimer);questTimer=null;questPages.clear();
  const reader=questReader,rawReader=rawQuestReader;
  sessionGeneration++;observedSession=null;pendingHandoff=null;pendingProgressHandoff=null;reader?.cancel();
  practiceSync?.dispose();basicDataSync?.dispose();questAutoRead?.dispose();
  const readerCleanup=Promise.resolve(reader?.dispose()).then(()=>rawReader?.dispose());
  questAutoRead=null;questReader=null;rawQuestReader=null;practiceSync=null;basicDataSync=null;requestListener=null;networkListener=null;startListener=null;
  if(window.__fleetAdvisorUpdateBusy&&previous?.questProgressObserver&&rawReader?.sessionKey&&rawReader.verifiedSessionKey===rawReader.sessionKey)try{
    const handoff=previous.questProgressObserver.snapshot(readStore(window));
    if(handoff)window[questProgressHandoff]={...handoff,sessionKey:rawReader.sessionKey};
  }catch(error){/* Never prevent plugin shutdown when poi is closing. */}
  questObserver?.dispose();
  lastQuestView=null;publicQuestView=null;lastQuestComplete=false;
  practiceObserver?.dispose();
  service=null;controller=null;expeditionProgress=null;questObserver=null;practiceObserver=null;progressListener=null;
  return Promise.all([previous?.dispose(),progress?.dispose(),readerCleanup]).then(()=>computeHost?.dispose());};

exports.reactClass=require('./src/ui/shell/panel')(React,{
  getController:()=>service,
  getStore:currentStore,
  subscribe:listener=>service?service.subscribe(listener):()=>{},
  getMcpStatus:()=>service?.getPanelStatus(),
  // Master switch: flip the persisted flag, then align the bridge lifecycle
  // so disabled means nothing is exposed on loopback.
  setMcpEnabled:async value=>{
    if(!service)return false;
    const enabled=service.setMcpEnabled(value);
    if(enabled){
      try{await service.startMcpServer();}catch(e){/* surfaced via bridgeError/status */}
    } else {
      const bridge=service.bridge;service.bridge=null;service.bridgeError=null;
      if(bridge)await bridge.close().catch(()=>{});
    }
    return enabled;
  },
  setMcpHttpPort:port=>service?.setHttpPort(port),
  setQuestPageActive,
  appendLog
});
