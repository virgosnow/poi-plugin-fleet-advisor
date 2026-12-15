'use strict';
const sortieReturn=require('../infrastructure/sync/sortie_return');
const questQueries=require('./quest_queries');
const expeditionIncome=require('../domain/expeditions/expedition_income');
const snapshotModule=require('./snapshots');
const expeditionPlanningStore=require('../domain/fleet/expedition_planning_store');
const landBaseRecommendation=require('../recommendation/land_base');
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {Controller}=require('./controller');
const {Snapshots,fingerprint,businessState,error}=snapshotModule;
const {validateSchemeShape}=require('./scheme_validation');
const {QuestProgress}=require('../infrastructure/persistence/quest_progress');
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
const {selectionKey}=require('./land_base_combat_choice');
const {WorkbenchCombatCache,key:workbenchCombatKey,keys:workbenchCombatKeys}=require('./workbench_combat_cache');
const {COMPARISON,FINAL,finalForecast}=require('../domain/combat/forecast_samples');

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

class FleetAdvisorService {
  constructor({controller,getStore,storageDir,hostLocale,now=()=>Date.now(),createRecommendationWorker,prepareRecommendationWorker,releaseRecommendationWorker,readQuests,isSaurySessionVerified=()=>true,eventTarget=globalThis.window}) {
    this.controller=controller;this.getStore=getStore;this.now=now;this.storageDir=storageDir;
    this.isSaurySessionVerified=isSaurySessionVerified;
    this.workbenchCombatCache=new WorkbenchCombatCache();
    this.sortieReturnObserver=new (sortieReturn.SortieReturnObserver)({now});
    try{this.sortieReturnObserver.observe(null,getStore());}catch(_){/* Store may not be ready at startup. */}
    this.sortieEventTarget=eventTarget;
    this.onSortieResponse=event=>{try{this.sortieReturnObserver.observe(event.detail,getStore());}catch(_){}};
    this.onSortieSessionStart=()=>this.sortieReturnObserver.reset();
    this.onQuestRequest=event=>{try{const api=String(event.detail?.path||'').split('?')[0];
      if(['/kcsapi/api_req_kousyou/destroyitem2','/kcsapi/api_req_kaisou/powerup','/kcsapi/api_req_hensei/change',
        '/kcsapi/api_req_kaisou/slotset','/kcsapi/api_req_kaisou/unsetslot_all','/kcsapi/api_req_kaisou/slot_deprive'].includes(api)&&this.isSaurySessionVerified())
        this.questProgressObserver.observeRequest(event.detail,getStore());}catch(_){}};
    this.readQuests=readQuests;
    this.snapshots=new Snapshots(getStore,now);
    this.computationSettings=computationSettings.normalizePreferences();
    this.diagnosticLogs=new DiagnosticLogs(path.join(storageDir,'recommendation-cache'),
      {getLimitBytes:()=>this.computationSettings.cacheLimitMiB*1024**2,now});
    this.questProgress=new QuestProgress(storageDir,{now,getCacheLimit:()=>this.computationSettings.cacheLimitMiB*1024**2});
    this.questProgressObserver=new QuestProgressObserver({progress:this.questProgress,now,onChange:()=>this.emit({type:'questProgress'})});
    this.sauryHistory=new (require('../infrastructure/persistence/saury_history').SauryHistory)(storageDir,{now,getCacheLimit:()=>this.computationSettings.cacheLimitMiB*1024**2,onChange:()=>this.emit({type:'sauryHistory'})});
    this.performanceLogs=new PerformanceLogs(path.join(storageDir,'recommendation-cache'),
      {getLimitBytes:()=>this.computationSettings.cacheLimitMiB*1024**2,isEnabled:()=>this.experimentalSettings?.performanceDebug===true});
    this.recommendations=new RecommendationWorker({createWorker:createRecommendationWorker,cacheDir:path.join(storageDir,'recommendation-cache'),
      prepareWorker:prepareRecommendationWorker,releaseWorker:releaseRecommendationWorker,
      getSettings:()=>this.computationSettings,
      getDiagnostics:()=>this.experimentalSettings?.performanceDebug?{level:'modules'}:performanceTrace.options(),
      onProfile:report=>this.experimentalSettings?.performanceDebug?this.performanceLogs.write(report):undefined});
    this.jobs=new Map();
    this.recommendationPages=new Set();
    this.listeners=new Set();this.epoch=crypto.randomUUID();this.activeJobId=null;this.bridge=null;this.disposed=false;
    this.stateFile=path.join(storageDir,'mcp-state.json');
    this.mcpEnabled=false;this.persistenceReady=false;this.httpPort=DEFAULT_HTTP_PORT;
    this.experimentalSettings=experimentalSettings.normalize();
    this.sauryUiEnabled=true;
    this.recommendationFilters=selectionFilters.normalize();
    // poi exposes its selected language as window.language. Persist the first
    // detected supported preference so future host changes do not overwrite a
    // choice already made in this plugin.
    this.language=normalizeLocale(hostLocale);
    try{fs.mkdirSync(storageDir,{recursive:true,mode:0o700});this.persistenceReady=true;this.load();
      if(!fs.existsSync(this.stateFile))this.persist();}
    catch(e){this.mcpEnabled=false;this.persistenceReady=false;this.storageError=e.message;}
    // Reconcile older cache files with the shared budget after loading settings.
    this.cacheReady=this.recommendations.maintain(()=>this.maintainDiskCache()).catch(e=>({error:e.message}));
    eventTarget?.addEventListener?.('game.response',this.onSortieResponse);
    eventTarget?.addEventListener?.('game.request',this.onQuestRequest);
    eventTarget?.addEventListener?.('game.start',this.onSortieSessionStart);
  }
  load() {
    if(!fs.existsSync(this.stateFile))return;
    let changed=false;
    try{
      const saved=JSON.parse(fs.readFileSync(this.stateFile,'utf8'));
      this.recommendationFilters=selectionFilters.normalize(saved.recommendationFilters);
      this.computationSettings=computationSettings.normalizePreferences(saved.computationSettings);
      this.experimentalSettings=experimentalSettings.normalize(saved.experimentalSettings);
      this.sauryUiEnabled=saved.sauryUiEnabled!==false;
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
        }else if(job.diagnostics||job.error?.diagnostics){this.saveJobDiagnostics(job);if(job.diagnosticLog)changed=true;}
        this.jobs.set(job.jobId,job);
      }
    }catch(_){
      // Corrupt persistence must never silently grant execution permission.
      this.mcpEnabled=false;this.experimentalSettings=experimentalSettings.normalize();this.jobs.clear();
      return;
    }
    // Valid unchanged state need not be rewritten every time poi reloads.
    // Write failures must not be mistaken for corrupt JSON.
    if(changed)this.persist();
  }
  persist() {
    if(!this.persistenceReady)return;
    for(const [id,job] of this.jobs){
      if(TERMINAL.has(job.state)&&this.now()-Date.parse(job.createdAt)>JOB_RETENTION_MS){
        this.jobs.delete(id);
      }
    }
    const record={mcpEnabled:this.mcpEnabled,httpPort:this.httpPort,language:this.language,recommendationFilters:this.recommendationFilters,
      computationSettings:this.computationSettings,experimentalSettings:this.experimentalSettings,sauryUiEnabled:this.sauryUiEnabled,jobs:[...this.jobs.values()].map(job=>{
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
    // React cleans up the old tab before activating its peer. Coalesce that
    // transition so all recommendation tabs can share the same empty process.
    if(this.recommendationWarmScheduled)return;
    this.recommendationWarmScheduled=true;
    queueMicrotask(()=>{
      this.recommendationWarmScheduled=false;
      if(!this.disposed)void this.recommendations.setWarmEnabled(this.recommendationPages.size>0).catch(()=>{});
    });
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
  isComputationBusy(){return this.recommendations.queued>0;}
  async getComputationStatus(){
    await this.cacheReady;
    const cache=await inspectCache(this.recommendations.cacheDir);
    if(this.performanceLogs.lastError)cache.logs={...cache.logs,writeError:this.performanceLogs.lastError};
    const progress=await this.questProgress.inspectCache();
    const gameData={files:progress.files,bytes:progress.bytes,
      ...(progress.error?{error:progress.error}:{}),...(progress.writeError?{writeError:progress.writeError}:{})};
    return {settings:this.getComputationSettings(),...computationSettings.resources(this.computationSettings),
      busy:this.isComputationBusy(),cache:{...cache,gameData}};
  }
  getQuestGoalProgress(task,goal){return this.questProgress.get(this.getStore(),task,goal);}
  async queryQuests(args={}){
    const read=typeof this.readQuests==='function'?await this.readQuests():{status:'unavailable'};
    return questQueries.queryQuests(read,args,this.now());
  }
  getQuestGoalProgressForTasks(tasks){return this.questProgress.getMany(this.getStore(),tasks);}
  getQuestProgressError(){return this.questProgress.error||this.questProgress.lastError;}
  reconcileQuestProgress(rows){void this.questProgress.reconcile(this.getStore(),rows).then(()=>this.emit({type:'questProgress'})).catch(()=>this.emit({type:'questProgress'}));}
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
  async clearRecommendationCache(kind){
    if(!['results','calculations','gameData','logs','all'].includes(kind))throw error('INVALID_QUERY','无效的缓存类别');
    const maintenance=await this.recommendations.maintain(async()=>{
      if(['results','calculations','all'].includes(kind)){
        this.workbenchCombatCache?.clear();
        this.emit({type:'recommendationCacheCleared'});
      }
      const operations=[];
      if(kind!=='gameData')operations.push(()=>maintainCache(this.recommendations.cacheDir,{clear:kind}));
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
      if(kind==='gameData'||kind==='all'){this.sauryHistory.resetSession();this.emit({type:'questProgress'});this.emit({type:'sauryHistory'});}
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
        normalFleetRecommendation:true,expeditionFleetRecommendation:true,
        currentFleets:true,gamePresets:true,shipMechanisms:true,normalMapDetails:true,
        normalEquipmentRecommendation:true,expeditionEquipmentRecommendation:true,manualConstraints:true},
      recognition:'current-plugin-runtime',bridgeError:this.bridgeError||this.storageError||null};
  }
  // (Re)creates the loopback bridge with the current httpPort. Owned here so
  // a panel port change takes effect without reloading the plugin.
  async startMcpServer(){
    if(this.disposed)throw error('PLUGIN_OFFLINE','插件已卸载');
    const previous=this.bridge;this.bridge=null;
    if(previous)await previous.close().catch(()=>{});
    const bridge=new McpHttpServer(this,{httpPort:this.httpPort});
    try{await bridge.start();}
    catch(e){this.bridgeError=e.message;throw e;}
    this.bridge=bridge;this.bridgeError=null;this.emit({type:'bridge',port:bridge.httpPort});
    return {instanceId:bridge.instanceId,httpAddress:bridge.httpAddress,httpError:bridge.httpError};
  }
  setHttpPort(port){
    if(!Number.isInteger(port)||port<1||port>65535)throw error('INVALID_QUERY','端口必须是 1-65535 的整数');
    if(port===this.httpPort)return Promise.resolve(this.getPanelStatus().mcpHttp);
    const previous=this.httpPort;this.httpPort=port;
    try{this.persist();}catch(e){this.httpPort=previous;this.persistenceReady=false;this.storageError=e.message;
      throw error('PERSISTENCE_UNAVAILABLE','端口设置不可写');}
    // Editable while disabled too: when the bridge is down (MCP off) the port
    // only persists; it takes effect on the next enable.
    if(!this.bridge)return Promise.resolve(this.getPanelStatus().mcpHttp);
    return this.startMcpServer().then(()=>this.getPanelStatus().mcpHttp);
  }
  getContract(){return contract();}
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
  evaluateExpedition({snapshotId,fleet,missionId,scheme}){
    if(scheme&&fleet!==undefined&&fleet!==scheme.fleet)throw error('INVALID_QUERY','fleet must match scheme.fleet');
    fleet=pageQueries.fleetNumber(scheme?.fleet??fleet??2);
    if(!Number.isInteger(missionId))throw error('INVALID_QUERY','missionId 必须是远征编号');
    if(!expeditions.DATA.missions[missionId])throw error('INVALID_QUERY','Unknown missionId');
    const snapshot=this.snapshots.get(snapshotId);
    const candidate=scheme?pageQueries.resolveCandidate(snapshot.store,scheme):null;
    const resolved=candidate?.scheme||pageQueries.fleetStatus(snapshot.store,{fleet},this.now()).scheme;
    return {snapshotId,...expeditions.evaluateExpedition(snapshot.store,fleet,missionId,resolved),
      income:expeditionIncome.missionIncome(snapshot.store,resolved.ships,missionId)};
  }
  async recommendExpeditionFleet(args,onProgress,isCurrent){
    return this.recommendWithFilters('recommendExpeditionFleet','expedition',args,onProgress,isCurrent);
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
    return this.recommendWithFilters('recommendNormalFleet','normal',args,onProgress,isCurrent);
  }
  cancelStaleWorkbenchRecommendation(request){return this.recommendations.cancelStale(request);}
  // The visible draft forecast is pure and must not block poi's renderer.
  // Work on an immutable business snapshot and discard queued stale requests.
  async runWorkbenchCombat(method,{store,...input},isCurrent){
    const snapshot=JSON.parse(JSON.stringify(snapshotModule.businessState(store)));
    const args=JSON.parse(JSON.stringify(input));
    return this.recommendations.run(method,snapshot,args,undefined,isCurrent);
  }
  getCachedWorkbenchCombat(input){return this.workbenchCombatCache?.get(input.samples===undefined?{...input,...finalForecast}:input)||null;}
  // Auto-selection compares several independent, already inspected drafts
  // against one snapshot. Keep the per-route cache and checkpoint identities.
  async compareWorkbenchRoutes(store,rows,isCurrent){
    const cache=this.workbenchCombatCache,results=[],pending=[];
    rows.forEach((row,index)=>{
      const input={...row,store,samples:COMPARISON};
      const key=cache&&workbenchCombatKey(input),cached=key&&cache.getKey(key);
      if(cached)results[index]=cached;
      else pending.push({index,key,input});
    });
    if(!pending.length)return results;
    const comparisons=pending.map(({input:{report,option,landBases},key})=>({
      report,option,landBases,samples:COMPARISON,checkpoints:key?{}:undefined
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
    if(key&&(!isCurrent||isCurrent())&&selectionKey(input)===key){
      cache.putSelection(key,result);
      if(!result.incomplete&&result.assessment?.samples>=FINAL)cache.putKey(workbenchCombatKey({...input,...finalForecast,
        landBases:result.proposal.bases}),result.assessment);
    }
    return result;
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
  async recommendWithFilters(method,kind,args,onProgress,isCurrent){
    const snapshot=this.snapshots.get(args.snapshotId),filters=this.getRecommendationFilters()[kind];
    args=pageQueries.recommendationArgs(snapshot.store,args);
    const filtered=selectionFilters.planningStore(snapshot.store,filters);
    const input=kind==='expedition'?expeditionPlanningStore(filtered,args.fleet??2):reserveLandBaseEquipment(filtered,args.landBaseEquipmentIds);
    const result=await this.recommendations.run(method,input,{...args,automaticFilters:filters,
      ...(kind==='normal'?{includeSaury:this.getSauryUiEnabled()}: {})},onProgress,isCurrent);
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
    return output;
  }
  async recommendNormalEquipment(args,onProgress,isCurrent){
    const snapshot=this.snapshots.get(args.snapshotId);
    const original=args.landBases!==undefined?args.scheme:null;
    args={...this.equipmentRecommendationArgs(snapshot.store,args),automaticFilters:this.getRecommendationFilters().normal,includeSaury:this.getSauryUiEnabled()};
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
    const result=pageQueries.verifyConstraints(await this.recommendations.run('recommendNormalEquipment',input,args,onProgress,isCurrent),args,true);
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
    return {snapshotId:args.snapshotId,...pageQueries.verifyConstraints(await this.recommendations.run('recommendExpeditionEquipment',input,args,onProgress,isCurrent),args,true)};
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
  newJob(affectedIds){
    const job={jobId:crypto.randomUUID(),source:'panel',state:'accepted',createdAt:nowIso(),updatedAt:nowIso(),
      events:[],progress:null,result:null,error:null,partialApplied:false,verified:false,affectedShipIds:affectedIds};
    this.jobs.set(job.jobId,job);this.activeJobId=job.jobId;
    this.saveJobState(job);return job;
  }
  async finishJob(job,scheme,beforeFingerprint,options={}){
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
    const job=this.newJob(targets);
    return this.finishJob(job,scheme,beforeFingerprint,options);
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
  async dispose(){this.disposed=true;this.workbenchCombatCache?.clear();this.sortieEventTarget?.removeEventListener?.('game.response',this.onSortieResponse);
    this.sortieEventTarget?.removeEventListener?.('game.start',this.onSortieSessionStart);
    this.sortieEventTarget?.removeEventListener?.('game.request',this.onQuestRequest);
    if(this.activeJobId)this.controller.stop();await this.recommendations.dispose();if(this.bridge)await this.bridge.close();await this.questProgress.pending;this.controller.dispose();}
}
module.exports={FleetAdvisorService,observedState};
