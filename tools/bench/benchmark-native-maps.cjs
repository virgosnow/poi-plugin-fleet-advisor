#!/usr/bin/env node
'use strict';
// Offline only. Capture once in the parent; never send the source module to a worker.
// node tools/bench/benchmark-native-maps.cjs (--source <absolute module> | --synthetic)
//   --output <new absolute file> [--mode both|js|native|opening|summary|devices|compare] [--dir <build dir>] [--gpu 0|1] [--parallel] [--only 1-1,5-6:gauge2]
//   --parallel --mode compare [--repeat 3] [--assessments] [--scores] compares JS, legacy and waves.
//   --parallel --mode devices --waves [--assessments] [--scores] checks all backends.
//   --parallel --mode compare --incremental --scores --assessments compares JS, FAI1 and FAI2.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {parseArgs,isDeepStrictEqual}=require('node:util');
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const threads=6,now=()=>performance.now(),round=n=>Math.round(n*100)/100;

function numericStats(stats){
  const result={reasons:{}};
  for(const name of ['batches','items','cpu','gpu','js','branches','advanced','frames','continued','skippedSteps','summaryFrames','pooledFrames','reusedRows','sentBytes','receivedBytes','prepareMs','exchangeMs','checkMs','fallbackMs'])
    if(Number.isFinite(stats[name]))result[name]=round(stats[name]);
  for(const [code,count] of Object.entries(stats.reasons||{}))
    if(/^[a-z][a-z0-9_-]{0,47}$/i.test(code)&&Number.isSafeInteger(count))result.reasons[code]=count;
  for(const name of ['members','packMs','residentFrames','reusedWords','literalWords','damageRows','damageHits','attackRows','attackHits',
    'nodeHits','nodeBuilds','templateHits','templateBuilds','tableRefs','tableLoads','aviationRows','aviationHits','groundRows','groundHits'])
    if(Number.isFinite(stats[name]))result[name]=round(stats[name]);
  for(const name of ['widths','workloads'])if(stats[name])result[name]=Object.fromEntries(
    Object.entries(stats[name]).filter(([width,count])=>/^\d+$/.test(width)&&Number.isSafeInteger(count)));
  if(stats.assessment)result.assessment=numericStats(stats.assessment);
  if(stats.scores){
    result.scores={};
    for(const name of ['batches','candidates','hulls','uniqueHulls','groups','rows','hits','contextualHits','misses','errors','sentBytes','receivedBytes','prepareMs','exchangeMs','checkMs',
      'binds','bindHits','projectionBuilds','projectionHits','projectionMisses','slotBuilds','slotHits','nativeSlots'])
      if(Number.isFinite(stats.scores[name]))result.scores[name]=round(stats.scores[name]);
  }
  return result;
}

// Use the real service worker entry point, but wrap its payload so requiring
// recommendation_worker doesn't also auto-start a second recommendation.
async function searchWorker({filename,request,native}){
  const started=now(),{runRecommendation}=require(filename);
  const progress=request.emitProgress?progress=>parentPort.postMessage({progress}):undefined;
  let driver,stats,message;
  try{
    if(native?.assessments)request.args={...request.args,batchAssessments:true};
    if(native?.parallel){
      // This coordinator exits after one search. No change to the installed
      // worker, the serial baseline, or the host's module registry.
      stats=require('../../native/combat/victory.cjs').victoryStats();
      const pool=require('../../src/infrastructure/workers/recommendation_pool');
      pool.RecommendationPool=require('../../native/combat/victory_pool.cjs').parallelPool(native,stats);
    }else if(native){
      const {RecommendationPool}=require('../../src/infrastructure/workers/recommendation_pool');
      const run=RecommendationPool.prototype.run;
      driver=require('../../native/combat/victory.cjs').createVictoryDriver(native);
      stats=driver.stats;
      // This prototype belongs only to this one-shot coordinator worker. The
      // pool's child workers, forecasts, and JS control are all unmodified.
      RecommendationPool.prototype.run=function(batch,fallback,onProgress){
        if(!batch.kind.startsWith('boss-'))return run.call(this,batch,fallback,onProgress);
        return driver.run(this.store,batch,(subset=batch)=>{
          // The original local closure captures the *whole* generator step.
          // A small fallback subset must not evaluate that step a second time.
          const local=subset===batch?fallback:()=>require('../../src/recommendation/index')
            .recommendationBatch(this.store,{...subset,serial:true},onProgress);
          return run.call(this,subset,local,onProgress);
        });
      };
    }
    message=await runRecommendation(request,started,progress);
    if(stats&&message.ok)message.profile.stats=numericStats(stats);
  }finally{await driver?.close();}
  // RecommendationWorker terminates the coordinator as soon as it receives
  // the response. Close the resident driver before sending even an error.
  parentPort.postMessage(message);
}

