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
  const value=assess({store,report:input.report,option:input.option??batch.option,landBases:input.landBases,
    samples:64,timeBudgetMs:2500,bypassCache:true});
  return value?.profile?value:null;
}
function victoryStats(){
  return {batches:0,items:0,cpu:0,gpu:0,js:0,branches:0,advanced:0,frames:0,continued:0,skippedSteps:0,
    summaryFrames:0,pooledFrames:0,reusedRows:0,sentBytes:0,receivedBytes:0,
    prepareMs:0,exchangeMs:0,checkMs:0,fallbackMs:0,reasons:{}};
}
function createVictoryDriver({dir,gpu,threads=6,signal,scope=fn=>fn(),reuseOpening=true,aggregate=true,pool=false,port}={}){
  const stats=victoryStats(),templates=routeTemplates();
  let runner,backend=gpu==null?'cpu':'gpu',disabled=false;
  function reset(){Object.assign(stats,victoryStats());}
  function acquire(){
    if(backend==='gpu'&&port)return runner??=require('./gpu_queue.cjs').gpuLane(port);
    return runner??=new Runner(dir,['--'+backend,String(backend==='gpu'?gpu:threads)]);
  }
  async function close(){
    if(runner){const old=runner;runner=null;await old.close();}
    templates.clear();
  }
  async function one(store,batch,index,seeds,group){
    const candidate=scope(()=>routeInput(store,batch,index));
    if(!candidate)throw unsupported('invalidRoute');
    const input=batch.inputs[index],pending=[];
    const results=await evaluateSeries(candidate,seeds,{stats,signal,scope,acquire,compiler:templates.compiler(),maxGroups:64,group,pending,aggregate,pool});
    const readings=results.map(r=>sampleOutcome(r.diagnostics,input.basis,input.goal??batch.goal));
    if(readings.some(r=>!r))throw unsupported('outcome');
    signal?.throwIfAborted();
    for(const commit of pending)commit();
    return readings;
  }
  async function run(store,batch,fallback){
    if(!stages.includes(batch.kind))return fallback();
    signal?.throwIfAborted();
    const {items}=batch;
    stats.batches++;stats.items+=items.length;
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
