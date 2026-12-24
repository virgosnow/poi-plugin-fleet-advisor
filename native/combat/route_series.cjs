'use strict';
const {isDeepStrictEqual}=require('node:util');
const {evaluateRoute,combineBranches}=require('../../src/domain/combat/route_estimate');
const {SCREEN,COMPARISON,FINAL,EXTENDED}=require('../../src/domain/combat/forecast_samples');
const {fromRatio}=require('../../src/domain/combat/combat_balance');
const {routePacket,summarizeSeries,DETAIL_SAMPLES}=require('./route_packet.cjs');
const {routeReference}=require('./route_reference.cjs');
const {routeResult}=require('./route.cjs');
const {advanced}=require('./packet.cjs');
const {MAX_WORDS}=require('./batch.cjs');
const {routeBatches}=require('./route_batch.cjs');
const {summaryPlan,summarizeNative}=require('./route_summary.cjs');

// Ordinary comparison defaults to the JS screening width, not a victory seed.
function seriesSize(options,assessment){
  if(assessment)return options?.samples===undefined?SCREEN:options.samples;
  return options?.samples??64;
}

// Keep the route planner's single smoke decision across all feasible paths.
// A representative route with unknown probabilities is not a weighted series.
function prepareSeries({store,scheme,profile,options={}},seed,diagnostic,prefix,assessment=false,shared){
  if(options.checkpoints||options._singleBranch||!profile?.routePaths?.length)return null;
  const series={runs:new Map(),includeThreats:false,prefix,shared};
  const samples=Math.min(seriesSize(options,assessment),DETAIL_SAMPLES);
  const recordNodeVictories=!assessment||!!options.recordNodeVictories;
  const first=evaluateRoute(store,scheme,profile,{...options,samples,seed,recordNodeVictories,adaptive:false},series);
  if(first.status!=='estimated'||first.refinementTimedOut||series.runs.size!==profile.routePaths.length){
    // Propagate a machine-readable blocker, never the user's localized report.
    if(diagnostic)diagnostic.reason=first.reasonCode??(first.refinementTimedOut?'timeBudgetExceeded':
      first.status==='estimated'?'weights':'preflight');
    return null;
  }
  const branches=first.diagnostics.branches;
  const paths=profile.routePaths.map((path,i)=>{
    const context=series.runs.get(branches?path:profile),summary=branches?.[i];
    if(!context||context.branchUncertain||!isDeepStrictEqual(context.path,path.nodes)||
      (branches&&(!summary||!isDeepStrictEqual(summary.path,path.nodes)||!(summary.probability>0))))return null;
    return {context,probability:summary?.probability??1};
  });
  if(paths.some(p=>!p)||paths.length>1&&!branches)return null;
  return {paths,first};
}
function combine(paths,results){
  return paths.length===1?results[0]:combineBranches(paths.map(({probability},i)=>({probability,result:results[i]})));
}
// Same two-standard-error band, odd/even split and target coverage rule as
// route_estimate. Each branch independently decides whether to extend.
function refine(m){
  const n=m.journeys.samples,mean=m.objectiveProgress/n;
  const margin=2*Math.sqrt(Math.max(0,m.squaredProgress/n-mean*mean)/(n-1));
  const rank=p=>fromRatio((p+.05)/(1-p+.05)).rank;
  return m.uncertain||rank(Math.max(0,mean-margin))!==m.balance.rank||rank(Math.min(1,mean+margin))!==m.balance.rank||
    !!(m.target?.visits&&m.target.visits<64);
}
function mechanism(context){
  const preps=context.steps.flatMap(s=>[s,...s.alternatives].map(a=>a.prep));
  if(preps.some(p=>p.combined))return 'combined';
  if(preps.some(p=>p.landBase))return 'base';
  if(preps.some(p=>p.ownJet))return 'jet';
  if(preps.some(p=>p.foes.some(s=>s.installation)))return 'ground';
  if(preps.some(p=>p.allies.some(s=>s.submarine)))return 'submarine';
  if(preps.some(p=>p.special))return 'salvo';
  if(preps.some(p=>p.fleetAirDefense))return 'air';
  return 'table';
}
function unsupported(reason){return Object.assign(Error(reason),{unsupported:reason});}
async function calculatePath(context,seeds,size,env){
  const {stats,compiler,signal}=env;
  const start=performance.now();
  if(compiler?.nativeTables&&(!env.wave||env.pool))throw unsupported('compilerTransport');
  const complex=context.steps.some(s=>[s,...s.alternatives].some(({prep})=>prep.combined||advanced(prep)));
  const match=env.group?.match(context,seeds,size);
  const streams={seeds,size,paged:true,capture:!!match,shared:compiler?.incremental?env.shared:null};
  const build=(opening,source=compiler)=>routePacket(context,seeds[0],seeds.length*size,source,streams,opening);
  let request=build(match?.opening);
  // v3 requires a direct or wave-capable frame. An oversized suffix can
  // still use the full path via FAZ1/FAK1 or the node-by-node fallback.
  // Never pass a deferred table to a legacy transport, including FAW1.
  // Reserve the complete literal size plus directory and chunk overhead.
  if(compiler?.nativeTables&&(!request||(request.blocks?request.literal>MAX_WORDS:
    request.data.length+request.recipes.length+request.rows.length+2>MAX_WORDS*.9))){
    request=build(match?.opening,env.referenceCompiler());
    if(!request||request.data.length>MAX_WORDS)request=build(null,env.referenceCompiler());
  }else if(match?.opening&&(!request||request.data.length>MAX_WORDS))request=build();
  let frame;
  if(request&&request.data.length>MAX_WORDS){
    if(request.data[1]===2)frame=require('./route_blocks.cjs').routeBlocks(request);
    else try{frame=routeBatches([request]).next().value;}
    catch(error){if(error instanceof RangeError)throw unsupported('frameBudget');throw error;}
    if(frame)request.owner=frame.members[0].owner;
  }
  stats.prepareMs+=performance.now()-start;
  let measured,reply,runner;
  try{
    if(request&&(frame||request.data.length<=MAX_WORDS)){
      runner=env.acquire();
      const t=performance.now();
      // A new opening checkpoint needs every arrival, not just aggregate counts.
      const capture=match&&env.group.capture(request,size,match.depth);
      const plan=env.aggregate&&!capture&&!frame?summaryPlan(request,size):null;
      const options={signal,timeoutMs:90000};
      let words,transfer;
      if(env.wave&&!frame&&!env.pool){
        reply=await env.wave({request,plan,options,runner});
        if(reply.owner!=null)request.owner=reply.owner;
        ({words,transfer}=reply);
        stats.frames+=transfer.frames;stats.exchangeMs+=transfer.exchangeMs;
      }else{
        words=frame?await runner.runRoutes(frame,options):plan||env.pool?
          await runner.runRouteSummary(request,plan,{...options,pool:env.pool}):
          await runner.runRoute(request,{...options,resident:!request.opening,compact:true});
        stats.frames++;stats.exchangeMs+=performance.now()-t;
        transfer=runner.lastTransfer;
      }
      if(transfer){
        stats.sentBytes=(stats.sentBytes??0)+transfer.sent;
        stats.receivedBytes=(stats.receivedBytes??0)+transfer.received;
        if(transfer.summary)stats.summaryFrames=(stats.summaryFrames??0)+1;
        if(transfer.pooled)stats.pooledFrames=(stats.pooledFrames??0)+1;
        stats.reusedRows=(stats.reusedRows??0)+(transfer.reused??0);
      }
      const check=performance.now();
      measured=plan?summarizeNative(request,words,plan):summarizeSeries(request,words,size,capture);
      if(capture)env.pending.push(()=>capture.commit(measured));
      if(request.opening){
        stats.continued++;stats.skippedSteps+=request.opening.skip;
      }
      stats.checkMs+=performance.now()-check;
    }else if(complex){
      const {advancedSeries}=require('./route_steps.cjs');
      measured=await advancedSeries(context,seeds,size,compiler?.nativeTables?{...env,compiler:env.referenceCompiler()}:env);
    }
    if(complex&&measured)stats.advanced+=seeds.length;
    if(!measured)throw unsupported(mechanism(context));
    const check=performance.now(),gold=[];
    // Compact detail covers at most 64 physical samples. At screen width
    // this may be just 32, or two separate 32-sample streams starting at 0.
    for(const seed of seeds){
      gold.push(...routeReference(context,seed,Math.min(size,DETAIL_SAMPLES-gold.length)));
      if(gold.length===DETAIL_SAMPLES)break;
    }
    if(!isDeepStrictEqual(measured.probe,gold))throw unsupported('prefixMismatch');
    stats.checkMs+=performance.now()-check;
    if(reply?.accept)await reply.accept();
    return measured.metrics;
  }catch(error){
    reply?.reject?.(error);
    // Discard both peers' resident data on malformed device responses.
    // Do not hide unrelated programming errors behind a successful retry.
    if(/^(Invalid (native journey summary|journey|enemy aircraft|skipped wave)|Results after retreat)/.test(error.message))runner?.fail(error);
    throw error;
  }
}
async function evaluateSeries(input,seeds,env){
  const {stats,assessment}=env,size=seriesSize(input.options,assessment);
  const validBudget=assessment?[SCREEN,64,COMPARISON].includes(size)&&!input.options?.adaptive:
    Number.isInteger(size)&&size>=64&&size%2===0&&size<=EXTENDED;
  if(!seeds.length||seeds.some(seed=>!Number.isSafeInteger(seed))||!validBudget)throw unsupported('budget');
  const t=performance.now(),diagnostic={},prepare=()=>prepareSeries(input,seeds[0],diagnostic,env.group?.prefix,assessment,env.shared);
  const prepared=env.scope?env.scope(prepare):prepare();
  stats.prepareMs+=performance.now()-t;
  if(!prepared)throw unsupported(diagnostic.reason??'preflight');
  const {paths,first}=prepared,rows=[];
  for(const {context} of paths){
    const metrics=[];
    const stride=Math.min(64,Math.floor(16384/size));
    for(let j=0;j<seeds.length;j+=stride){
      env.signal?.throwIfAborted();
      const group=seeds.slice(j,j+stride);
      const results=await calculatePath(context,group,size,env);
      for(const [i,m] of results.entries()){
        if(input.options?.adaptive&&size===FINAL&&refine(m)){
          const [extended]=await calculatePath(context,[group[i]],EXTENDED,env);
          metrics.push(extended);
        }else metrics.push(m);
      }
    }
    rows.push(metrics.map(m=>routeResult(context,{metrics:m}).result));
  }
  const results=seeds.map((_,i)=>combine(paths,rows.map(row=>row[i])));
  if(results.some(row=>row?.status!=='estimated'))throw unsupported('weights');
  if(size===first.samples){
    const {elapsedMs,...expected}=first;
    if(!isDeepStrictEqual(results[0],expected))throw unsupported('diagnosticsMismatch');
  }
  stats.branches+=paths.length*seeds.length;
  return results;
}
module.exports={evaluateSeries,prepareSeries,refine,unsupported};