function scenarios(only){
  const {maps}=require('../../data/normal_route_guides.json');
  const all=Object.entries(maps).filter(([key,map])=>map.target==='boss'||key==='1-6')
    .map(([key,{target,phase}])=>({key,area:key.split(':')[0],target,phase:phase||null}));
  if(only===undefined)return all;
  const keys=only.split(',').map(s=>s.trim());
  if(keys.some(k=>!all.some(q=>q.area===k||q.key===k)))throw Error('Invalid selection');
  return all.filter(q=>keys.includes(q.key)||keys.includes(q.area));
}

function options(){
  const text={type:'string'};
  const flag={type:'boolean'};
  const {values:{source,synthetic,dir,output,only,gpu,mode,parallel,waves,assessments,scores,repeat,tables,incremental}}=parseArgs({options:{
    source:text,synthetic:flag,parallel:flag,waves:flag,assessments:flag,scores:flag,tables:flag,incremental:flag,repeat:{...text,default:'1'},
    dir:text,output:text,only:text,gpu:text,mode:{...text,default:'both'}
  }});
  if(!!synthetic===(source!==undefined)||source!==undefined&&!path.isAbsolute(source)||
    !output||!path.isAbsolute(output)||!['both','js','native','opening','summary','devices','compare'].includes(mode)||
    !/^[1-9]$/.test(repeat)||repeat!=='1'&&mode!=='compare'||
    (incremental||tables||waves||assessments||scores||mode==='compare')&&(!parallel||['opening','summary'].includes(mode))||
    mode!=='js'&&!dir||gpu!==undefined&&!['0','1'].includes(gpu)||parallel&&(mode==='js'||gpu!==undefined&&mode==='summary')||
    mode==='devices'&&(!parallel||gpu!==undefined))throw Error('Invalid options');
  const modes=mode==='compare'?['js','legacy','native']:mode==='devices'?['js','native','gpu0','gpu1']:mode==='summary'?['js','compact','summary','native']:
    mode==='opening'?['js','full','native']:mode==='both'?['js','native']:[mode];
  const selected=scenarios(only);
  return {source,output,cases:Array.from({length:Number(repeat)},(_,round)=>selected.map(q=>({...q,round}))).flat(),modes,
    native:{dir:dir&&path.resolve(dir),gpu:gpu===undefined?null:Number(gpu),threads,parallel,
      waves:!!waves||!!tables||!!incremental||mode==='compare',nativeTables:!!tables||!!incremental,
      incremental:!!incremental,assessments:!!assessments,scores:!!scores}};
}

function syntheticInput(){
  const {inventory}=require('./benchmark-normal-synthetic.cjs');
  return {store:inventory(name=>require(path.resolve(__dirname,'../..',name))),
    settings:require('../../src/config/computation_settings').normalize(),
    filters:require('../../src/config/recommendation_filters').normalize(),saury:false};
}

function profileMetrics(report){
  const {summarize}=require('../../src/shared/performance_trace');
  const {stages,counters}=summarize(report);
  const bossMs=stages.reduce((sum,row)=>sum+(row.name.startsWith('batch.boss-')?row.ms:0),0);
  return {searchMs:round(report.elapsedMs+report.teardownMs),bossMs:round(bossMs),
    stages:Object.fromEntries(stages.map(({name,ms})=>[name,round(ms)])),
    hit:counters['cache.result.hit']||0,miss:counters['cache.result.miss']||0,
    ...(report.stats?{stats:report.stats}:{})};
}

