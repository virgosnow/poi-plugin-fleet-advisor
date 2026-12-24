'use strict';
const {isDeepStrictEqual}=require('node:util');
const {evaluateRoute,combineBranches}=require('../../src/domain/combat/route_estimate');
const {FINAL,EXTENDED}=require('../../src/domain/combat/forecast_samples');
const {fromRatio}=require('../../src/domain/combat/combat_balance');
const {routePacket,summarizeSeries}=require('./route_packet.cjs');
const {routeReference}=require('./route_reference.cjs');
const {routeResult}=require('./route.cjs');
const {advanced}=require('./packet.cjs');
const {MAX_WORDS}=require('./batch.cjs');
const {routeBatches}=require('./route_batch.cjs');
const {summaryPlan,summarizeNative}=require('./route_summary.cjs');

// Keep the route planner's single smoke decision across all feasible paths.
// A representative route with unknown probabilities is not a weighted series.
function prepareSeries({store,scheme,profile,options={}},seed,diagnostic,prefix){
  if(options.checkpoints||options._singleBranch||!profile?.routePaths?.length)return null;
  const series={runs:new Map(),includeThreats:false,prefix};
  const first=evaluateRoute(store,scheme,profile,{...options,samples:64,seed,recordNodeVictories:true,adaptive:false},series);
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
  const complex=context.steps.some(s=>[s,...s.alternatives].some(({prep})=>prep.combined||advanced(prep)));
  const match=env.group?.match(context,seeds,size);
  const streams={seeds,size,paged:true,capture:!!match};
  const build=opening=>routePacket(context,seeds[0],seeds.length*size,compiler,streams,opening);
  let request=build(match?.opening);
  // v3 is direct-only. If a suffix still exceeds the pipe budget the full
  // path may use FAZ1/FAK1, or the existing node-by-node fallback.
  if(match?.opening&&(!request||request.data.length>MAX_WORDS))request=build();
  let frame;
  if(request&&request.data.length>MAX_WORDS){
    if(request.data[1]===2)frame=require('./route_blocks.cjs').routeBlocks(request);
    else try{frame=routeBatches([request]).next().value;}
    catch(error){if(error instanceof RangeError)throw unsupported('frameBudget');throw error;}
    if(frame)request.owner=frame.members[0].owner;
  }
  stats.prepareMs+=performance.now()-start;
  let measured;
  if(request&&(frame||request.data.length<=MAX_WORDS)){
    const runner=env.acquire(),t=performance.now();
    // A new opening checkpoint needs every arrival, not just aggregate counts.
    const capture=match&&env.group.capture(request,size,match.depth);
    const plan=env.aggregate&&!capture&&!frame?summaryPlan(request,size):null;
    const options={signal,timeoutMs:90000};
    const words=frame?await runner.runRoutes(frame,options):plan||env.pool?
      await runner.runRouteSummary(request,plan,{...options,pool:env.pool}):
      await runner.runRoute(request,{...options,resident:!request.opening,compact:true});
    stats.frames++;stats.exchangeMs+=performance.now()-t;
    const transfer=runner.lastTransfer;
    if(transfer){
      stats.sentBytes=(stats.sentBytes??0)+transfer.sent;
      stats.receivedBytes=(stats.receivedBytes??0)+transfer.received;
      if(transfer.summary)stats.summaryFrames=(stats.summaryFrames??0)+1;
      if(transfer.pooled)stats.pooledFrames=(stats.pooledFrames??0)+1;
      stats.reusedRows=(stats.reusedRows??0)+(transfer.reused??0);
    }
    const check=performance.now();
    try{
      measured=plan?summarizeNative(request,words,plan):summarizeSeries(request,words,size,capture);
    }catch(error){
      // Discard both peers' resident data on malformed device responses.
      // Do not hide unrelated programming errors behind a successful retry.
      if(/^(Invalid (native journey summary|journey|enemy aircraft|skipped wave)|Results after retreat)/.test(error.message))runner.fail(error);
      throw error;
    }
    if(capture)env.pending.push(()=>capture.commit(measured));
    if(request.opening){
      stats.continued++;stats.skippedSteps+=request.opening.skip;
    }
    stats.checkMs+=performance.now()-check;
  }else if(complex){
    const {advancedSeries}=require('./route_steps.cjs');
    measured=await advancedSeries(context,seeds,size,env);
  }
  if(complex&&measured)stats.advanced+=seeds.length;
  if(!measured)throw unsupported(mechanism(context));
  const check=performance.now();
  const gold=routeReference(context,seeds[0],64);
  if(!isDeepStrictEqual(measured.probe,gold))throw unsupported('prefixMismatch');
  stats.checkMs+=performance.now()-check;
  return measured.metrics;
}
async function evaluateSeries(input,seeds,env){
  const {stats}=env,size=input.options?.samples??64;
  if(!seeds.length||seeds.some(seed=>!Number.isSafeInteger(seed))||!Number.isInteger(size)||size<64||
    size%2||size>EXTENDED)throw unsupported('budget');
  const t=performance.now(),diagnostic={},prepare=()=>prepareSeries(input,seeds[0],diagnostic,env.group?.prefix);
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
  if(size===64&&(!isDeepStrictEqual(results[0].diagnostics,first.diagnostics)||
    !isDeepStrictEqual(results[0].balance,first.balance)||results[0].uncertain!==first.uncertain))throw unsupported('diagnosticsMismatch');
  stats.branches+=paths.length*seeds.length;
  return results;
}
module.exports={evaluateSeries,prepareSeries,refine,unsupported};
