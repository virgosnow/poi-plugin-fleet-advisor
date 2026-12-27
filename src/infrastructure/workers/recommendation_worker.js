'use strict';
const workerStarted=performance.now();
const perf=require('../../shared/performance_trace');
const {trackWork}=require('../update_gate');
const reapingDiagnostics=require('../../shared/reaping_diagnostics');
const {Worker,isMainThread,parentPort,workerData}=require('worker_threads');
const METHODS=new Set(['recommendNormalFleet','recommendNormalEquipment','recommendExpeditionFleet','recommendExpeditionEquipment','recommendPracticeFleet','assessPracticeCombat','assessWorkbenchCombat','compareWorkbenchRoutes','selectWorkbenchLandBaseCombat']);
const cancelled=()=>Object.assign(Error('推荐计算已取消'),{code:'RECOMMENDATION_CANCELLED'});

// The existing worker computes success while ONE child computes great success.
// No idle third coordinator, and only the owner persists shared cache tables.
async function parallelExpeditionGoals(store,args,{scope=fn=>fn(),cache={},onProgress,createWorker=(file,options)=>new Worker(file,options)}={}){
  const worker=createWorker(__filename,{workerData:{kind:'expedition-goal',store,args:{...args,goal:'great'},
    cacheDirectory:cache.cacheDirectory,version:cache.version,cacheMaxBytes:cache.cacheMaxBytes}});
  const pending=new Promise((resolve,reject)=>{
    let settled=false;
    const finish=(error,message)=>{if(settled)return;settled=true;error?reject(error):resolve(message);};
    worker.once('message',message=>finish(message.ok?null:Object.assign(Error(message.error.message),message.error),message));
    worker.once('error',error=>finish(error));
    worker.once('exit',code=>finish(Error(`远征计算线程提前退出（${code}）`)));
  });
  // A local failure must still stop/drain the child without an unhandled rejection.
  pending.catch(()=>{});
  try{
    const success=scope(()=>require('../../recommendation/index').recommendExpeditionFleet(store,{...args,goal:'success'},onProgress));
    onProgress?.({stage:'expedition-wait'});
    const message=await pending;
    cache.mergeEquipmentEntries?.(message.equipment||[]);
    cache.mergeHullEntries?.(message.hulls||[]);
    return {success,great:message.result};
  }finally{await worker.terminate();}
}

if(!isMainThread&&workerData?.kind==='expedition-goal'){
  try{
    const {CalculationCache,withCalculationCache}=require('../../shared/calculation_cache');
    const {RecommendationCache}=require('../cache/recommendation_cache');
    const storage=workerData.cacheDirectory?new RecommendationCache(workerData.cacheDirectory,{version:workerData.version,maxBytes:workerData.cacheMaxBytes}):null;
    if(storage)storage.write=()=>{};
    const cache=storage?new CalculationCache(storage):null;
    const calculate=()=>require('../../recommendation/index').recommendExpeditionFleet(workerData.store,workerData.args);
    const result=cache?withCalculationCache(cache,calculate,{flush:false}):calculate();
    parentPort.postMessage({ok:true,result,equipment:cache?.equipmentEntries()||[],hulls:cache?.hullEntries()||[]});
  }catch(e){parentPort.postMessage({ok:false,error:{message:e.message,code:e.code,stack:e.stack}});}
}