function routeMetrics({routeKey,questPlan:plan,combat,rates},preview){
  // Both sources are per departure, NOT conditional on reaching the boss.
  // The independent final workbench forecast can have a different sample count.
  return {routeKey,preview,combat:combat?.status??null,samples:combat?.diagnostics?.journeys?.samples??combat?.samples??null,
    timedOut:combat?.reasonCode==='timeBudgetExceeded'||!!combat?.refinementTimedOut,
    objective:plan?.rank??null,planSamples:plan?.samples??null,
    winRate:plan?.winRate??rates?.sVictory??null,arrivalRate:plan?.arrivalRate??rates?.arrival??null,
    forecastS:rates?.sVictory??null,forecastArrival:rates?.arrival??null};
}

async function measure({store,settings,filters,saury},{area,phase,target},native){
  const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
  const {Controller}=require('../../src/application/controller');
  const getStore=()=>store,controller=new Controller({getStore});
  const row={err:null},identities=[];
  let storageDir,service,start,stage='setup';
  try{
    // A fresh service also isolates the in-memory workbench combat cache.
    storageDir=fs.mkdtempSync(path.join(os.tmpdir(),'fa-map-'));
    service=new FleetAdvisorService({getStore,controller,storageDir,eventTarget:null,
      createRecommendationWorker(filename,{workerData:request}){
        if(request.method!=='recommendNormalFleet')return new Worker(filename,{workerData:request});
        return new Worker(__filename,{workerData:{filename,request,native}});
      }});
    await service.cacheReady;
    service.computationSettings={...settings,threads};
    service.recommendationFilters=filters;
    service.sauryUiEnabled=saury;
    service.recommendations.getDiagnostics=()=>({level:'stages'});
    service.recommendations.onProfile=report=>{
      if(report.method==='recommendNormalFleet')Object.assign(row,profileMetrics(report));
    };
    stage='snapshot';start=now();
    const {snapshotId}=service.createSnapshot();
    const searchStart=now();row.snapMs=round(searchStart-start);
    stage='recommend';
    const result=await service.recommendNormalWithCombat({snapshotId,area,phase:phase||undefined,target,
      fleet:1,airGoal:'superiority',fixedShipIds:[],excludedShipIds:[],heldSlots:[]});
    const previewStart=now();
    row.postMs=round(previewStart-searchStart-row.searchMs);
    stage='preview';
    const recommendations=result.recommendations||[];
    const previews=recommendations.map(({scheme})=>{
      try{controller.preview('fleet',scheme);return true;}catch{return false;}
    });
    const end=now();row.ms=round(end-start);row.previewMs=round(end-previewStart);
    stage='metrics';
    const routes=recommendations.map((rec,i)=>routeMetrics(rec,previews[i]));
    const first=routes[0];
    Object.assign(row,{count:routes.length,invalid:previews.filter(ok=>!ok).length,
      estimated:routes.filter(r=>r.combat==='estimated').length,selected:result.selectedRouteKey??null,
      combat:first?.combat??null,samples:first?.samples??null,win:first?.winRate??null,arrival:first?.arrivalRate??null,routes});
    if(row.hit||!row.stages||native&&!row.stats)row.err='instrumentation';
    for(const {scheme,landBases,questPlan} of recommendations)identities.push({ships:scheme.ships.map(s=>s.id),
      equipment:scheme.ships.map(s=>[s.slots,s.ex]),bases:landBases??[],
      outcome:[questPlan?.winRate,questPlan?.arrivalRate,questPlan?.samples]});
  }catch(error){
    if(process.env.FA_MAP_TRACE==='1')console.error('Benchmark failure:',stage,error.name,
      error.stack?.split('\n').filter(s=>s.trim().startsWith('at ')).slice(0,3));
    row.err=stage;
    if(start!==undefined)row.ms=round(now()-start);
  }finally{
    try{await service?.dispose();}catch{row.err||='dispose';}
    if(storageDir)try{fs.rmSync(storageDir,{recursive:true,force:true,maxRetries:3});}catch{row.err||='cleanup';}
  }
  return {row,identities};
}

