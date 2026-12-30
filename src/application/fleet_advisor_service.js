'use strict';
const sortieReturn=require('../infrastructure/sync/sortie_return');
const questQueries=require('./quest_queries');
const expeditionIncome=require('../domain/expeditions/expedition_income');
const snapshotModule=require('./snapshots');
const expeditionPlanningStore=require('../domain/fleet/expedition_planning_store');
const landBaseRecommendation=require('../recommendation/land_base');
const fs=require('fs'),path=require('path'),crypto=require('crypto');
// Hull panels, worn gear and aircraft profiles are independent of the map,
// fatigue, supply, base placement and current fleet membership.
function sharedInventory(store){
  const {info}=store;
  const equips={},rows=[];
  for(const ship of Object.values(info.ships)){
    const worn=[...(ship.api_slot||[]),ship.api_slot_ex].map(id=>{
      const item=id>0&&info.equips[id];
      if(!item)return null;
      equips[id]=item;
      return [item.api_slotitem_id,item.api_level];
    });
    rows.push([ship.api_ship_id,ship.api_karyoku,ship.api_raisou,ship.api_soukou,ship.api_taisen,
      ship.api_onslot_max,ship.api_onslot,ship.api_slotnum,ship.api_slot_ex===0,worn]);
  }
  const {eligiblePlane}=require('../domain/fleet/airbase_relocation');
  for(const [id,item] of Object.entries(info.equips))
    if(item&&eligiblePlane(store.const.$equips[item.api_slotitem_id]))equips[id]=item;
  const aircraft=require('../recommendation/land_base_templates').inventoryProfiles(store);
  return {equips,key:crypto.createHash('sha256').update(JSON.stringify([rows,aircraft])).digest('hex')};
}
const {Controller}=require('./controller');
const {trackWork}=require('../infrastructure/update_gate');
const {Snapshots,fingerprint,businessState,error}=snapshotModule;
const {validateSchemeShape}=require('./scheme_validation');
const {QuestProgress,accountKey,cycle}=require('../infrastructure/persistence/quest_progress');
const {listOverviewQuests,canEditQuestGoal}=require('../domain/quests/quest_overview');
const {QuestProgressObserver}=require('../infrastructure/quests/quest_progress_observer');
const {contract}=require('./contract');
const {evaluateCandidate,RULE_VERSION}=require('../domain/fleet/fleet_metrics');
const expeditions=require('../domain/expeditions/expeditions');
const normalRoutes=require('../domain/routes/normal_routes');
const pageQueries=require('./page_queries');
const {RecommendationWorker}=require('../infrastructure/workers/recommendation_worker');
const {McpHttpServer,DEFAULT_HTTP_PORT}=require('../bridge/http_server');
const selectionFilters=require('../config/recommendation_filters');
const computationSettings=require('../config/computation_settings');
const experimentalSettings=require('../config/experimental_settings');
const {SUPPORTED:SUPPORTED_LANGUAGES,normalizeLocale}=require('../shared/i18n');
const performanceTrace=require('../shared/performance_trace');
const {PerformanceLogs}=require('../infrastructure/cache/performance_logs');
const {DiagnosticLogs}=require('../infrastructure/cache/diagnostic_logs');
const {atomicWriteSync}=require('../infrastructure/persistence/atomic_write');
const {inspectCache,maintainCache}=require('../infrastructure/cache/recommendation_cache');
const {BattleArchive}=require('../infrastructure/persistence/battle_archive');
const {describe}=require('../domain/combat/battle_validation');
const {selectionKey}=require('./land_base_combat_choice');
const {WorkbenchCombatCache,key:workbenchCombatKey,keys:workbenchCombatKeys}=require('./workbench_combat_cache');
const {COMPARISON,FINAL,finalForecast}=require('../domain/combat/forecast_samples');
const sortiePlanning=require('./sortie_planning');
const historyQueries=require('./history_queries');

function supportDetails(store,scheme,evaluation,goal){
  if(!evaluation?.support||!scheme)return {};
  const {forecastSupport}=require('../domain/expeditions/support_damage');
  return {supportForecast:forecastSupport(store,scheme,goal??evaluation.support.type,evaluation.support)};
}
function practiceDetails({forecast,training,ownFormation,experience}={}){
  return {ownFormation:forecast?.ownFormation??ownFormation,training:training??null,experience:experience??null,
    forecast:forecast??{status:'unknown',reason:'演习战况资料不足'}};
}

const JOB_RETENTION_MS=24*60*60*1000;
const TERMINAL=new Set(['succeeded','failed','cancelled','interrupted']);
const nowIso=()=>new Date().toISOString();
function reserveLandBaseEquipment(store,ids){
  if(ids===undefined||Array.isArray(ids)&&!ids.length)return store;
  if(!Array.isArray(ids)||ids.length>12||ids.some(id=>!Number.isSafeInteger(id)||id<=0||!store.info?.equips?.[id])||new Set(ids).size!==ids.length)
    throw error('INVALID_QUERY','基地航空队保留装备必须为不重复的持有实例');
  return {...store,planningUnavailableEquipmentIds:[...new Set([...(store.planningUnavailableEquipmentIds||[]),...ids])]};
}

function observedState(state,shipIds=[]) {
  try{
    const s=businessState(state);
    return {fleets:s.info.fleets.map((f,index)=>({fleet:index+1,shipIds:(f.api_ship||[]).filter(id=>id>0)})),
      ships:shipIds.map(id=>({instanceId:id,slots:s.info.ships[id]?.api_slot||null,
        expansionItemId:s.info.ships[id]?.api_slot_ex??null})),
      shipCount:Object.keys(s.info.ships).length,equipmentCount:Object.keys(s.info.equips).length};
  }catch(e){return {available:false,reason:e.message};}
}

function logFarming(logs,result,{area,target}){
  if(!result?.farmingDiagnostics)return result;
  const {farmingDiagnostics:counts,...recommendation}=result;
  logs?.sync('farming-combat',JSON.stringify({area,target,counts}));
  return recommendation;
}