// Pure calculations only: snapshots cross the thread boundary, never the live
// controller, game bridge or account-storage service.
async function runRecommendation(workerData,started=workerStarted,onProgress){
  const progress=typeof onProgress==='function'?value=>{try{onProgress(value);}catch(_){/* Progress must not interrupt a calculation. */}}:undefined;
  const trace=workerData.diagnostics?new perf.PerformanceTrace(workerData.diagnostics):null;
  if(trace)trace.stages.push({name:'worker.load',ms:performance.now()-started});
  const report=status=>trace?{version:1,status,level:trace.level,method:workerData.method,
    area:workerData.args?.area||null,phase:workerData.args?.phase||null,
    workerMs:performance.now()-started,stages:trace.stages,...trace.snapshot(),
    children:trace.children,dispatch:trace.dispatch,implementation:trace.implementation||null,
    runtime:{plugin:require('../../../package.json').version,node:process.versions.node,v8:process.versions.v8,
      execution:process.type==='utility'?'utility-process':'worker-thread',
      ...(process.type==='utility'?{peakRssMiB:process.resourceUsage().maxRSS/1024}:{})}}:undefined;
  const execute=async()=>{
  try{
    if(!METHODS.has(workerData.method))throw Error('Unsupported recommendation method');
    progress?.({stage:workerData.method.includes('Equipment')?'equipment':workerData.method==='recommendExpeditionFleet'?'expedition':workerData.method==='recommendPracticeFleet'?'practice':'prepare'});
    const workerAssessment=args=>require('../../application/combat_assessment').assessCombat({...args,timeBudgetMs:500});
    const result=workerData.method==='assessPracticeCombat'?
      require('../../application/practice_combat').assessPracticeCombat(workerData.store,workerData.args):
      workerData.method==='compareWorkbenchRoutes'?
      workerData.args.comparisons.map(input=>{
        try{
          const result=workerAssessment({...input,store:workerData.store});
          return result.status==='estimated'&&input.checkpoints?{...result,checkpoints:input.checkpoints}:result;
        }catch(error){return {status:'unknown',reasons:[error.message||'战况暂无法计算']};}
      }):
      workerData.method==='assessWorkbenchCombat'?
      workerAssessment({...workerData.args,store:workerData.store}):
      workerData.method==='selectWorkbenchLandBaseCombat'?
        require('../../application/land_base_combat_choice').createLandBaseCombatSelector({assess:workerAssessment,finalize:true})({...workerData.args,store:workerData.store}):
      workerData.method==='recommendNormalFleet'?await require('../cache/recommendation_cache').cachedRecommendationAsync(
      workerData.cacheDir,workerData.method,workerData.store,workerData.args,async(scope,cache)=>{
        const {pool,recommend}=perf.stage('search.setup',()=>{
          const {RecommendationPool}=require('./recommendation_pool');
          return {pool:new RecommendationPool(workerData.store,{...cache,
            size:require('../../config/computation_settings').resources(workerData.settings).effectiveThreads}),
          recommend:require('../../recommendation/index').recommendNormalFleetParallel};
        });
        try{
          // Promotion changes parallelism only at batch boundaries. Do not
          // restart a search or repartition a partially measured seed series.
          if(workerData.foregroundThreads){
            const port=isMainThread?process.parentPort:parentPort;
            port?.once('message',message=>{
              if((isMainThread?message.data:message)==='foreground')workerData.promoted=true;
            });
          }
          const result=await recommend(workerData.store,workerData.args,(batch,fallback)=>{
            if(workerData.promoted)pool.size=workerData.foregroundThreads;
            return pool.run(batch,fallback,progress);
          },scope,progress);
          await perf.stageAsync('workers.flush',()=>pool.flush());return result;
        }
        finally{await perf.stageAsync('workers.dispose',()=>pool.dispose());}
      },workerData.settings):workerData.method==='recommendExpeditionFleet'?
      await require('../cache/recommendation_cache').cachedExpeditionRecommendationAsync(workerData.cacheDir,workerData.store,workerData.args,
        (args,scope,cache)=>perf.stageAsync('batch.expedition',()=>require('../../config/computation_settings').resources(workerData.settings).effectiveExpeditionThreads===1?
          scope(()=>require('../../recommendation/index').recommendExpeditionGoals(workerData.store,args,progress)):
          parallelExpeditionGoals(workerData.store,args,{scope,cache,onProgress:progress})),workerData.settings):
      require('../cache/recommendation_cache').cachedRecommendation(workerData.cacheDir,
      workerData.method,workerData.store,workerData.args,
      ()=>perf.stage('search.sync',()=>{
        const {method,store,args}=workerData,proposal=require('../../recommendation/index')[method](store,args);
        // One-shot processes are expensive. Finish the displayed practice
        // forecast in this worker, including on equipment-only refits.
        if(method!=='recommendPracticeFleet'||!args.includeForecast||!proposal.enemyKnown)return proposal;
        const practiceCombat=require('../../application/practice_combat').assessPracticeCombat(store,{
          scheme:proposal.scheme,opponent:args.opponent,ownFormation:args.ownFormation
        });
        return {...proposal,practiceCombat};
      }),workerData.settings);
    if(workerData.method==='assessWorkbenchCombat'&&workerData.args.checkpoints&&result.status==='estimated'&&
      result.samples===require('../../domain/combat/forecast_samples').COMPARISON)result.checkpoints=workerData.args.checkpoints;
    progress?.({stage:'finalize'});
    return {ok:true,result,profile:report('success')};
  }catch(e){return {ok:false,error:{message:e.message,code:e.code,details:e.details,stack:e.stack},profile:report('error')};}
  };
  return trace?trace.run(execute):execute();
}
if(!isMainThread&&workerData?.kind==='fleet-recommendation')
  void runRecommendation(workerData,workerStarted,workerData.emitProgress?progress=>parentPort.postMessage({progress}):undefined).then(message=>parentPort.postMessage(message));