function compare(js,native){
  if(js.row.err||native.row.err)return null;
  // Compare all recommendations in rank order; never export even a hash of an ID.
  const same=key=>isDeepStrictEqual(js.identities.map(r=>r[key]),native.identities.map(r=>r[key]));
  return {sameRoutes:isDeepStrictEqual(js.row.routes.map(r=>r.routeKey),native.row.routes.map(r=>r.routeKey)),
    sameShips:same('ships'),sameEquipment:same('equipment'),sameBaseEquipment:same('bases'),sameOutcome:same('outcome')};
}

async function main(){
  const {source,output,cases,modes,native}=options();
  const {resources}=require('../../src/config/computation_settings');
  if(resources({threads}).effectiveThreads!==threads)throw Error('Need six threads');
  const fd=fs.openSync(output,'wx',0o600);
  try{
    const input=source?await require(source).capture():syntheticInput();
    const unchanged=structuredClone(input.store);
    const {currentPhase}=require('../../src/domain/routes/route_plans');
    const devices=modes.includes('gpu0');
    if(devices&&(await require('../../native/combat/runner.cjs').listDevices(native.dir)).length<2)
      throw Error('Two OpenCL devices required');
    for(const [index,q] of cases.entries()){
      const line={...q,current:!q.phase||q.phase===currentPhase(q.area,input.store),threads,gpu:native.gpu,
        ...(native.parallel?{parallel:true,stageTimes:'summed-worker-ms'}:{})};
      const runs=new Map(),compareMode=modes.includes('legacy');
      // Rotate all three methods between repeated measurements on one snapshot.
      const shift=devices?index%3:0,offset=q.round%3;
      const order=compareMode?[...modes.slice(offset),...modes.slice(0,offset)]:
        shift?['js',...modes.slice(1+shift),...modes.slice(1,1+shift)]:modes;
      if(devices||compareMode)line.order=order;
      if(native.waves||native.assessments||native.scores)line.features={waves:native.waves,assessments:native.assessments,scores:native.scores,
        ...(native.nativeTables?{nativeTables:true,baseline:native.incremental?'FAI1':'waves'}:{}),
        ...(native.incremental?{incremental:true}:{})};
      for(const mode of order){
        const gpu=mode.startsWith('gpu')?Number(mode.slice(3)):native.gpu;
        const result=await measure(input,q,mode==='js'?null:{...native,gpu,reuseOpening:mode!=='full',
          ...(mode==='legacy'?(native.incremental?{incremental:false}:native.nativeTables?{nativeTables:false}:
            {waves:false,scores:false,assessments:false}):{}),
          aggregate:mode!=='compact',pool:modes.includes('summary')&&mode==='native'});
        if(!isDeepStrictEqual(input.store,unchanged))throw Error('Snapshot changed');
        line[mode]=result.row;runs.set(mode,result);
        const {err,ms,count,invalid}=result.row;
        if(err||invalid)process.exitCode=1;
        console.error(q.key,mode,err||'ok',ms??'-','ms',count??'-','plans');
      }
      const js=runs.get('js');
      for(const [mode,result] of runs)if(js&&mode!=='js'){
        const checks=compare(js,result);
        const field=mode==='native'?'compare':'compare'+mode[0].toUpperCase()+mode.slice(1);
        line[field]=checks;
        if(!checks||!Object.values(checks).every(Boolean)||js.row.selected!==result.row.selected||
          !isDeepStrictEqual(js.row.routes,result.row.routes))process.exitCode=1;
      }
      fs.writeFileSync(fd,JSON.stringify(line)+'\n');
    }
  }finally{fs.closeSync(fd);}
}

if(!isMainThread)searchWorker(workerData).catch(()=>parentPort.postMessage({ok:false,error:{message:'Offline worker failed'}}));
else if(require.main===module)main().catch(()=>{
  // Exceptions can contain account information, raw inputs, or local paths.
  console.error('Check --source <absolute module> or --synthetic, --output <new absolute file>, --dir <native build>, --mode both|js|native|opening|summary|devices|compare, --gpu 0|1, --parallel, --waves, --tables, --incremental, --assessments, --scores, --repeat 1..9, --only <map[,map:phase]>, and six available CPUs.');
  process.exitCode=1;
});
