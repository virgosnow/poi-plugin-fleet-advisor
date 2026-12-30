'use strict';
const {UpdateGate}=require('../update_gate');
const {attachLiveObservers}=require('./event_hub');
const mapUnlocks=require('../persistence/map_unlocks');
const {account,mapMonth}=require('../persistence/basic_data_sync');
const {DEFAULTS}=require('../../config/computation_settings');
const {SyncDiagnostics}=require('./sync_diagnostics');
const {syncQuests}=require('../quests/quest_sync');
const path=require('node:path');

// A single journal owner, including across a hot swap. All observers run on
// the dispatch stack. Their request-time records, voyage state, period clocks
// and serial write queues stay together; no raw response is persisted here.
const {schema}=require('./observation_protocol.json');
const {prepareMigration}=require('./observation_migration');
// Bound to the active observer implementation, not the replaceable owner.
// Detaching for a hot update must not interrupt an opted-in sortie.
const recordingHistory=new WeakSet();
const unknownPractice=Object.freeze({known:false,opponents:Object.freeze([]),revision:0});
function readOperations(session){
  return {enter:()=>session.gate.enter('background_read'),track:op=>session.gate.track(op,'background_read')};
}
function writeOperations(session){
  const updateGate={enter:()=>session.writes.enter('observation_write'),track:op=>session.writes.track(op,'observation_write'),
    failed:reason=>session.markUntrusted(reason),
    get isHeld(){return session.gate.isHeld;},get closed(){return session.writes.closed;}};
  const getCacheLimit=()=> (session.owner?.computationSettings?.cacheLimitMiB??session.limit)*1024**2;
  const emit=type=>{if(!session.gate.isHeld&&!session.gate.closed)session.owner?.emit?.({type});};
  return {getCacheLimit,updateGate,emit};
}
function historyOptions({getCacheLimit,updateGate,emit}){
  return {getCacheLimit,updateGate,onChange:()=>emit('battleHistory')};
}
class ObservationSession{
  constructor({target,storageDir,readStore,getRemote,types,gate,log}){
    this.schema=schema;this.storageDir=storageDir;this.readStore=readStore;
    this.owner=null;this.gate=gate;this.writes=new UpdateGate();this.generation=0;
    this.pages=new Set();this.limit=DEFAULTS.cacheLimitMiB;this.failure=null;this.observedSession=null;
    this.diagnostics=new SyncDiagnostics({write:(message,code)=>{
      try{log?.(message);}catch(_){}
      return this.owner?.diagnosticLogs?.sync(code,message);
    }});
    // The read side follows the current generation. Passive writes deliberately
    // have their own admission counter; there must never be a second writer.
    const session=this,readGate={...readOperations(this),
      get isHeld(){return session.gate.isHeld;},get closed(){return session.gate.closed;}};
    const getStore=()=>this.readStore(),writes=writeOperations(this),{getCacheLimit,updateGate,emit}=writes;
    this.expedition=new types.expedition(storageDir,{getStore,updateGate});
    this.quest=new types.quest({getState:getStore,updateGate});
    this.practice=new types.practice(path.join(storageDir,'practice-history'),{updateGate});
    this.questProgress=new types.questProgress(storageDir,{getCacheLimit,updateGate});
    this.questProgressObserver=new types.questProgressObserver({progress:this.questProgress,updateGate,onChange:()=>emit('questProgress')});
    this.sauryHistory=new types.sauryHistory(storageDir,{getCacheLimit,updateGate,onChange:()=>emit('sauryHistory')});
    this.sortieReturnObserver=new types.sortieReturnObserver();
    this.battleEvents=new types.battleEvents();this.battleMonitoring=false;
    this.battleHistory=new types.battleHistory(storageDir,historyOptions(writes));this.historyVerified=false;
    this.quest.setCache(this.questProgress);
    this.raw=new types.raw({window:target,getRemote,getStore,updateGate:readGate,onDiagnostic:code=>this.diagnostics.report(code),
      isBusy:()=>!this.owner||this.gate.isHeld||this.gate.closed||!!(this.owner.controller?.running||this.owner.activeJobId)});
    this.reader=new types.reader({reader:this.raw,updateGate:readGate,onContext:context=>this.observeSession(context)});
    this.auto=new types.auto({updateGate:readGate,getContext:async({cached=false}={})=>{
      const quick=await this.reader.context({cached:true});
      return cached||!quick.ready||this.quest.hasFreshComplete()?quick:this.reader.context();
    },getQuestState:()=>({known:this.quest.hasFreshComplete()}),read:options=>this.syncTasks(options)});
    this.practiceSync=new types.practiceSync({reader:this.reader,observer:this.practice,getStore,updateGate:readGate,
      isActive:()=>this.pages.has('practice')||this.practiceSync.listDirty===true});
    this.basic=new types.basic({reader:this.reader,getStore,expedition:this.expedition,updateGate:readGate});
    this.hub=attachLiveObservers(target,this);
    try{this.sortieReturnObserver.observe(null,this.view());}catch(_){/* The store may still be loading. */}
  }
  // Only compatible, fully drained generations may change implementations.
  // Preserve object identity (including inter-observer references) rather
  // than importing stale snapshots over changes observed during the switch.
  static adopt(session,{types,gate,readStore,storageDir}){
    if(!session||session.storageDir!==storageDir||session.owner||!session.hub?.active||
      session.writes.closed||!gate.isHeld||!session.gate.closed)throw Error('Observation handoff is not ready');
    const migrate=prepareMigration(session,types);
    // The host enable callback can itself be asynchronous. A new passive
    // write may have arrived since the last drain. Keep its implementation
    // intact until the commit point, even if the new panel is already visible.
    session.gate=gate;
    session.commitObservers=()=>{
      if(session.gate!==gate||!gate.isHeld||session.writes.active)throw Error('Observation writes still pending');
      const revert=migrate(ObservationSession.prototype,readStore,readOperations(session),historyOptions(writeOperations(session)));
      // A replacement is attached using the previous implementation. Only
      // switch policy at commit, preserving the prior state on rollback.
      const previous=recordingHistory.has(session);
      session.setHistoryRecording(session.owner.experimentalSettings?.battleHistory);
      delete session.commitObservers;
      return ()=>{session.setHistoryRecording(previous);revert();};
    };
    return session;
  }
  attach(service){
    if(this.owner)throw Error('Observation session already has an owner');
    this.owner=service;
    if(!this.commitObservers)this.setHistoryRecording(service.experimentalSettings?.battleHistory);
    this.setBattleMonitoring(service.mcpEnabled);
    this.limit=service.computationSettings?.cacheLimitMiB??this.limit;
  }
  // Keep observing during a compatible handoff, even while there is no owner.
  setBattleMonitoring(enabled){
    this.battleMonitoring=enabled===true;
    if(!this.battleMonitoring)this.battleEvents.reset();
  }
  detach(){
    for(const page of this.pages)this.auto.setActive(page,false);
    this.pages.clear();this.owner=null;
  }
  verified(store){
    return !!this.raw.sessionKey&&this.raw.verifiedSessionKey===this.raw.sessionKey&&
      (!this.raw.matchesAccount||this.raw.matchesAccount(store));
  }
  identity(){
    const store=this.readStore();
    if(!this.hub.active||this.failure||!this.verified(store)||!this.raw.matchesSession?.(store))return null;
    return this.raw.sessionKey;
  }
  observeSession(context){
    if((this.historyVerified||this.battleHistory?.key)&&!this.verified(this.readStore()))this.historyProof(false);
    if(!context?.ready||!context.sessionKey)return;
    if(this.observedSession&&this.observedSession!==context.sessionKey)this.reset();
    this.observedSession=context.sessionKey;
  }
  setHistoryRecording(enabled){
    if(enabled===true)recordingHistory.add(this);else recordingHistory.delete(this);
  }
  resetBattleHistory(){
    try{this.battleHistory?.resetSession();}catch(_){this.diagnostics.report('battle_event_failed');}
  }
  historyProof(verified,reset=false){
    if(!this.battleHistory||!recordingHistory.has(this))return;
    // A service read can bind the history before the first verified tick.
    const changed=this.historyVerified!==verified||(!verified&&!!this.battleHistory.key);
    this.historyVerified=verified;
    if(!verified&&(changed||reset))this.resetBattleHistory();
    if(changed&&!this.gate.isHeld&&!this.gate.closed)this.owner?.emit?.({type:'battleHistory'});
  }
  observeBattleHistory(method,detail,store,prior){
    // Only departure needs the synchronized airbase overlay. Identity was
    // checked against the raw store before any view was constructed.
    if(!this.battleHistory||!recordingHistory.has(this)||!this.historyVerified)return;
    try{
      const start=String(detail?.path||'').split('?')[0]==='/kcsapi/api_req_map/start';
      this.battleHistory[method](detail,start?prior:store);
    }catch(_){this.resetBattleHistory();this.diagnostics.report('battle_event_failed');}
  }
  resetMapUnlocks(){this.unlockState=null;}
  reset(){
    this.resetMapUnlocks();
    this.generation++;this.observedSession=null;this.diagnostics.resetSession();this.battleEvents.reset();
    this.historyProof(false,true);
    this.quest.resetSession();this.auto.resetSession();this.practice.resetSession();this.practiceSync.reset();
    this.basic.reset();this.questProgressObserver.resetSession();this.sauryHistory.resetSession();this.sortieReturnObserver.reset();
    this.expedition.sync?.({});
  }
  markUntrusted(reason){
    this.failure=reason;this.generation++;
    // Preserve the latest in-memory events even if disk persistence failed.
    // Force a new authoritative refresh, never promote a cached read to proof.
    this.quest.fresh=false;
    this.basic.request('missions');this.practiceSync.listDirty=true;
    this.diagnostics.report('observation_invalid');
  }
  invalidate(reason){
    this.failure=reason;
    try{this.reset();this.reader.observeFailure({suspend:true});}catch(_){/* Remain untrusted. */}
    this.diagnostics.report('observation_invalid');
  }
  deliver(type,detail,store){
    // Cancel on the first departure notification, before any asynchronous
    // synchronization or status refresh. Menu activity does not affect shared facts.
    const api=String(detail?.path||'').split('?')[0];
    if(type==='game.start'||api.endsWith('/api_req_map/start')||
      store?.sortie?.sortieStatus?.some?.(Boolean))this.owner?.cancelNormalPrecompute?.();
    if(type==='game.start'){
      this.reset();this.reader.observeStart();return;
    }
    const data=detail?.body?.api_data??detail?.body;
    const port=type==='game.response'&&api==='/kcsapi/api_port/port';
    if(port&&data?.api_basic?.api_member_id!=null&&account({info:{basic:data.api_basic}})!==account(store)){
      this.invalidate('foreign_port');return;
    }
    if(this.raw.verifiedSessionKey&&(!this.verified(store)||this.gate.isHeld&&!this.raw.matchesSession?.(store))){
      this.invalidate('session_changed');return;
    }
    if(type==='network.error'||type==='network.invalid.result'){
      this.invalidate('network_failure');return;
    }
    if(type==='game.request'){
      this.reader.observeRequest(detail);
      this.basic.observeRequest(detail,store);
      const verified=this.verified(store);
      this.historyProof(verified&&!!this.raw.matchesAccount);
      if(verified){
        const prior=this.view(store);
        this.observeBattleHistory('observeRequest',detail,store,prior);
        this.questProgressObserver.observeRequest(detail,prior);
      }
      return;
    }
    this.reader.observeResponse(detail);
    this.expedition.observe(detail,store);
    const verified=this.verified(store);
    this.historyProof(verified&&!!this.raw.matchesAccount);
    if(verified){
      const prior=this.view(store);
      this.observeBattleHistory('observe',detail,store,prior);
      if(this.battleMonitoring){
        try{this.battleEvents.observe(detail,store);}
        catch(_){
          this.battleEvents.interrupt();
          this.diagnostics.report('battle_event_failed');
        }
      }
      if(this.unlockState){
        try{mapUnlocks.observe(this.unlockState,detail,writeOperations(this));}
        catch(_){this.diagnostics.report('map_unlock_failed');}
      }
      this.questProgressObserver.observe(detail,prior);
      this.sauryHistory.observe(detail,prior);
      this.quest.observe(detail,store);
    }
    this.practice.observe(detail,store);this.practiceSync.observeResult(detail);
    this.basic.observe(detail,store);this.sortieReturnObserver.observe(detail,store);
  }
  view(raw=this.readStore()){
    const state=this.basic.view(raw),view=this.quest.view(state),complete=this.quest.hasComplete(state);
    if(view!==this.lastView||this.publicView?.complete!==complete){
      this.lastView=view;this.publicView=Object.freeze({...view,complete});
    }
    const verified=this.verified(raw),key=verified&&this.basic.key,now=Date.now();
    if(!key)this.unlockState=null;
    else if(this.unlockState?.key!==key||this.unlockState.month!==mapMonth(now)){
      this.unlockState=mapUnlocks.load(this.storageDir,key,now);
      if(this.unlockState.unreadable)this.diagnostics.report('map_unlock_failed');
    }
    return {...state,mapUnlocks:this.unlockState?.flags,expeditionProgress:this.expedition.view(state),
      practiceState:verified?this.practice.view(state):unknownPractice,questState:this.publicView};
  }
  syncTasks(options){
    const service=this.owner;
    return syncQuests({observer:this.quest,reader:this.reader,service,updateGate:this.gate,isCurrent:()=>!!service&&this.owner===service,...options});
  }
  async tick(){
    const reader=this.reader,owner=this.owner;
    const context=await reader.context({cached:true});
    if(!owner||owner!==this.owner)return;
    if(context.blocked||context.backoff||!context.ready||!context.compatible||!context.sessionKey){
      this.auto.suspend();
      if(context.blocked||context.backoff)this.diagnostics.report(context.blocked?'session_paused':'session_backoff');
      return;
    }
    const session=context.sessionKey,generation=this.generation;
    const current=()=>owner===this.owner&&this.generation===generation;
    const verified=()=>current()&&session===this.raw.sessionKey&&this.verified(this.readStore());
    if(!context.identityVerified){
      const identity=await reader.read({sessionKey:session,kind:'identity'});
      if(!verified()||!identity?.identityVerified)return;
      owner.emit?.({type:'sauryHistory'});
    }
    if(!verified())return;
    this.historyProof(!!this.raw.matchesAccount);
    const store=this.view();
    this.questProgressObserver.remember(store);
    const checkPractice=this.pages.has('practice')||this.practiceSync.listDirty;
    if(context.identityVerified&&this.basic.isCached(session,store)&&this.quest.hasFreshComplete(store)&&
      (!checkPractice||this.practiceSync.isCached(session,store.practiceState))){
      this.auto.cached(session);this.failure=null;
      this.diagnostics.report('quest_cached');
      if(checkPractice)this.diagnostics.report('practice_cached');
      return;
    }
    await this.basic.tick().catch(()=>{});
    if(!verified())return;
    const quest=await this.auto.tick().catch(()=>({status:'failed'}));
    if(!current())return;
    if(quest.status!=='cached'||verified())this.diagnostics.report('quest_'+quest.status);
    if(verified()&&(this.pages.has('practice')||this.practiceSync.listDirty)){
      const practice=await this.practiceSync.tick().catch(()=>({status:'failed'}));
      if(current()&&(practice.status!=='cached'||verified()))this.diagnostics.report('practice_'+practice.status);
    }
  }
  async dispose(){
    this.hub.dispose();this.setBattleMonitoring(false);this.reader.cancel();
    const tasks=[this.auto,this.practiceSync,this.basic,this.reader,this.quest,this.practice,this.expedition,this.questProgressObserver,this.sauryHistory,this.battleHistory];
    const results=await Promise.allSettled(tasks.map(async item=>item?.dispose?.()));
    for(const item of [this.raw,this.questProgress])try{await item.dispose?.();}catch(reason){results.push({status:'rejected',reason});}
    await this.writes.close();
    const errors=results.filter(row=>row.status==='rejected').map(row=>row.reason);
    if(errors.length)throw new AggregateError(errors,'Observation shutdown failed');
  }
}
module.exports={ObservationSession,schema};