class RecommendationWorker {
  constructor({createWorker=(filename,options)=>new Worker(filename,options),cacheDir,getSettings=()=>undefined,
    getDiagnostics=()=>perf.options(),onProfile,prepareWorker,releaseWorker,waitForRelease,idleMs=60000,updateGate}={}){
    this.createWorker=createWorker;this.cacheDir=cacheDir;this.pending=Promise.resolve();this.active=null;this.closed=false;
    this.getSettings=getSettings;this.queued=0;this.generation=0;
    this.getDiagnostics=getDiagnostics;this.onProfile=onProfile;this.lastProfile=null;
    this.prepareWorker=prepareWorker;this.releaseWorker=releaseWorker;this.warmEnabled=false;this.updateGate=updateGate;
    this.waitForRelease=waitForRelease;this.idleMs=idleMs;this.warmVersion=0;this.background=new Set();
  }
  isIdle(){
    return !this.closed&&!this.active&&!this.queued&&!this.background.size&&!this.cleanupFailure&&!this.warmFailure;
  }
  async backgroundWork(operation,kind='worker_exit'){
    return trackWork(this.updateGate,operation,kind,this.background);
  }
  // An unsuccessful kill is not proof of exit. Keep a separate lease after
  // reporting the error, until exit notification or a successful cleanup retry.
  unconfirmed(key,error,wait,worker){
    if(this[key])return;
    const gate=this.updateGate;
    const release=gate&&!gate.closed&&!gate.isHeld?gate.enter('worker_exit'):null;
    const failure=this[key]={worker,error,confirm:()=>{
      if(this[key]===failure){this[key]=null;release?.();}
    }};
    if(wait)Promise.resolve().then(wait).then(failure.confirm,()=>{/* Fail closed until a confirmed retry. */});
  }
  invalidateSpare(){clearTimeout(this.idleTimer);this.warmVersion++;this.warming=null;}
  async releaseSpare(){
    this.invalidateSpare();
    try{await this.releaseWorker?.();this.warmFailure?.confirm();}
    catch(error){this.unconfirmed('warmFailure',error,this.waitForRelease);throw error;}
  }
  prepare(){
    if(this.closed||!this.warmEnabled||this.queued||this.active||!this.prepareWorker||this.warmFailure)return;
    return this.backgroundWork(()=>this.#prewarm(),'warmup');
  }
  #prewarm(){
    if(this.warming)return this.warming;
    const version=this.warmVersion;
    const current=()=>version===this.warmVersion&&!this.closed&&this.warmEnabled&&!this.queued&&!this.active;
    const task=(async()=>{
      await Promise.resolve();
      if(!current())return;
      let ready;
      try{ready=await this.prepareWorker();}
      catch(error){
        if(error?.code==='RECOMMENDATION_PROCESS_STOP_TIMEOUT')this.unconfirmed('warmFailure',error,this.waitForRelease);
        return;
      }
      if(!current()||ready===false)return;
      clearTimeout(this.idleTimer);
      this.idleTimer=setTimeout(()=>{
        if(current())void this.backgroundWork(()=>this.releaseSpare()).catch(()=>{});
      },this.idleMs);
      this.idleTimer.unref?.();
    })();
    this.warming=task;
    const done=()=>{if(this.warming===task)this.warming=null;};
    task.then(done,done);return task;
  }
  async setWarmEnabled(active){
    if(this.closed)throw cancelled();
    return this.backgroundWork(()=>{
      this.warmEnabled=active===true;
      if(!this.warmEnabled)return this.releaseSpare();
      if(!this.queued&&!this.active&&this.prepareWorker&&!this.warmFailure)return this.#prewarm();
    },active?'warmup':'worker_exit');
  }
  // Cache maintenance uses this same queue, so an older search cannot refill
  // files immediately after the user has cleared them.
  maintain(operation){return this.enqueue(operation,'cache');}
  async enqueue(operation,kind='recommendation'){
    if(this.closed)throw cancelled();
    return trackWork(this.updateGate,()=>this.#queue(operation),kind);
  }
  #queue(operation){
    this.queued++;
    const task=this.pending.then(()=>{
      if(this.closed)throw cancelled();
      if(this.warmFailure)throw this.warmFailure.error;
      return operation();
    });
    const tracked=task.finally(()=>{this.queued--;this.prepare();});
    this.pending=tracked.catch(()=>{});return tracked;
  }
  // Speculative work owns no draft or public snapshot. The first exact
  // foreground match takes ownership, including progress and cancellation.
  async precomputeNormal(store,args,isCurrent){
    if(!this.isIdle()||this.idleSearch||!this.cacheDir||!isCurrent())return;
    const job={store,args,isCurrent};
    const current=()=>!job.stopped&&(!job.isCurrent||job.isCurrent());
    const progress=value=>job.onProgress?.(value);
    this.idleSearch=job;
    try{
      job.promise=trackWork(this.updateGate,()=>this.#schedule('recommendNormalFleet',store,args,progress,current,true),'warmup');
      await job.promise;
    }finally{if(this.idleSearch===job)this.idleSearch=null;}
  }
  stopPrecompute(){
    const job=this.idleSearch;
    if(!job)return;
    job.stopped=true;this.idleSearch=null;
    if(this.active?.idle)void this.active.cancel();
  }
  async run(method,store,args,onProgress,isCurrent){
    if(this.closed)throw cancelled();
    if(!METHODS.has(method))throw Error('Unsupported recommendation method');
    const kind=method.startsWith('recommend')?'recommendation':'forecast';
    return trackWork(this.updateGate,()=>this.#schedule(method,store,args,onProgress,isCurrent),kind);
  }
  #schedule(method,store,args,onProgress,isCurrent,idle=false){
    const job=this.idleSearch;
    if(!idle&&job){
      const {snapshotId,...options}=args;
      let current=false;
      try{current=job.isCurrent();}catch(_){/* A closing page cannot donate a job. */}
      if(method==='recommendNormalFleet'&&current&&(!isCurrent||isCurrent())&&
        JSON.stringify(options)===JSON.stringify(job.args)&&JSON.stringify(store)===JSON.stringify(job.store)){
        this.idleSearch=null;
        job.isCurrent=isCurrent;job.onProgress=onProgress;
        if(this.active?.idle){
          this.active.isCurrent=isCurrent;
          const {worker}=this.active;
          try{
            if(worker.promote)worker.promote();
            else worker.postMessage?.('foreground');
          }catch(_){/* A completed worker no longer needs promotion. */}
        }
        return job.promise;
      }
      this.stopPrecompute();
    }
    // A new foreground request must not wait for a superseded background
    // forecast. Reap only that stale job; keep the queue and other jobs intact.
    if(this.active?.isCurrent){
      let current=false;try{current=this.active.isCurrent();}catch(_){/* A failed freshness check is stale. */}
      if(!current)void this.active.cancel();
    }
    const requested=this.getDiagnostics(),diagnostics=requested?{level:requested.level==='modules'?'modules':'stages'}:null;
    const queuedAt=diagnostics?performance.now():0,generation=this.generation;
    // Serialize heavy work from different tabs/MCP callers to avoid CPU spikes.
    return this.#queue(()=>{
      if(generation!==this.generation||isCurrent&&!isCurrent())throw cancelled();
      return new Promise((resolve,reject)=>{
        const settings=require('../../config/computation_settings').normalize(this.getSettings());
        let foregroundThreads;
        if(idle&&this.idleSearch){
          const {effectiveThreads}=require('../../config/computation_settings').resources(settings);
          if(effectiveThreads>2)foregroundThreads=effectiveThreads;
          settings.threads=Math.min(2,effectiveThreads);
        }
        const started=diagnostics?performance.now():0;
        this.invalidateSpare();
        const worker=this.createWorker(__filename,{workerData:{kind:'fleet-recommendation',method,store,args,cacheDir:this.cacheDir,settings,...(foregroundThreads?{foregroundThreads}:{}),diagnostics,emitProgress:typeof onProgress==='function'}});
        let finishing=false,received=false,wasCancelled=false,completion;
        const active={worker,isCurrent,idle,cancel:()=>{wasCancelled=true;return finish(cancelled());}};
        const finish=(reason,result,message)=>{
          if(finishing)return completion;finishing=true;
          completion=(async()=>{
            const receivedAt=performance.now();
            const reap=diagnostics?{...(message?{resultReceivedAt:Date.now()}:{}),terminateRequestedAt:Date.now()}:null;
            const lag=diagnostics?reapingDiagnostics.lagMonitor():null;
            try{
              // Reap before the next request or maintenance: no orphan workers,
              // late writes after clear, or accumulating per-search heaps.
              await worker.terminate();
              // Native Worker.terminate resolves on exit. The remote host also
              // supplies an independent, listener-loss-safe exit receipt.
              if(typeof worker.waitForExit==='function')await worker.waitForExit();
            }catch(error){
              if(reap)reap.error=error;
              this.closed=true;reason=Object.assign(Error(error?.message||'计算进程回收失败'),error);
              this.unconfirmed('cleanupFailure',reason,typeof worker.waitForExit==='function'?()=>worker.waitForExit():null,worker);
            }
            const teardownMs=performance.now()-receivedAt;
            let reaping;
            if(reap){
              Object.assign(reap,{terminateFinishedAt:Date.now(),waitMs:teardownMs,maxLagMs:lag.stop()});
              let main;try{const value=worker.getReapingDiagnostics?.();main=typeof value==='string'?JSON.parse(value):value;}catch(_){reap.diagnosticsError=true;}
              reaping=reapingDiagnostics.combine(main,reap);
            }
            if(diagnostics&&(message?.profile||reaping)){
              const elapsedMs=receivedAt-started;
              this.lastProfile={...message?.profile||{status:'error',level:diagnostics.level,method,area:args?.area,phase:args?.phase,stages:[]},
                ...(reason?{status:'error'}:{}),
                elapsedMs,queueMs:started-queuedAt,
                ...(message?.profile?{startupAndTransferMs:Math.max(0,elapsedMs-message.profile.workerMs)}:{}),
                teardownMs,...reaping?{reaping}:{}};
              perf.publish(this.lastProfile);
              try{await this.onProfile?.(this.lastProfile);}catch(_){/* Diagnostics never fail a recommendation. */}
            }
            if(this.active===active)this.active=null;
            if(this.cleanupFailure)reject(this.cleanupFailure.error);
            else if(wasCancelled)reject(cancelled());else if(reason)reject(Object.assign(Error(reason.message||String(reason)),reason));
            else resolve(result);
          })();
          return completion;
        };
        this.active=active;
        worker.on('message',message=>{
          if(ArrayBuffer.isView(message)){
            try{message=require('v8').deserialize(message);}
            catch(error){received=true;return void finish(error);}
          }
          if(message?.progress){if(!finishing)try{onProgress?.(message.progress);}catch(_){}return;}
          received=true;
          if(!message||typeof message.ok!=='boolean')return void finish(Error('推荐进程返回了无效结果'));
          void finish(message.ok?null:message.error||Error('推荐计算失败'),message.result,message);
        });
        worker.once('error',e=>{if(!received)void finish(e);});
        worker.once('exit',code=>{
          if(this.cleanupFailure?.worker===worker)this.cleanupFailure.confirm();
          if(!received)void finish(Error('推荐计算提前退出（'+code+'）'));
        });
        try{worker.start?.();}catch(error){void finish(error);}
      });
    });
  }
  // Only reap an already-invalidated UI request. An active MCP request or a
  // current request from another page must never be cancelled by this action.
  async cancelStale(request){
    if(this.closed)return false;
    return this.backgroundWork(async()=>{
      const active=this.active;
      if(!active?.isCurrent||request&&request!==active.isCurrent)return false;
      let current=false;try{current=active.isCurrent();}catch(_){/* invalid freshness is stale */}
      if(current||this.active!==active)return false;
      await active.cancel();
      if(this.cleanupFailure)throw this.cleanupFailure.error;
      return true;
    });
  }
  cancel(){return this.backgroundWork(()=>this.cancelOwned());}
  async cancelOwned(){
    this.generation++;
    // A warm process can be waiting for its handshake; releasing it is what
    // settles prepareWorker, so never await the prewarm promise first.
    const results=await Promise.allSettled([this.active?.cancel(),this.releaseSpare()]);
    const failure=this.cleanupFailure;
    if(failure){
      await failure.worker.terminate();
      if(typeof failure.worker.waitForExit==='function')await failure.worker.waitForExit();
      failure.confirm();
    }
    const failed=results.find(row=>row.status==='rejected');if(failed)throw failed.reason;
  }
  async dispose(){
    this.closed=true;this.warmEnabled=false;
    const gate=this.updateGate,release=gate&&!gate.closed&&!gate.isHeld?gate.enter('worker_exit'):null;
    try{
      const results=await Promise.allSettled([this.cancelOwned(),this.pending,...this.background]);
      const failed=results.find(row=>row.status==='rejected');if(failed)throw failed.reason;
      if(this.warmFailure)throw this.warmFailure.error;
    }finally{release?.();}
  }
}
module.exports={RecommendationWorker,parallelExpeditionGoals,runRecommendation};