class FleetAdvisorService {
  constructor({controller,getStore,storageDir,hostLocale,now=()=>Date.now(),createRecommendationWorker,prepareRecommendationWorker,releaseRecommendationWorker,waitForRecommendationWorkerExit,readQuests,isSaurySessionVerified=()=>true,eventTarget=globalThis.window,updateGate,observations,deferredStart=false}) {
    // Only an externally owned observation island can be attached without
    // starting the standalone progress store's asynchronous backup repair.
    if(deferredStart&&!observations)throw Error('延后启动需要已初始化的观察对象');
    const releaseInitialization=deferredStart&&updateGate?.isHeld&&!updateGate.closed?null:updateGate?.enter('initializing');
    try{
    this.controller=controller;this.getStore=getStore;this.now=now;this.storageDir=storageDir;this.updateGate=updateGate;
    if(controller instanceof Controller&&updateGate&&!controller.updateGate)controller.updateGate=updateGate;
    this.work=new Set();this.activated=false;this.ownsObservations=!observations;this.observations=observations;
    // Admission precedes any mutation or scheduling. Preserve synchronous APIs
    // and return rejected promises (not synchronous exceptions) to UI effects.
    const guard=(kind,names,asynchronous=false)=>{
      for(const name of names){
        const operation=this[name].bind(this);
        const run=(...args)=>this.trackUpdateWork(()=>operation(...args),kind);
        this[name]=asynchronous?async(...args)=>run(...args):run;
      }
    };
    guard('settings',['setLanguage','setSauryUiEnabled','setExperimentalSettings','setRecommendationFilters','setMcpEnabled','setHttpPort']);
    guard('background_read',['queryQuests']);
    guard('cache',['getBattleHistory','getBattleRecord','importBattleHistory'],true);
    guard('execution',['stop','cancelJob']);
    guard('observation_write',['observeQuestProgress','observeSauryHistory']);
    guard('cache',['getComputationStatus','maintainDiskCache','setComputationSettings','resetRecommendationSettings','clearRecommendationCache'],true);
    guard('recommendation',['recommendExpeditionFleet','recommendNormalFleet','recommendPracticeFleet','recommendNormalEquipment','recommendExpeditionEquipment'],true);
    guard('forecast',['compareWorkbenchRoutes','assessWorkbenchCombat','selectWorkbenchLandBaseCombat','selectWorkbenchLandBaseBatch','assessPracticeCombat',
      'recommendNormalWithCombat','simulateNormalCombat','recommendLandBases','simulatePracticeCombat','recommendPracticeOpponent'],true);
    guard('worker_exit',['cancelStaleWorkbenchRecommendation'],true);
    guard('execution',['run'],true);
    guard('mcp',['startMcpServer','stopMcpServer'],true);
    this.isSaurySessionVerified=isSaurySessionVerified;
    this.workbenchCombatCache=new WorkbenchCombatCache();
    this.readQuests=readQuests;
    this.snapshots=new Snapshots(getStore,now);
    this.computationSettings=computationSettings.normalizePreferences();
    const getLimitBytes=()=>this.computationSettings.cacheLimitMiB*1024**2;
    const canLog=()=>this.activated&&!this.disposed;
    this.diagnosticLogs=new DiagnosticLogs(path.join(storageDir,'recommendation-cache'),{getLimitBytes,now,updateGate,canLog});
    if(observations){
      for(const name of ['questProgress','questProgressObserver','sauryHistory','sortieReturnObserver']){
        if(!observations[name])throw Error('缺少观察对象：'+name);
        this[name]=observations[name];
      }
    }else{
      this.sortieReturnObserver=new (sortieReturn.SortieReturnObserver)({now});
      try{this.sortieReturnObserver.observe(null,getStore());}catch(_){/* Store may not be ready at startup. */}
      this.sortieEventTarget=eventTarget;
      this.onSortieResponse=event=>{try{
        this.sortieReturnObserver.observe(event.detail,getStore());
        if(this.sortieReturnObserver.active)this.cancelNormalPrecompute();
      }catch(_){}};
      this.onSortieSessionStart=()=>{this.cancelNormalPrecompute();this.sortieReturnObserver.reset();};
      this.onQuestRequest=event=>{try{const api=String(event.detail?.path||'').split('?')[0];
        if(api==='/kcsapi/api_req_map/start')this.cancelNormalPrecompute();
        if(['/kcsapi/api_req_kousyou/destroyitem2','/kcsapi/api_req_kaisou/powerup','/kcsapi/api_req_hensei/change',
          '/kcsapi/api_req_kaisou/slotset','/kcsapi/api_req_kaisou/unsetslot_all','/kcsapi/api_req_kaisou/slot_deprive'].includes(api)&&this.isSaurySessionVerified())
          this.questProgressObserver.observeRequest(event.detail,getStore());}catch(_){}};
      this.questProgress=new QuestProgress(storageDir,{now,updateGate,getCacheLimit:getLimitBytes});
      this.questProgressObserver=new QuestProgressObserver({progress:this.questProgress,now,onChange:()=>this.emit({type:'questProgress'})});
      this.sauryHistory=new (require('../infrastructure/persistence/saury_history').SauryHistory)(storageDir,{now,getCacheLimit:getLimitBytes,onChange:()=>this.emit({type:'sauryHistory'})});
    }
    this.performanceLogs=new PerformanceLogs(path.join(storageDir,'recommendation-cache'),
      {getLimitBytes,updateGate,isEnabled:()=>canLog()&&this.experimentalSettings?.performanceDebug===true});
    this.recommendations=new RecommendationWorker({createWorker:createRecommendationWorker,cacheDir:path.join(storageDir,'recommendation-cache'),
      prepareWorker:prepareRecommendationWorker,releaseWorker:releaseRecommendationWorker,waitForRelease:waitForRecommendationWorkerExit,updateGate,
      getSettings:()=>this.computationSettings,
      getDiagnostics:()=>this.experimentalSettings?.performanceDebug?{level:'modules'}:performanceTrace.options(),
      onProfile:report=>this.experimentalSettings?.performanceDebug?this.performanceLogs.write(report):undefined});
    this.jobs=new Map();
    this.recommendationPages=new Set();this.precomputed=new Set();
    this.listeners=new Set();this.epoch=crypto.randomUUID();this.activeJobId=null;this.bridge=null;this.disposed=false;
    this.stateFile=path.join(storageDir,'mcp-state.json');
    this.mcpEnabled=false;this.persistenceReady=false;this.httpPort=DEFAULT_HTTP_PORT;
    this.experimentalSettings=experimentalSettings.normalize();
    this.sauryUiEnabled=false;
    this.recommendationFilters=selectionFilters.normalize();
    // poi exposes its selected language as window.language. Persist the first
    // detected supported preference so future host changes do not overwrite a
    // choice already made in this plugin.
    this.language=normalizeLocale(hostLocale);
    this.cacheReady=Promise.resolve();this.bridgePending=Promise.resolve();
    this.load();
    if(!deferredStart)this.activate();
    this.sortieEventTarget?.addEventListener?.('game.response',this.onSortieResponse);
    this.sortieEventTarget?.addEventListener?.('game.request',this.onQuestRequest);
    this.sortieEventTarget?.addEventListener?.('game.start',this.onSortieSessionStart);
    }finally{releaseInitialization?.();}
  }
  activate(){
    if(this.disposed)throw error('PLUGIN_OFFLINE','插件已卸载');
    if(this.activated)return this.cacheReady;
    const release=this.updateGate?.enter('initializing');
    try{
      this.activated=true;
      try{
        fs.mkdirSync(this.storageDir,{recursive:true,mode:0o700});this.persistenceReady=true;
        for(const job of this.jobs.values())if(!job.diagnosticLog&&(job.diagnostics||job.error?.diagnostics)){
          this.saveJobDiagnostics(job);if(job.diagnosticLog)this.needsPersist=true;
        }
        if(this.needsPersist||!fs.existsSync(this.stateFile))this.persist();
      }catch(e){
        this.mcpEnabled=false;this.persistenceReady=false;this.storageError=e.message;
        this.observations?.setBattleMonitoring?.(false);
      }
      // Reconcile older cache files with the shared budget after loading settings.
      this.cacheReady=this.recommendations.maintain(()=>this.maintainDiskCache()).catch(e=>({error:e.message}));
      if(this.recommendationPages.size)this.scheduleRecommendationWarmup();
      return this.cacheReady;
    }finally{release?.();}
  }
  trackUpdateWork(operation,kind){
    if(this.disposed)throw error('PLUGIN_OFFLINE','插件已卸载');
    if(!this.activated)throw error('BUSY','插件尚未激活');
    return trackWork(this.updateGate,operation,kind,this.work);
  }
  // Only the host can authorize maintenance. Keep independent ownership checks
  // even when all normal admissions have drained (e.g. a failed worker exit).
  updateBlocker(){
    const gate=this.updateGate,controller=this.controller,worker=this.recommendations;
    if(!gate||gate.closed||this.disposed||controller.disposed)return 'offline';
    if(this.activeJobId||controller.running||controller.pending?.size||controller.cleanupFailure)return 'execution';
    if(worker.cleanupFailure||worker.warmFailure||worker.closed)return 'worker_exit';
    if(gate.active)return gate.reason||'plugin_busy';
    if(this.recommendationWarmScheduled||worker.warming)return 'warmup';
    if(worker.queued||worker.active)return 'recommendation';
    return this.work.size||!worker.isIdle()?'plugin_busy':null;
  }
  isUpdateIdle(){return this.updateBlocker()===null;}
  load() {
    if(!fs.existsSync(this.stateFile))return;
    let changed=false;
    try{
      const saved=JSON.parse(fs.readFileSync(this.stateFile,'utf8'));
      this.recommendationFilters=selectionFilters.normalize(saved.recommendationFilters);
      this.computationSettings=computationSettings.normalizePreferences(saved.computationSettings);
      this.experimentalSettings=experimentalSettings.normalize(saved.experimentalSettings);
      // Older versions persisted the default-on state even without a user choice.
      this.sauryUiEnabled=saved.sauryUiOptIn===true;
      if(SUPPORTED_LANGUAGES.includes(saved.language))this.language=saved.language;
      else changed=true; // Persist the host language once for legacy settings.
      this.mcpEnabled=saved.mcpEnabled===true;
      if(Number.isInteger(saved.httpPort)&&saved.httpPort>=1&&saved.httpPort<=65535)this.httpPort=saved.httpPort;
      for(const job of saved.jobs||[]){
        if(TERMINAL.has(job.state)&&this.now()-Date.parse(job.createdAt)>JOB_RETENTION_MS){changed=true;continue;}
        if(!TERMINAL.has(job.state)){
          job.state='interrupted';job.verified=false;job.partialApplied='unknown';
          job.error={code:'INTERRUPTED',message:'插件重载或进程退出，先核对当前账号状态'};
          job.updatedAt=nowIso();
          changed=true;
        }
        if(job.diagnosticLog){
          const log=this.diagnosticLogs.readJob(job.diagnosticLog);
          if(log?.records)job.diagnostics=log.records;
          if(log?.errorDiagnostics&&job.error)job.error.diagnostics=log.errorDiagnostics;
        }
        this.jobs.set(job.jobId,job);
      }
    }catch(_){
      // Corrupt persistence must never silently grant execution permission.
      this.mcpEnabled=false;this.experimentalSettings=experimentalSettings.normalize();this.jobs.clear();
      return;
    }
    // Valid unchanged state need not be rewritten every time poi reloads.
    // Write failures must not be mistaken for corrupt JSON.
    this.needsPersist=changed;
  }
  persist() {
    if(!this.persistenceReady)return;
    if(this.updateGate?.isHeld||this.updateGate?.closed)throw error('BUSY','更新维护进行中');
    for(const [id,job] of this.jobs){
      if(TERMINAL.has(job.state)&&this.now()-Date.parse(job.createdAt)>JOB_RETENTION_MS){
        this.jobs.delete(id);
      }
    }
    const record={mcpEnabled:this.mcpEnabled,httpPort:this.httpPort,language:this.language,recommendationFilters:this.recommendationFilters,
      computationSettings:this.computationSettings,experimentalSettings:this.experimentalSettings,sauryUiOptIn:this.sauryUiEnabled,jobs:[...this.jobs.values()].map(job=>{
        if(!job.diagnosticLog)return job;
        const {diagnostics,...rest}=job;
        if(rest.error?.diagnostics){const {diagnostics:ignored,...error}=rest.error;rest.error=error;}
        return rest;
      })};
    atomicWriteSync(this.stateFile,JSON.stringify(record,null,2));
  }
  saveJobState(job){
    try{this.persist();return this.persistenceReady;}
    catch(e){
      this.persistenceReady=false;this.mcpEnabled=false;this.storageError=e.message;
      this.observations?.setBattleMonitoring?.(false);
      job.persistenceError=e.message;
      return false;
    }
  }
  saveJobDiagnostics(job){
    if(!job.diagnostics?.length&&!job.error?.diagnostics)return;
    const name=this.diagnosticLogs.write('job',{version:1,records:job.diagnostics||[],
      ...(job.error?.diagnostics?{errorDiagnostics:job.error.diagnostics}:{})});
    if(name)job.diagnosticLog=name;
  }
  subscribe(listener){this.listeners.add(listener);return()=>this.listeners.delete(listener);}
  getSortieReturn(){return {revision:this.sortieReturnObserver.revision,at:this.sortieReturnObserver.returnAt};}
  setRecommendationPageActive(kind,active){
    if(this.disposed||!['normal','expedition','practice'].includes(kind))return;
    if(active)this.recommendationPages.add(kind);else this.recommendationPages.delete(kind);
    if(kind==='normal'&&!active)this.cancelNormalPrecompute();
    this.scheduleRecommendationWarmup();
  }
  async precomputeShared(isCurrent){
    // Shared facts have no scene or route inputs. Check sortie and plugin
    // activity locally, without polling the game frame or delaying on menus.
    if(!this.activated||this.disposed||!this.recommendationPages.has('normal')||
      !this.computationSettings.calculationCache||this.sortieReturnObserver.active||
      this.sortieReturnObserver.settling()||!isCurrent()||!this.isUpdateIdle())return false;
    if(this.observations?.readStore?.()?.sortie?.sortieStatus?.some(Boolean))return false;
    const state=this.getStore();
    if(!state?.info?.basic?.api_member_id||state.sortie?.sortieStatus?.some(Boolean))return false;
    // Private copies never evict callers' public snapshots.
    const data=snapshotModule.businessState(state);
    const {equips,key:inventory}=sharedInventory(data);
    const key=crypto.createHash('sha256').update(JSON.stringify([inventory,data.const,data.selectorTables])).digest('hex');
    if(this.precomputed.has(key))return true;
    const input=JSON.parse(JSON.stringify({info:{ships:data.info.ships,equips},const:data.const,selectorTables:data.selectorTables}));
    const worker=this.recommendations;
    try{
      if(!await worker.precomputeShared(input,isCurrent))return false;
      if(this.precomputed.size>=64)this.precomputed.delete(this.precomputed.values().next().value);
      this.precomputed.add(key);
      return true;
    }catch(error){
      if(error.code==='RECOMMENDATION_CANCELLED')return false;
      throw error;
    }
  }
  cancelNormalPrecompute(){this.recommendations.stopPrecompute();}
  scheduleRecommendationWarmup(){
    // Admit before posting the microtask: maintenance cannot slip between a
    // tab switch and the start (or release) of its shared empty process.
    if(!this.activated||this.disposed||this.recommendationWarmScheduled)return;
    try{
      this.trackUpdateWork(()=>{
        this.recommendationWarmScheduled=true;
        return Promise.resolve().then(()=>{
          this.recommendationWarmScheduled=false;
          if(!this.disposed)return this.recommendations.setWarmEnabled(this.recommendationPages.size>0);
        });
      },'warmup').catch(()=>{});
    }catch(_){/* Maintenance: keep only the page intent for activation. */}
  }
  getRecommendationFilters(){return selectionFilters.normalize(this.recommendationFilters);}
  getComputationSettings(){return computationSettings.normalizePreferences(this.computationSettings);}
  getExperimentalSettings(){return experimentalSettings.normalize(this.experimentalSettings);}
  getSauryUiEnabled(){return this.sauryUiEnabled;}
  setSauryUiEnabled(value){
    if(!this.persistenceReady)throw error('PERSISTENCE_UNAVAILABLE','设置不可写');
    if(typeof value!=='boolean')throw error('INVALID_QUERY','秋刀鱼活动显示设置无效');
    const previous=this.sauryUiEnabled;this.sauryUiEnabled=value;
    try{this.persist();}catch(e){this.sauryUiEnabled=previous;throw error('PERSISTENCE_UNAVAILABLE','秋刀鱼活动设置保存失败：'+e.message);}
    this.emit({type:'sauryUiEnabled',value});return value;
  }
  getSauryHistory(area){return this.isSaurySessionVerified()?this.sauryHistory.view(this.getStore(),area):{points:[],total:0,pending:true};}
  querySauryHistory({area}){
    if(!this.getSauryUiEnabled())return {area,status:'disabled'};
    if(!require('../domain/routes/saury').nodes[area])throw error('INVALID_QUERY','所选海域没有已收录的秋刀鱼渔点');
    const {points,total,field,pending,error:failed}=this.getSauryHistory(area);
    if(pending||failed)return {area,status:'not_ready'};
    return {area,status:'ready',points,total,field};
  }
  observeSauryHistory(detail){this.sauryHistory.observe(detail,this.getStore());}
  getLanguage(){return this.language;}
  setLanguage(value){
    if(!this.persistenceReady)throw error('PERSISTENCE_UNAVAILABLE','设置不可写');
    if(!SUPPORTED_LANGUAGES.includes(value))throw error('INVALID_QUERY','语言设置无效');
    const previous=this.language;this.language=value;
    try{this.persist();}catch(e){this.language=previous;throw error('PERSISTENCE_UNAVAILABLE','语言设置保存失败：'+e.message);}
    this.emit({type:'language',language:value});
    return value;
  }
  recordWorkbenchTiming(stages){
    if(!this.experimentalSettings?.performanceDebug||!Array.isArray(stages))return;
    const allowed=new Set(['workbench.search','workbench.routeSort','workbench.finalBase','route.inspect','route.base','route.combat']);
    const safe=stages.filter(row=>allowed.has(row?.name)&&Number.isFinite(row?.ms)&&row.ms>=0)
      .slice(0,128).map(row=>({name:row.name,ms:row.ms}));
    if(safe.length)void this.performanceLogs.write({method:'recommendNormalFleet',level:'stages',stages:safe}).catch(()=>{});
  }
  setExperimentalSettings(value){
    if(!this.persistenceReady)throw error('PERSISTENCE_UNAVAILABLE','设置不可写');
    try{experimentalSettings.validate(value);}catch(e){throw error('INVALID_QUERY',e.message);}
    const previous=this.experimentalSettings;
    this.experimentalSettings=experimentalSettings.normalize({...previous,...value});
    try{this.persist();}catch(e){this.experimentalSettings=previous;throw error('PERSISTENCE_UNAVAILABLE','实验功能设置保存失败：'+e.message);}
    if(previous.battleHistory!==this.experimentalSettings.battleHistory){
      this.observations?.setHistoryRecording?.(this.experimentalSettings.battleHistory);
      this.observations?.resetBattleHistory?.();
      this.emit({type:'battleHistory'});
    }
    this.emit({type:'experimentalSettings'});
    // Disabling revokes queued work too. A request already sent to the game
    // cannot be undone; cancellation stops the subsequent steps.
    if(!this.experimentalSettings.automaticOperations&&this.activeJobId)this.cancelJob({jobId:this.activeJobId});
    return this.getExperimentalSettings();
  }
  assertAutomaticOperations(){
    if(!this.experimentalSettings.automaticOperations)
      throw error('AUTOMATIC_OPERATIONS_DISABLED','自动操作已关闭；请在设置的“实验功能”中开启“自动操作”');
  }
  // During a schema upgrade the history observer appears only at commit.
  // Never create a second live consumer while the service is being previewed.
  rememberBattlePrediction(input){
    const session=this.observations,history=session?.battleHistory;
    if(!this.experimentalSettings.battleHistory||!history||this.disposed||!this.activated||this.updateGate?.isHeld||session.failure)return false;
    try{
      const store=session.readStore();
      if(!session.raw.matchesAccount||!session.verified(store)||!accountKey(store)||accountKey(input.store)!==accountKey(store))return false;
      return !!history.bind(store)&&history.prediction.remember(input);
    }catch(_){history.prediction.resetSession();return false;}
  }
  invalidateBattlePrediction(fleet){
    if(this.experimentalSettings.battleHistory&&!this.disposed&&this.activated&&!this.updateGate?.isHeld)this.observations?.battleHistory?.prediction.invalidate(fleet);
  }
  battleContext(){
    if(!this.experimentalSettings.battleHistory)return null;
    const session=this.observations,history=session?.battleHistory,identity=session?.identity?.();
    if(!history||!identity||!session.raw.matchesAccount)return null;
    const key=history.bind(session.readStore()),generation=session.generation,revision=history.generation;
    if(!key)return null;
    const current=()=>!this.disposed&&this.experimentalSettings.battleHistory&&session.generation===generation&&history.generation===revision&&
      session.raw.sessionKey===identity&&session.verified(session.readStore())&&accountKey(session.readStore())===key;
    return {history,key,current,verified:()=>current()&&session.identity()===identity};
  }
  getBattleWarning(){
    if(!this.experimentalSettings.battleHistory)return null;
    const archive=this.observations?.battleHistory?.archive;
    if(!archive?.error)return null;
    return ['LIMIT','ENOSPC'].includes(archive.errorCode)?'full':'failed';
  }
  async getBattleHistory(query){
    const context=this.battleContext();
    if(!context)return {pending:true};
    const {history,key}=context,{archive}=history;
    const page=await archive.page(key,query);
    if(!context.verified())return {pending:true};
    return {...page,pending:false,importing:!!history.importing,error:archive.error,
      full:this.getBattleWarning()==='full'};
  }
  async queryBattleHistory(args){
    if(!this.experimentalSettings.battleHistory)return {status:'disabled'};
    if(args.from>=args.to)throw error('INVALID_QUERY','from must precede to');
    const page=await this.getBattleHistory(args);
    return historyQueries.battlePage(page,args);
  }
  async getBattleRecord(id){
    const context=this.battleContext();if(!context)return null;
    const row=await context.history.archive.get(context.key,id);
    return row&&context.verified()?describe(row):null;
  }
  async importBattleHistory(options){
    if(options?.confirmed!==true)throw error('INVALID_QUERY','请先确认战报归属');
    const context=this.battleContext(),base=globalThis.window?.APPDATA_PATH;
    if(!context||!base||!path.isAbsolute(base))return {error:true};
    const result=await context.history.import(path.join(base,'battle-detail'),context.key,context.current);
    return context.verified()?result:{error:true};
  }
  isComputationBusy(){return this.recommendations.queued>0||!!this.observations?.battleHistory?.importing;}
  async getComputationStatus(){
    await this.cacheReady;
    const cache=await inspectCache(this.recommendations.cacheDir);
    cache.battles=await (this.observations?.battleHistory?.archive??new BattleArchive(this.storageDir)).inspect();
    if(this.performanceLogs.lastError)cache.logs={...cache.logs,writeError:this.performanceLogs.lastError};
    const progress=await this.questProgress.inspectCache();
    const gameData={files:progress.files,bytes:progress.bytes,
      ...(progress.error?{error:progress.error}:{}),...(progress.writeError?{writeError:progress.writeError}:{})};
    return {settings:this.getComputationSettings(),...computationSettings.resources(this.computationSettings),
      busy:this.isComputationBusy(),cache:{...cache,gameData}};
  }
  getQuestGoalProgress(task,goal){return this.questProgress.get(this.getStore(),task,goal);}
  async queryQuests(args={}){
    const session=this.observations,identity=session?.identity?.();
    const read=typeof this.readQuests==='function'?await this.readQuests():{status:'unavailable'};
    if(identity&&session.identity()!==identity)return questQueries.queryQuests({status:'unavailable'});
    const state=identity&&this.getStore();
    const verified=identity&&session.verified(state)&&accountKey(state);
    return questQueries.queryQuests(read,args,this.now(),{state:verified?state:{},progress:verified?this.questProgress:null});
  }
  evaluateQuestFleet({snapshotId,questCodes,...args}){
    const {store}=this.snapshots.get(snapshotId),scheme=pageQueries.readScheme(store,args);
    return {snapshotId,scheme,...questQueries.evaluateQuestFleet(store,scheme,questCodes)};
  }
  getQuestGoalProgressForTasks(tasks,corrected){return this.questProgress.getMany(this.getStore(),tasks,corrected);}
  // Snapshot just this task. Re-resolve inside the write queue so a stale
  // dialog cannot overwrite a new session or another task with the same ID.
  beginQuestProgressEdit(displayed,view){
    const session=this.observations,identity=session?.identity?.(),account=accountKey(view);
    const rows=displayed.goals.filter(goal=>canEditQuestGoal(displayed,goal));
    if(!identity||!account||!rows.length||new Set(rows.map(row=>row.key)).size!==rows.length)return null;
    const {id,gameTitle}=displayed,code=displayed.code||displayed.progressCode;
    const start=this.now(),period=cycle(displayed.period,start);
    const resolve=()=>{
      if(this.disposed||!this.activated||this.updateGate?.isHeld||this.activeJobId||this.controller.running||session.identity()!==identity)return null;
      const store=this.getStore(),now=this.now();
      if(accountKey(store)!==account||!session.quest.hasFreshComplete(store))return null;
      const task=listOverviewQuests({state:store,now}).tasks.find(row=>row.id===id);
      if(!task||task.gameTitle!==gameTitle||(task.code||task.progressCode)!==code||cycle(task.period,now)!==period)return null;
      const goals=task.goals.filter(goal=>canEditQuestGoal(task,goal));
      if(goals.length!==rows.length||rows.some(row=>!goals.some(g=>g.key===row.key&&g.count===row.count)))return null;
      return {store,task};
    };
    const current=resolve();if(!current)return null;
    const counts=this.questProgress.getMany(current.store,[current.task]);
    const expected=new Map(rows.map(goal=>[goal.key,counts.get(`${id}:${goal.key}`)]));
    const save=async changes=>this.trackUpdateWork(async()=>{
      if(!(changes instanceof Map)||!changes.size)return false;
      const updates=[];
      for(const [key,value] of changes){
        if(!expected.has(key))return false;
        updates.push({key,value,expected:expected.get(key)});
      }
      const saved=await this.questProgress.correct(resolve,updates,start);
      if(saved&&!this.disposed)this.emit({type:'questProgress'});
      return saved;
    },'ui');
    return {counts,save};
  }
  getQuestProgressError(){return this.questProgress.error||this.questProgress.lastError;}
  reconcileQuestProgress(rows){
    try{
      return this.trackUpdateWork(async()=>{
        try{await this.questProgress.reconcile(this.getStore(),rows);}catch(_){/* Exposed by getQuestProgressError. */}
        if(!this.disposed)this.emit({type:'questProgress'});
      },'observation_write');
    }catch(_){/* A stale sync callback must not enqueue work during maintenance. */}
  }
  observeQuestProgress(detail){this.questProgressObserver.observe(detail,this.getStore());}
  async maintainDiskCache(){
    const options={limitMiB:this.computationSettings.cacheLimitMiB};
    const first=await maintainCache(this.recommendations.cacheDir,options);
    // Observed quest and fishing records cannot be reconstructed from the
    // game. Automatic budget maintenance must never clear them.
    return first.overLimit?{...first,error:'保留游戏记录后，缓存总占用仍超过上限'}:first;
  }
  async setComputationSettings(value){
    if(!this.persistenceReady)throw error('PERSISTENCE_UNAVAILABLE','设置不可写');
    try{computationSettings.validatePreferences(value);}catch(e){throw error('INVALID_QUERY',e.message);}
    const previous=this.computationSettings;
    this.computationSettings=computationSettings.normalizePreferences({...previous,...value});
    try{this.persist();}catch(e){this.computationSettings=previous;throw error('PERSISTENCE_UNAVAILABLE','计算资源设置保存失败：'+e.message);}
    this.emit({type:'computationSettings'});
    // Changing concurrency never changes candidate limits or invalidates drafts.
    let maintenance={removed:0,failed:0};
    if(previous.cacheLimitMiB!==this.computationSettings.cacheLimitMiB)try{
      maintenance=await this.recommendations.maintain(()=>this.maintainDiskCache());
    }catch(e){maintenance={error:e.message};}
    return {...await this.getComputationStatus(),maintenance};
  }
  async resetRecommendationSettings(){
    if(!this.persistenceReady)throw error('PERSISTENCE_UNAVAILABLE','设置不可写');
    const filters=this.recommendationFilters,computation=this.computationSettings;
    this.recommendationFilters=selectionFilters.normalize();
    this.computationSettings=computationSettings.normalizePreferences();
    try{this.persist();}catch(e){
      this.recommendationFilters=filters;this.computationSettings=computation;
      throw error('PERSISTENCE_UNAVAILABLE','默认设置保存失败：'+e.message);
    }
    this.emit({type:'recommendationSettings'});this.emit({type:'computationSettings'});
    let maintenance={removed:0,failed:0};
    if(computation.cacheLimitMiB!==this.computationSettings.cacheLimitMiB)try{
      maintenance=await this.recommendations.maintain(()=>this.maintainDiskCache());
    }catch(e){maintenance={error:e.message};}
    return {filters:this.getRecommendationFilters(),computation:{...await this.getComputationStatus(),maintenance}};
  }
  async clearRecommendationCache(kind,options){
    if(!['results','calculations','gameData','battles','logs','all'].includes(kind))throw error('INVALID_QUERY','无效的缓存类别');
    const clearHistory=kind==='battles'||kind==='all';
    if(clearHistory&&options?.confirmed!==true)throw error('INVALID_QUERY','请确认永久清除本机所有账号的战斗记录');
    const maintenance=await this.recommendations.maintain(async()=>{
      if(['results','calculations','all'].includes(kind)){
        this.workbenchCombatCache?.clear();
        if(kind!=='results')this.precomputed.clear();
        this.emit({type:'recommendationCacheCleared'});
      }
      const operations=[];
      if(clearHistory)operations.push(async()=>{
        try{return await (this.observations?.battleHistory??new BattleArchive(this.storageDir)).clear();}
        finally{this.emit({type:'battleHistory'});}
      });
      if(kind!=='gameData'&&kind!=='battles')operations.push(()=>maintainCache(this.recommendations.cacheDir,{clear:kind}));
      if(kind==='gameData'||kind==='all')operations.push(()=>this.questProgress.clearCache());
      const result={removed:0,failed:0};
      // Failure in one category must not prevent the other from being cleared.
      for(const operation of operations)try{
        const next=await operation();result.removed+=next.removed;result.failed+=next.failed;
      }catch(e){result.failed++;result.error=e.message;}
      if((kind==='logs'||kind==='all')&&!result.failed){
        this.performanceLogs.lastError=null;
        for(const job of this.jobs.values()){
          delete job.diagnosticLog;delete job.diagnostics;
          if(job.error)delete job.error.diagnostics;
        }
        try{this.persist();}catch(e){result.failed++;result.error=e.message;}
      }
      if(kind==='gameData'||kind==='all'){this.observations?.resetMapUnlocks?.();this.sauryHistory.resetSession();this.emit({type:'questProgress'});this.emit({type:'sauryHistory'});}
      return result;
    });
    return {...await this.getComputationStatus(),maintenance};
  }
  setRecommendationFilters(value){
    if(!this.persistenceReady)throw error('PERSISTENCE_UNAVAILABLE','设置不可写');
    for(const [kind,group]of Object.entries(value||{})){
      if(!selectionFilters.DEFAULTS[kind]||!group||typeof group!=='object')throw error('INVALID_QUERY','无效的推荐设置');
      for(const [key,v]of Object.entries(group)){
        if(!(key in selectionFilters.DEFAULTS[kind])&&key!=='allowEquipmentBorrowing'&&!(kind==='expedition'&&key==='excludeFirstFleet')||(key==='minLevel'?(!Number.isInteger(v)||v<0||v>999):typeof v!=='boolean'))
          throw error('INVALID_QUERY','无效的排除选项：'+key);
      }
    }
    const previous=this.recommendationFilters;
    this.recommendationFilters=selectionFilters.normalize(Object.fromEntries(Object.keys(selectionFilters.DEFAULTS).map(k=>{
      const update=value?.[k]||{},legacy=update.allowEquipmentBorrowing;
      const mapped={...(typeof legacy==='boolean'?{borrowIdleShips:legacy,borrowFleetShips:legacy}:{}),
        ...(k==='expedition'&&typeof update.excludeFirstFleet==='boolean'&&typeof update.excludeFleetShips!=='boolean'?{excludeFleetShips:update.excludeFirstFleet}:{})};
      return [k,{...previous[k],...mapped,...update}];
    })));
    try{this.persist();}catch(e){this.recommendationFilters=previous;throw error('PERSISTENCE_UNAVAILABLE','推荐设置保存失败：'+e.message);}
    this.emit({type:'recommendationSettings'});return this.getRecommendationFilters();
  }
  emit(event){for(const listener of this.listeners)try{listener(event);}catch(_){}}
  progress(event){
    this.emit(event);
    const job=this.jobs.get(this.activeJobId);if(!job)return;
    job.progress=event;job.updatedAt=nowIso();
    job.events.push({time:job.updatedAt,...event});if(job.events.length>100)job.events.shift();
  }
  recordDiagnostic(event){
    const job=this.jobs.get(this.activeJobId);if(!job)return;
    // Diagnostics stay in the local job record and never trigger UI updates.
    const records=job.diagnostics||(job.diagnostics=[]);
    records.push({time:nowIso(),...event});if(records.length>200)records.shift();
  }
  // Single master switch: enabled exposes the read-only MCP tools through
  // the bridge; disabled stops the bridge entirely.
  setMcpEnabled(value){
    if(value===true&&!this.persistenceReady)throw error('PERSISTENCE_UNAVAILABLE','任务记录不可写，不能开启 MCP 接入');
    const previous=this.mcpEnabled;
    this.mcpEnabled=value===true;
    try{this.persist();}catch(e){this.mcpEnabled=previous;this.persistenceReady=false;this.storageError=e.message;
      throw error('PERSISTENCE_UNAVAILABLE','任务记录不可写，不能更改 MCP 接入');}
    this.observations?.setBattleMonitoring?.(this.mcpEnabled);
    return this.mcpEnabled; // async bridge flip is driven by the panel wrapper
  }
  // Panel polling needs live job/bridge state, not a game data readiness check.
  getPanelStatus(){
    return {mcpEnabled:this.mcpEnabled,activeJobId:this.activeJobId,
      experimentalSettings:this.getExperimentalSettings(),
      mcpHttp:{port:this.bridge?.httpPort||null,wanted:this.httpPort,
        address:this.bridge?.httpAddress||null,active:!!this.bridge,error:this.bridgeError||null}};
  }
  getStatus(){
    let dataReady=true,reason=null;try{businessState(this.getStore());}catch(e){dataReady=false;reason=e.message;}
    return {contractVersion:'2',sessionEpoch:this.epoch,dataReady,dataReason:reason,
      ...this.getPanelStatus(),recommendationFilters:this.getRecommendationFilters(),
      bridgeReady:!!this.bridge,instanceId:this.bridge?.instanceId||null,
      capabilities:{snapshot:true,preview:false,execute:false,structuralEvaluation:true,numericEvaluation:true,
        numericMetrics:['airPower','lineOfSight','speed','openingASW'],route:true,eventRoutes:false,
        normalRouteBranches:true,normalRouteAirControl:true,
        normalCombat:true,practiceCombat:true,questFleetEvaluation:true,landBaseRecommendation:true,
        battleHistory:!!this.experimentalSettings.battleHistory,sauryHistory:this.getSauryUiEnabled(),
        normalFleetRecommendation:true,expeditionFleetRecommendation:true,practiceOpponents:true,practiceFleetRecommendation:true,
        currentFleets:true,battleEvents:!!this.observations?.battleEvents,gamePresets:true,shipMechanisms:true,normalMapDetails:true,
        normalEquipmentRecommendation:true,expeditionEquipmentRecommendation:true,manualConstraints:true},
      recognition:'current-plugin-runtime',bridgeError:this.bridgeError||this.storageError||null};
  }
  // (Re)creates the loopback bridge with the current httpPort. Owned here so
  // a panel port change takes effect without reloading the plugin.
  startMcpServer(){return this.changeMcpServer(true);}
  stopMcpServer(){return this.changeMcpServer(false);}
  changeMcpServer(start){
    // Serialize port changes and toggles, including the interval in which a
    // listener has started binding but is not yet published as this.bridge.
    this.bridgeWanted=start;
    const operation=this.bridgePending.then(async()=>{
      if(this.disposed)throw error('PLUGIN_OFFLINE','插件已卸载');
      if(this.bridge){await this.bridge.close();this.bridge=null;}
      this.bridgeError=null;
      if(!start)return;
      if(this.disposed)throw error('PLUGIN_OFFLINE','插件已卸载');
      const bridge=new McpHttpServer(this,{httpPort:this.httpPort});
      try{await bridge.start();}
      catch(e){this.bridgeError=e.message;throw e;}
      if(this.disposed){await bridge.dispose();throw error('PLUGIN_OFFLINE','插件已卸载');}
      this.bridge=bridge;this.emit({type:'bridge',port:bridge.httpPort});
      return {instanceId:bridge.instanceId,httpAddress:bridge.httpAddress,httpError:bridge.httpError};
    });
    this.bridgePending=operation.catch(()=>{});return operation;
  }
  setHttpPort(port){
    if(!Number.isInteger(port)||port<1||port>65535)throw error('INVALID_QUERY','端口必须是 1-65535 的整数');
    if(port===this.httpPort)return Promise.resolve(this.getPanelStatus().mcpHttp);
    const previous=this.httpPort;this.httpPort=port;
    try{this.persist();}catch(e){this.httpPort=previous;this.persistenceReady=false;this.storageError=e.message;
      throw error('PERSISTENCE_UNAVAILABLE','端口设置不可写');}
    // Editable while disabled too: when the bridge is down (MCP off) the port
    // only persists; it takes effect on the next enable.
    if(!this.bridgeWanted&&!this.bridge)return Promise.resolve(this.getPanelStatus().mcpHttp);
    return this.startMcpServer().then(()=>this.getPanelStatus().mcpHttp);
  }
  getContract(){return contract();}
  queryBattleEvents(args){
    const session=this.observations;
    if(this.mcpEnabled&&!this.disposed&&session?.battleEvents&&session.identity())return session.battleEvents.query(args);
    return {status:this.mcpEnabled?'not_ready':'disabled',items:[],nextCursor:null,hasMore:false,gap:null,truncated:false,observationErrors:null};
  }
  queryFleets({snapshotId}){return {snapshotId,...pageQueries.fleets(this.snapshots.get(snapshotId).store,this.now())};}
  queryFleetPresets({snapshotId}){return {snapshotId,...pageQueries.presets(this.snapshots.get(snapshotId).store)};}
  queryFleetStatus(args){
    const {snapshotId}=args,store=this.snapshots.get(snapshotId).store;
    const scheme=args.scheme;
    if(scheme&&args.fleet!==undefined&&args.fleet!==scheme.fleet)throw error('INVALID_QUERY','fleet must match scheme.fleet');
    return {snapshotId,...pageQueries.fleetStatus(store,{...args,scheme},this.now())};
  }
  queryEquipmentOptions(args){return {snapshotId:args.snapshotId,...pageQueries.equipmentOptions(this.snapshots.get(args.snapshotId).store,args)};}
  queryNormalMap(args){return {snapshotId:args.snapshotId,...pageQueries.mapDetail(this.snapshots.get(args.snapshotId).store,args,this.getRecommendationFilters().normal)};}
  listExpeditions({snapshotId,...query}){
    const snapshot=this.snapshots.get(snapshotId);
    return {snapshotId,...pageQueries.missions(snapshot.store,query)};
  }
  evaluateExpedition({snapshotId,fleet,missionId,scheme,goal}){
    if(scheme&&fleet!==undefined&&fleet!==scheme.fleet)throw error('INVALID_QUERY','fleet must match scheme.fleet');
    fleet=pageQueries.fleetNumber(scheme?.fleet??fleet??2);
    if(!Number.isInteger(missionId))throw error('INVALID_QUERY','missionId 必须是远征编号');
    if(!expeditions.DATA.missions[missionId])throw error('INVALID_QUERY','Unknown missionId');
    const snapshot=this.snapshots.get(snapshotId);
    const candidate=scheme?pageQueries.resolveCandidate(snapshot.store,scheme):null;
    const resolved=candidate?.scheme||pageQueries.fleetStatus(snapshot.store,{fleet},this.now()).scheme;
    const evaluation=expeditions.evaluateExpedition(snapshot.store,fleet,missionId,resolved);
    return {snapshotId,...evaluation,...supportDetails(snapshot.store,resolved,evaluation,goal),
      income:expeditionIncome.missionIncome(snapshot.store,resolved.ships,missionId)};
  }
  async recommendExpeditionFleet(args,onProgress,isCurrent){
    return this.#recommendWithFilters('recommendExpeditionFleet','expedition',args,onProgress,isCurrent);
  }
  listNormalMaps({snapshotId}){
    this.snapshots.get(snapshotId);
    return normalRoutes.listNormalMaps();
  }
  evaluateNormalRoute({snapshotId,...args}){
    const snapshot=this.snapshots.get(snapshotId);
    return {snapshotId,...pageQueries.evaluateRoute(snapshot.store,{...args,fleet:args.fleet??args.scheme?.fleet??1},this.getRecommendationFilters().normal)};
  }
  async recommendNormalFleet(args,onProgress,isCurrent){
    return this.#recommendWithFilters('recommendNormalFleet','normal',args,onProgress,isCurrent);
  }
  queryLandBases(args){return sortiePlanning.queryBases(this.snapshots.get(args.snapshotId).store,args);}
  simulateNormalCombat(args){return sortiePlanning.simulate(this,this.snapshots.get(args.snapshotId).store,args);}
  recommendLandBases(args){return sortiePlanning.recommendBases(this,this.snapshots.get(args.snapshotId).store,args);}
  recommendNormalWithCombat(args){return sortiePlanning.recommend(this,this.snapshots.get(args.snapshotId).store,args);}
  recommendNormalRefit(args){return sortiePlanning.refit(this,this.snapshots.get(args.snapshotId).store,args);}
  cancelStaleWorkbenchRecommendation(request){return this.recommendations.cancelStale(request);}
  // The visible draft forecast is pure and must not block poi's renderer.
  // Work on an immutable business snapshot and discard queued stale requests.
  async runWorkbenchCombat(method,{store,...input},isCurrent,onProgress){
    const snapshot=JSON.parse(JSON.stringify(snapshotModule.businessState(store)));
    const args=JSON.parse(JSON.stringify(input));
    return this.recommendations.run(method,snapshot,args,onProgress,isCurrent);
  }
  getCachedWorkbenchCombat(input){return this.workbenchCombatCache?.get(input.samples===undefined?{...input,...finalForecast}:input)||null;}
  // Auto-selection compares several independent, already inspected drafts
  // against one snapshot. Keep the per-route cache and checkpoint identities.
  async compareWorkbenchRoutes(store,rows,isCurrent){
    const cache=this.workbenchCombatCache,results=[],pending=[];
    rows.forEach((row,index)=>{
      const input={...row,store,...(row.samples===COMPARISON?{samples:COMPARISON,adaptive:false}:finalForecast)};
      const {key,comparison}=cache&&workbenchCombatKeys(input)||{},cached=key&&cache.getKey(key);
      if(cached)results[index]=cached;
      else pending.push({index,key,input,comparison});
    });
    if(!pending.length)return results;
    const comparisons=pending.map(({input:{report,option,landBases,samples,adaptive},key,comparison})=>({
      report,option,landBases,samples,adaptive,checkpoints:key&&samples===COMPARISON?{}:cache?.getCheckpoints(comparison)
    }));
    const values=await this.runWorkbenchCombat('compareWorkbenchRoutes',{store,comparisons},isCurrent);
    const current=!isCurrent||isCurrent();
    pending.forEach(({index,key,input},i)=>{
      const {checkpoints,...result}=values[i];
      results[index]=result;
      if(current&&key&&workbenchCombatKey(input)===key)cache.putKey(key,result,checkpoints);
    });
    return results;
  }
  async assessWorkbenchCombat(input,isCurrent){
    if(input.samples===undefined)input={...input,...finalForecast};
    const cache=this.workbenchCombatCache,{key,comparison}=workbenchCombatKeys(input)||{};
    const cached=key&&cache?.getKey(key);
    if(cached&&(!isCurrent||isCurrent()))return cached;
    // Only the exact same battle may continue its earlier per-path sums.
    const prior=cache?.getCheckpoints(comparison);
    const {checkpoints,...result}=await this.runWorkbenchCombat('assessWorkbenchCombat',{...input,
      checkpoints:key&&cache&&input.samples===COMPARISON?{}:prior},isCurrent);
    if(key&&(!isCurrent||isCurrent())&&workbenchCombatKey(input)===key)cache?.putKey(key,result,checkpoints);
    return result;
  }
  async selectWorkbenchLandBaseCombat(input,isCurrent){
    // The worker is reaped after each request. Keep completed comparisons in
    // the same bounded, clearable service cache as individual forecasts.
    const cache=this.workbenchCombatCache,key=cache&&selectionKey(input);
    const cached=key&&cache.getKey(key);
    if(cached&&(!isCurrent||isCurrent()))return cached;
    const result=await this.runWorkbenchCombat('selectWorkbenchLandBaseCombat',input,isCurrent);
    if(key&&(!isCurrent||isCurrent()))this.rememberDispatch(input,key,result);
    return result;
  }
  rememberDispatch(input,key,result){
    if(!key||selectionKey(input)!==key)return;
    this.workbenchCombatCache.putSelection(key,result);
    if(!result.incomplete&&result.assessment?.samples>=FINAL&&result.proposal)
      this.workbenchCombatCache.putKey(workbenchCombatKey({...input,...finalForecast,landBases:result.proposal.bases}),result.assessment);
  }
  // Only the remaining routes, after the chosen fleet is already visible.
  async selectWorkbenchLandBaseBatch(store,rows,isCurrent,onResult){
    const pending=new Map(),cache=this.workbenchCombatCache;
    rows.forEach((row,index)=>{
      if(!isCurrent())return;
      const input={...row,store},key=cache&&selectionKey(input),hit=key&&cache.getKey(key);
      if(hit)onResult(index,hit);
      else pending.set(index,{index,row,input,key});
    });
    while(pending.size&&isCurrent()){
      const jobs=[...pending.values()];
      const publish=(position,result)=>{
        const job=jobs[position];
        if(!job||!result||!isCurrent()||!pending.delete(job.index))return;
        this.rememberDispatch(job.input,job.key,result);
        onResult(job.index,result);
      };
      try{
        const results=await this.runWorkbenchCombat('selectWorkbenchLandBaseBatch',
          {store,rows:jobs.map(job=>job.row)},isCurrent,
          event=>{if(event.stage==='dispatch')publish(event.index,event.result);});
        results.forEach((result,index)=>publish(index,result));
        if(pending.size&&isCurrent())throw Error('陆航战况结果不完整');
      }catch(error){
        // An explicit cancellation or stale snapshot must never restart work.
        if(error.code!=='BACKGROUND_YIELDED')throw error;
      }
    }
  }
  async assessPracticeCombat({store,scheme,opponent,ownFormation='auto'},isCurrent){
    const {practiceCombatStore}=require('./practice_combat');
    const view=practiceCombatStore(businessState(store),scheme,opponent);
    const {id,level,ships}=opponent;
    return this.runWorkbenchCombat('assessPracticeCombat',{store:view,scheme,opponent:{id,level,ships},ownFormation},isCurrent);
  }
  async recommendPracticeFleet({snapshotId,...args},onProgress){
    const snapshot=this.snapshots.get(snapshotId),settings=this.getRecommendationFilters().practice;
    return {snapshotId,...await this.recommendations.run('recommendPracticeFleet',snapshot.store,{...args,settings},onProgress)};
  }
  queryPracticeOpponents({snapshotId}){
    const {practice}=this.snapshots.get(snapshotId);
    return {snapshotId,...structuredClone(practice)};
  }
  practiceOpponent(snapshotId,opponentIndex){
    const {practice}=this.snapshots.get(snapshotId);
    const opponent=practice.opponents.find(row=>row.opponentIndex===opponentIndex);
    if(!practice.known||opponent&&!opponent.ships?.length)
      throw error('STORE_NOT_READY','演习对手舰队资料待同步，请在同步后重新建立快照');
    if(!opponent)throw error('INVALID_QUERY','演习对手序号不在当前快照中');
    return {ships:opponent.ships};
  }
  async simulatePracticeCombat({snapshotId,opponentIndex,ownFormation,...args}){
    const opponent=this.practiceOpponent(snapshotId,opponentIndex),{store}=this.snapshots.get(snapshotId);
    const scheme=pageQueries.readScheme(store,args);
    const result=await this.assessPracticeCombat({store,scheme,opponent,ownFormation});
    return {snapshotId,opponentIndex,scheme,...practiceDetails(result)};
  }
  async recommendPracticeOpponent({snapshotId,opponentIndex,fleet,capacity,heldSlots=[],trainingShipIds=[],questCodes=[],
    ownFormation,equipmentOnly=false,scheme:source}){
    const opponent=this.practiceOpponent(snapshotId,opponentIndex),{store}=this.snapshots.get(snapshotId);
    require('../domain/quests/practice_quests').resolvePracticeCodes(questCodes);
    let slots=heldSlots.map(slot=>slot?{pin:true,...slot}:null);
    if(source&&!equipmentOnly)throw error('INVALID_QUERY','scheme requires equipmentOnly=true');
    if(equipmentOnly){
      if(trainingShipIds.length)throw error('INVALID_QUERY','Cannot change trainees during a fixed-hull refit');
      if(source){
        if(fleet!==undefined&&fleet!==source.fleet)throw error('INVALID_QUERY','fleet must match scheme.fleet');
        const resolved=this.equipmentRecommendationArgs(store,{scheme:source,heldSlots:slots}).scheme;
        fleet=resolved.fleet;
        if(slots.some((s,i)=>s&&s.id!==resolved.ships[i]?.id))throw error('INVALID_QUERY','Held ships must match scheme order');
        slots=resolved.ships.map(({id},i)=>({id,...slots[i],pin:true}));
      }
      if(!slots.length||slots.some(s=>!s?.pin)||capacity!==undefined&&capacity!==slots.length)
        throw error('INVALID_QUERY','A refit requires a complete ordered scheme or fully pinned heldSlots');
      capacity=slots.length;
    }
    fleet??=1;
    capacity??=6;
    pageQueries.recommendationArgs(store,{heldSlots:slots});
    const ids=slots.filter(Boolean).map(s=>s.id);
    if(new Set(ids).size!==ids.length||[...ids,...trainingShipIds].some(id=>!store.info.ships[id]))
      throw error('INVALID_QUERY','演习舰娘必须使用快照中的实例，舰位不能重复指定同一艘舰娘');
    const {scheme,planningOnly,practiceCombat}=await this.recommendPracticeFleet({snapshotId,opponent,
      fleet,capacity,slots,trainingShipIds,questCodes,equipmentOnly,ownFormation,includeForecast:true});
    pageQueries.verifyConstraints({scheme},{heldSlots:slots},false,store);
    if(questCodes.length&&!questQueries.evaluateQuestFleet(store,scheme,questCodes,'practice').met)
      throw error('INVALID_QUERY','演习编成未满足所选任务要求');
    return {snapshotId,opponentIndex,scheme,planningOnly,...practiceDetails(practiceCombat)};
  }
  async #recommendWithFilters(method,kind,args,onProgress,isCurrent){
    const snapshot=this.snapshots.get(args.snapshotId),filters=this.getRecommendationFilters()[kind];
    args=pageQueries.recommendationArgs(snapshot.store,args);
    const filtered=selectionFilters.planningStore(snapshot.store,filters);
    const input=kind==='expedition'?expeditionPlanningStore(filtered,args.fleet??2):reserveLandBaseEquipment(filtered,args.landBaseEquipmentIds);
    const response=await this.recommendations.run(method,input,{...args,automaticFilters:filters,
      ...(kind==='normal'?{includeSaury:this.getSauryUiEnabled()}: {})},onProgress,isCurrent);
    const result=logFarming(this.diagnosticLogs,response,args);
    pageQueries.verifyConstraints(result,args,false,snapshot.store);
    const reason=selectionFilters.structuredEvaluator(snapshot.store,kind,filters,args.fleet??(kind==='expedition'?2:1)),counts={},details={};
    let excluded=0;
    for(const id of Object.keys(snapshot.store.info.ships)){
      if(args.fixedShipIds?.includes(Number(id)))continue;
      const reasons=reason(Number(id));if(reasons.length)excluded++;
      for(const r of reasons){
        const label=selectionFilters.reasonText(r);counts[label]=(counts[label]||0)+1;
        const entry=details[r.code]||(details[r.code]={...r,count:0});entry.count++;
      }
    }
    const summary=Object.entries(counts).map(([r,n])=>`${r} ${n} 艘`).join('、');
    if(!result.recommendations?.length&&summary&&!result.sortieConflict){result.reasonBase=result.reason||'没有找到合适的编成';result.reason=result.reasonBase+'；全局排除：'+summary+'。可到设置调整';}
    if(summary)for(const row of result.routeResults||[])if(row.status!=='available')row.message=(row.message||'没有找到合适的编成')+'；全局排除：'+summary+'。可到设置调整';
    const output={snapshotId:args.snapshotId,...result,
      recommendations:(result.recommendations||[]).map(row=>({...row,planningOnly:input!==snapshot.store})),
      ...(result.closestRecommendation?{closestRecommendation:{...result.closestRecommendation,planningOnly:input!==snapshot.store}}:{}),
      selectionFilters:{settings:filters,excluded,counts,details:Object.values(details)}};
    if(result.goals)output.goals=Object.fromEntries(Object.entries(result.goals).map(([goal,value])=>[goal,{
      ...value,snapshotId:args.snapshotId,
      ...(!value.recommendations?.length&&summary?{reasonBase:value.reason||'没有找到合适的编成',reason:(value.reason||'没有找到合适的编成')+'；全局排除：'+summary+'。可到设置调整'}:{}),
      recommendations:(value.recommendations||[]).map(row=>({...row,planningOnly:input!==snapshot.store})),
      ...(value.closestRecommendation?{closestRecommendation:{...value.closestRecommendation,planningOnly:input!==snapshot.store}}:{}),
      selectionFilters:output.selectionFilters}]));
    if(kind==='expedition'&&[33,34].includes(args.missionId)){
      for(const group of [output,...Object.values(output.goals||{})]){
        for(const row of [...group.recommendations,group.closestRecommendation]){
          if(row)Object.assign(row,supportDetails(snapshot.store,row.scheme,row.evaluation,group.goal??args.goal));
        }
      }
    }
    return output;
  }
  async recommendNormalEquipment(args,onProgress,isCurrent){
    const snapshot=this.snapshots.get(args.snapshotId);
    const original=args.landBases!==undefined?args.scheme:null;
    args={...this.equipmentRecommendationArgs(snapshot.store,args),automaticFilters:this.getRecommendationFilters().normal,includeSaury:this.getSauryUiEnabled()};
    if(args.questCodes?.length)args.refitQuestCodes=args.questCodes;
    let ids=args.landBaseEquipmentIds||[];
    if(args.landBases!==undefined){
      const check=landBaseRecommendation.validatePlan(snapshot.store,{area:args.area,bases:args.landBases,scheme:original});
      if(!check.valid)throw error('INVALID_QUERY','基地航空队方案无法用于配装：'+check.issues.join('；'));
      // The ordinary equipment tool starts from empty unlocked slots. During
      // joint base fitting the supplied fleet is also a valuable, already
      // checked combat baseline; it must remain eligible for comparison.
      args={...args,combatBaseline:pageQueries.resolveCandidate(snapshot.store,original).scheme};
      ids=[...new Set([...ids,...args.landBases.flatMap(base=>base.slots||[]).map(slot=>slot.itemId).filter(id=>id>0)])];
    }
    const input=reserveLandBaseEquipment(snapshot.store,ids);
    const response=pageQueries.verifyConstraints(await this.recommendations.run('recommendNormalEquipment',input,args,onProgress,isCurrent),args,true,snapshot.store);
    const result=logFarming(this.diagnosticLogs,response,args);
    if(args.landBases!==undefined){
      const check=landBaseRecommendation.validatePlan(snapshot.store,{area:args.area,bases:args.landBases,scheme:result.scheme});
      if(!check.valid)throw error('INVALID_QUERY','基地航空队与舰队配装冲突：'+check.issues.join('；'));
    }
    return {snapshotId:args.snapshotId,...result,evaluation:pageQueries.evaluateRoute(snapshot.store,
      {...args,scheme:result.scheme,fleet:result.scheme.fleet},this.getRecommendationFilters().normal)};
  }
  async recommendExpeditionEquipment(args,onProgress,isCurrent){
    const snapshot=this.snapshots.get(args.snapshotId);
    const scheme=args.scheme;
    const input=expeditionPlanningStore(snapshot.store,scheme?.fleet);
    args={...this.equipmentRecommendationArgs(input,{...args,scheme}),automaticFilters:this.getRecommendationFilters().expedition};
    const result=pageQueries.verifyConstraints(await this.recommendations.run('recommendExpeditionEquipment',input,args,onProgress,isCurrent),args,true,snapshot.store);
    return {snapshotId:args.snapshotId,...result,...supportDetails(snapshot.store,result.scheme,result.evaluation,args.goal)};
  }
  equipmentRecommendationArgs(store,args){
    const scheme=args.scheme;validateSchemeShape(scheme);
    // Equipment-only fitting starts unlocked slots empty. Resolve hull names
    // and order without first requiring the discarded draft loadout to be
    // executable (it may contain gaps or stale transport equipment).
    const hulls={fleet:scheme.fleet,ships:scheme.ships.map(s=>s&&typeof s==='object'?{...(s.id!==undefined?{id:s.id}:{name:s.name})}:s)};
    const candidate=pageQueries.resolveCandidate(store,hulls);
    return pageQueries.recommendationArgs(store,{...args,scheme:candidate.scheme});
  }
  createSnapshot(){return this.snapshots.create();}
  queryUseitems(query){return this.snapshots.queryUseitems(query);}
  queryShips(query){return this.snapshots.queryShips(query);}
  queryEquipment(query){return this.snapshots.queryEquipment(query);}
  evaluateFleet(args){
    const {snapshotId,conditions={},scheme}=args;validateSchemeShape(scheme);
    const snapshot=this.snapshots.get(snapshotId);
    if(!conditions||typeof conditions!=='object'||Array.isArray(conditions)||
      conditions.enemyAirPower!==undefined&&(!Number.isInteger(conditions.enemyAirPower)||conditions.enemyAirPower<0)||
      conditions.los!==undefined&&(!conditions.los||!Number.isInteger(conditions.los.coefficient)||
        conditions.los.coefficient<1||conditions.los.coefficient>4||
        ['minimum','maximum'].some(key=>conditions.los[key]!==undefined&&
          (!Number.isFinite(conditions.los[key])||conditions.los[key]<0))||
        conditions.los.minimum!==undefined&&conditions.los.maximum!==undefined&&
          conditions.los.minimum>conditions.los.maximum))
      throw error('INVALID_QUERY','评价条件需提供非负敌制空值与合法的 33 式分岐点系数/门槛');
    const checks=['structure','instanceAvailability','equipmentExclusivity','slotEligibility',
      'airPower','lineOfSight','speed','openingASW'];
    let plan;
    try{plan=new Controller({getStore:()=>snapshot.store}).preview('fleet',scheme);}
    catch(e){return {snapshotId,valid:false,supportedChecks:checks,unsupportedChecks:['route'],
      metrics:{structural:'fail'},reason:e.message,ruleVersion:RULE_VERSION};}
    return {snapshotId,valid:true,supportedChecks:checks,unsupportedChecks:['route'],
      changed:plan.changed,donors:plan.equipment.donors?.map(d=>d.shipId)||[],
      metrics:{structural:'pass',...evaluateCandidate(snapshot.store,plan,conditions)},ruleVersion:RULE_VERSION};
  }
  preview(kind,scheme,options){return this.controller.preview(kind,scheme,options);}
  assertIdle(){if(this.disposed||this.activeJobId||this.controller.running)throw error('BUSY','已有编成或换装任务正在执行');}
  #newJob(affectedIds){
    const job={jobId:crypto.randomUUID(),source:'panel',state:'accepted',createdAt:nowIso(),updatedAt:nowIso(),
      events:[],progress:null,result:null,error:null,partialApplied:false,verified:false,affectedShipIds:affectedIds};
    this.cancelNormalPrecompute();
    this.jobs.set(job.jobId,job);this.activeJobId=job.jobId;
    this.saveJobState(job);return job;
  }
  async #finishJob(job,scheme,beforeFingerprint,options={}){
    try{
      if(job.state==='stopping')throw error('CANCELLED','任务在启动前已停止');
      this.assertAutomaticOperations();
      job.state='running';job.updatedAt=nowIso();
      this.saveJobState(job);
      const result=await this.controller.run('fleet',scheme,{operationWaitMs:this.experimentalSettings.operationWaitMs,recognitionMode:this.experimentalSettings.recognitionMode,...options});
      job.state='succeeded';job.result=result;job.verified=result.ok===true&&result.done===true;
      job.partialApplied=result.changed>0;
      return result;
    }catch(e){
      job.state=job.state==='stopping'?'cancelled':'failed';
      job.error={code:job.state==='cancelled'?'CANCELLED':e.code||'EXECUTION_FAILED',message:e.message};
      if(e.code==='OBSERVATION_TIMEOUT'&&e.diagnostics)job.error.diagnostics=e.diagnostics;
      job.verified=false;
      try{job.partialApplied=fingerprint(this.getStore())!==beforeFingerprint?true:'unknown';}
      catch(_){job.partialApplied='unknown';}
      throw e;
    }finally{
      job.observedState=observedState(this.getStore(),job.affectedShipIds);
      job.updatedAt=nowIso();this.activeJobId=null;this.saveJobDiagnostics(job);this.saveJobState(job);
    }
  }
  async run(kind,scheme,options={}){
    if(kind!=='fleet')throw error('INVALID_SCHEME','面板仅接受统一舰队方案');
    this.assertAutomaticOperations();
    this.assertIdle();
    const plan=this.controller.preview('fleet',scheme,options),targets=plan.pinned.org.ships.map(x=>x.id);
    const beforeFingerprint=fingerprint(this.getStore());
    const job=this.#newJob(targets);
    return this.#finishJob(job,scheme,beforeFingerprint,options);
  }
  getJob({jobId}){
    const job=this.jobs.get(jobId);
    if(!job)throw error('JOB_NOT_FOUND','任务不存在或记录已过期');
    return {...job};
  }
  cancelJob({jobId}){
    const job=this.jobs.get(jobId);if(!job)throw error('JOB_NOT_FOUND','任务不存在');
    if(TERMINAL.has(job.state))return {jobId,state:job.state};
    if(this.activeJobId!==jobId)throw error('BUSY','任务不在当前执行会话');
    job.state='stopping';job.updatedAt=nowIso();this.saveJobState(job);this.controller.stop();
    return {jobId,state:'stopping'};
  }
  stop(){if(this.activeJobId)return this.cancelJob({jobId:this.activeJobId});return this.controller.stop();}
  dispose(){
    if(this.disposing)return this.disposing;
    this.disposed=true;
    // Cleanup belongs to the owner, not a new admission: allow teardown with
    // the gate held/closed and never wait on unrelated passive observations.
    const gate=this.updateGate,release=gate&&!gate.closed&&!gate.isHeld?gate.enter():null;
    this.disposing=this.drain().catch(reason=>{this.disposing=null;throw reason;}).finally(()=>release?.());
    return this.disposing;
  }
  async drain(){
    this.sortieEventTarget?.removeEventListener?.('game.response',this.onSortieResponse);
    this.sortieEventTarget?.removeEventListener?.('game.start',this.onSortieSessionStart);
    this.sortieEventTarget?.removeEventListener?.('game.request',this.onQuestRequest);
    const results=await Promise.allSettled([
      // Controller.dispose cancels through its owner-only path, even if the
      // gate has already been closed. Standalone adapters may only expose stop.
      (async()=>{
        if(this.activeJobId&&!(this.controller instanceof Controller))await this.controller.stop();
        await this.controller.dispose();
      })(),
      this.recommendations.dispose(),this.cacheReady,this.performanceLogs.pending,
      this.ownsObservations?this.questProgress.pending:null,
      (async()=>{await this.bridgePending;if(this.bridge){await this.bridge.dispose();this.bridge=null;}})(),
      // Job failures/cancellation are reported to callers, not unload errors.
      Promise.allSettled([...this.work])
    ]);
    this.workbenchCombatCache?.clear();this.listeners.clear();
    const failures=results.filter(row=>row.status==='rejected').map(row=>row.reason);
    if(failures.length)throw new AggregateError(failures,'服务清理未完成');
  }
}
module.exports={FleetAdvisorService,observedState,reserveLandBaseEquipment};
