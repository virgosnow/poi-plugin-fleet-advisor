'use strict';
const {Runner}=require('./runner.cjs');
const {routeTemplates}=require('./route_templates.cjs');
const {openingGroup}=require('./route_opening.cjs');
const {evaluateSeries,unsupported}=require('./route_series.cjs');
const {createCombatAssessment}=require('../../src/application/combat_assessment');
const {sampleOutcome,stages}=require('../../src/recommendation/boss_victory');
const plans=require('../../src/domain/routes/route_plans');
const {profileForRoute}=require('../../src/domain/routes/sortie_profile');

// Called only by the offline benchmark. The production assessment performs
// all reachability, branch-set and base-allocation checks before handing over.
function routeInput(store,batch,index){
  const input=batch.inputs[index];
  const assess=createCombatAssessment({plans,profileForRoute,evaluate:(store,scheme,profile,options)=>
    ({store,scheme,profile,options})});
  const comparison=batch.kind==='assessment';
  const value=assess({store,report:input.report,option:input.option??batch.option,landBases:input.landBases,
    conditionalTarget:comparison&&!!input.conditionalTarget,samples:comparison?input.samples:64,
    timeBudgetMs:comparison?input.timeBudgetMs:2500,bypassCache:true});
  return value?.profile?value:null;
}
function victoryStats(){
  return {batches:0,items:0,cpu:0,gpu:0,js:0,branches:0,advanced:0,frames:0,continued:0,skippedSteps:0,
    summaryFrames:0,pooledFrames:0,reusedRows:0,sentBytes:0,receivedBytes:0,
    members:0,widths:{},workloads:{},packMs:0,prepareMs:0,exchangeMs:0,checkMs:0,fallbackMs:0,reasons:{},
    residentFrames:0,reusedWords:0,literalWords:0,damageRows:0,damageHits:0,attackRows:0,attackHits:0,
    nodeHits:0,nodeBuilds:0,templateHits:0,templateBuilds:0,tableRefs:0,tableLoads:0,
    aviationRows:0,aviationHits:0,groundRows:0,groundHits:0};
}
// A dispatch reaching farther before its first wave can prime more verified
// checkpoints. This is only an execution-order hint; openingGroup still tests
// every step, branch, and seed, and results retain their original positions.
function openingDepth(input){
  if(input.basis?.paths?.length!==1)return 0;
  const path=input.basis.paths[0];
  let depth=path.length-1;
  for(const base of input.landBases)for(const node of base?.targets??[]){
    const index=path.indexOf(node);
    if(index>=0)depth=Math.min(depth,index);
  }
  return depth;
}
function candidateWaves(batch,reuse){
  const leaders=[],siblings=[],{items,inputs}=batch;
  let previous,chain;
  for(let start=0;start<items.length;){
    const index=items[start][0],input=inputs[index],seeds=[];
    while(items[start+seeds.length]?.[0]===index&&seeds.length<64)seeds.push(items[start+seeds.length][1]);
    const job={start,index,seeds};
    if(reuse&&input.landBases?.length&&seeds.length<=32&&batch.kind!=='assessment'){
      if(!previous||previous.report!==input.report||chain.seeds.length!==seeds.length||chain.seeds.some((s,i)=>s!==seeds[i])){
        chain={seeds,at:leaders.length,depth:openingDepth(input)};leaders.push(job);
      }else{
        const head=leaders[chain.at],depth=openingDepth(input);
        head.group??=openingGroup(seeds);job.group=head.group;
        if(depth>chain.depth){leaders[chain.at]=job;chain.depth=depth;siblings.push(head);}
        else siblings.push(job);
      }
      previous=input;
    }else{previous=null;leaders.push(job);}
    start+=seeds.length;
  }
  return [leaders,siblings];
}
function createVictoryDriver({dir,gpu,threads=6,signal,scope=fn=>fn(),reuseOpening=true,aggregate=true,pool=false,port,waves=false,nativeTables=false,incremental=false}={}){
  if(incremental&&!nativeTables)throw Error('Incremental inputs require native tables');
  if(waves&&pool)throw Error('Route waves cannot share a resident row pool');
  if(nativeTables&&!waves)throw Error('Native tables require wave transport');
  const stats=victoryStats(),templates=routeTemplates(undefined,{nativeTables,incremental,stats});
  let reference;
  const referenceCompiler=()=>(reference??=routeTemplates()).compiler();
  let runner,backend=gpu==null?'cpu':'gpu',disabled=false;
  function reset(){Object.assign(stats,victoryStats());}
  function acquire(){
    if(backend==='gpu'&&port)return runner??=require('./gpu_queue.cjs').gpuLane(port);
    return runner??=new Runner(dir,['--'+backend,String(backend==='gpu'?gpu:threads)]);
  }
  async function close(){
    if(runner){const old=runner;runner=null;await old.close();}
    templates.clear();reference?.clear();
  }
  async function one(store,batch,index,seeds,group,queue,shared){
    const assessment=batch.kind==='assessment',input=batch.inputs[index],pending=[];
    if(assessment&&(!['comparison','series'].includes(input.mode)||input.adaptive||input.checkpoints||input.dirty||
      input._singleBranch||input.samples===null))throw unsupported('fullAssessment');
    const candidate=scope(()=>routeInput(store,batch,index));
    if(!candidate)throw unsupported('invalidRoute');
    const results=await evaluateSeries(candidate,seeds,{stats,signal,scope,assessment,shared,
      acquire:queue?queue.lane:acquire,wave:queue?.submit,compiler:templates.compiler(),referenceCompiler,maxGroups:64,group,pending,aggregate,pool});
    const readings=assessment?results.map(({status,path,samples,balance,diagnostics})=>({status,path,samples,balance,diagnostics})):
      results.map(r=>sampleOutcome(r.diagnostics,input.basis,input.goal??batch.goal));
    if(readings.some(r=>!r))throw unsupported('outcome');
    signal?.throwIfAborted();
    for(const commit of pending)commit();
    return readings;
  }
  async function runWaves(store,batch,fallback){
    const {waveQueue}=require('./wave_dispatch.cjs');
    const output=new Array(batch.items.length),missing=[];
    function defer(job,reason){
      stats.reasons[reason]=(stats.reasons[reason]||0)+job.seeds.length;
      for(let i=0;i<job.seeds.length;i++)missing.push(job.start+i);
    }
    while(!disabled){
      const queue=waveQueue(acquire,stats,signal),shared=new Map();
      let failure;
      missing.length=0;
      const saved={...stats,reasons:{...stats.reasons},widths:{...stats.widths},workloads:{...stats.workloads}};
      for(const ready of candidateWaves(batch,reuseOpening)){
        for(let at=0;at<ready.length&&!failure;){
          signal?.throwIfAborted();
          const start=at,promises=[];
          do{
            const {index,seeds,group}=ready[at++];
            const {report}=batch.inputs[index];
            if(!shared.has(report))shared.set(report,incremental?{incremental,stats,nodeTokens:new WeakMap(),draws:new WeakMap()}:{});
            promises.push(one(store,batch,index,seeds,group,queue,shared.get(report)));
          }while(at<ready.length&&promises.length<64&&!queue.full());
          const outcomes=await Promise.allSettled(promises);
          signal?.throwIfAborted();
          for(const [i,result] of outcomes.entries()){
            const job=ready[start+i];
            if(result.status==='fulfilled'){
              for(const [j,row] of result.value.entries())output[job.start+j]=row;
            }else{
              const error=result.reason;
              if(['prefixMismatch','diagnosticsMismatch'].includes(error.unsupported)||runner?.failure){failure=error;break;}
              if(!error.unsupported)throw error;
              defer(job,error.unsupported);
            }
          }
        }
        if(failure)break;
      }
      if(!failure){stats[backend]+=output.length-missing.length;break;}
      // A failed member poisons all unaccepted work, including siblings that
      // previously captured checkpoints. Start the whole job over on CPU/JS.
      runner?.fail(failure);await close();signal?.throwIfAborted();
      Object.assign(stats,saved);
      if(backend==='gpu')backend='cpu';else disabled=true;
    }
    if(disabled){missing.length=0;defer({start:0,seeds:batch.items},'cpuFailure');}
    if(missing.length){
      missing.sort((a,b)=>a-b);signal?.throwIfAborted();
      const start=performance.now();
      const rows=await fallback({...batch,items:missing.map(i=>batch.items[i])});
      signal?.throwIfAborted();
      if(rows.length!==missing.length)throw Error('Incomplete assessment fallback');
      stats.fallbackMs+=performance.now()-start;stats.js+=rows.length;
      missing.forEach((i,j)=>{output[i]=rows[j];});
    }
    return output;
  }
  async function run(store,batch,fallback){
    if(!stages.includes(batch.kind)&&batch.kind!=='assessment')return fallback();
    signal?.throwIfAborted();
    const {items}=batch;
    stats.batches++;stats.items+=items.length;
    if(waves)return runWaves(store,batch,fallback);
    const output=new Array(items.length),missing=[];
    let report,group;
    for(let start=0;start<items.length;){
      const index=items[start][0],seeds=[];
      while(start+seeds.length<items.length&&items[start+seeds.length][0]===index)
        seeds.push(items[start+seeds.length][1]);
      const input=batch.inputs[index];
      if(input.report!==report){
        report=input.report;
        const next=items[start+seeds.length];
        group=reuseOpening&&items.length<=64&&input.landBases?.length&&next&&batch.inputs[next[0]].report===report?
          openingGroup(seeds):null;
      }
      let readings,reason='unavailable';
      while(!disabled){
        signal?.throwIfAborted();
        try{readings=await one(store,batch,index,seeds,group);break;}
        catch(error){
          signal?.throwIfAborted();
          if(error.unsupported){
            reason=error.unsupported;group=null;
            if(reason==='prefixMismatch'||reason==='diagnosticsMismatch'){
              runner?.fail(error);await close();
              if(backend==='gpu')backend='cpu';
            }
            break;
          }
          // Do not turn programming errors into successful fallback coverage.
          if(!runner||!runner.failure){
            if(process.env.FA_MAP_TRACE==='1')console.error('Native evaluation:',error.name,error.code,
              error.stack?.split('\n').filter(s=>s.includes('native')&&s.trim().startsWith('at ')).slice(0,4));
            throw error;
          }
          reason=backend+'Failure';group=null;await close();
          if(backend==='gpu')backend='cpu';else disabled=true;
        }
      }
      if(readings){
        stats[backend]+=seeds.length;
        for(const [j,row] of readings.entries())output[start+j]=row;
      }else{
        stats.reasons[reason]=(stats.reasons[reason]??0)+seeds.length;
        for(let j=0;j<seeds.length;j++)missing.push(start+j);
      }
      start+=seeds.length;
    }
    if(missing.length){
      signal?.throwIfAborted();
      const start=performance.now();
      const js=await fallback(missing.length===items.length?batch:{...batch,items:missing.map(i=>items[i])});
      if(js.length!==missing.length)throw Error('Incomplete JS route fallback');
      stats.fallbackMs+=performance.now()-start;stats.js+=js.length;
      for(const [j,i] of missing.entries())output[i]=js[j];
    }
    signal?.throwIfAborted();
    return output;
  }
  return {stats,reset,run,close};
}
module.exports={routeInput,createVictoryDriver,victoryStats};
