'use strict';
// Compare actual failed departures rather than conditional taiha at a node
// reached only a handful of times. The 10% screen is a search budget, not a
// game mechanic. Air-only and opening-night encounters offer no modelled gain.
const MIN_VISITS=8,MIN_LOSS=.1;
function hotspots(result,area){
  const d=result?.diagnostics;
  if(result?.status!=='estimated'||!d||d.branchUncertain)return [];
  const scores=new Map();let boss=false;
  for(const {weight=1,nodes,journeys,target} of d.branches||[d]){
    if(!journeys?.samples||!nodes?.length||!(weight>0))return [];
    for(const {id,kind,visits,severe} of nodes){
      if(!['battle','asw'].includes(kind)||!(visits>=MIN_VISITS))continue;
      if(target?.id===id){
        if(area==='5-5'&&id==='S'&&severe>=MIN_LOSS*visits)boss=true;
        continue;
      }
      const stops=severe-(journeys.terminalExit===id?journeys.escortArrivals||0:0);
      if(stops>0)scores.set(id,(scores.get(id)||0)+weight*stops/journeys.samples);
    }
  }
  const ordered=[...scores].filter(([,loss])=>loss>=MIN_LOSS).sort((a,b)=>b[1]-a[1]);
  // Always retain a genuine en-route alternative to the 5-5 Boss.
  return ordered.slice(0,boss?1:2).map(([id])=>id).concat(boss?['S']:[]);
}
function hasPlan(result){
  const d=result?.diagnostics;
  return result?.status==='estimated'&&!d?.branchUncertain&&!!(d?.branches||[d]).some(row=>
    (row?.formations||row?.nodes)?.some(node=>node.smoke?.rate>0));
}
// The same fitted fleet must choose the same node in a 64-sample worker
// batch, a resumed forecast and a fresh 4096-sample reading. Use a separate
// fixed pilot, never the draws on which the final forecast is reported.
const PILOT=128,SEED=0x51a0ce;
function outcomes(result){
  const d=result.diagnostics;
  let arrival=0,s=0,flag=0;
  for(const {weight=1,journeys,target} of d.branches||[d]){
    const unit=weight/journeys.samples;
    arrival+=unit*journeys.completed;
    s+=unit*(target?.sVictories??journeys.completed);
    flag+=unit*(target?.flagshipSunk??journeys.completed);
  }
  return {arrival,s,flag};
}
function choose(area,compare){
  const base=compare(null,PILOT,SEED);
  if(base.status!=='estimated')return base;
  const prior=outcomes(base);
  let node=null,gain=0;
  for(const id of hotspots(base,area)){
    const trial=compare(id,PILOT,SEED);
    if(trial.status!=='estimated')return trial;
    const next=outcomes(trial);
    // Survival is not useful if it simply trades away the target battle.
    // A Boss smoke must actually improve kills, not just reduce repair cost.
    if(next.s<prior.s||next.flag<prior.flag||next.arrival<prior.arrival)continue;
    const value=next.s-prior.s+.5*(next.flag-prior.flag)+.25*(next.arrival-prior.arrival);
    if(value>gain&&Math.max(next.s-prior.s,next.flag-prior.flag,next.arrival-prior.arrival)>=3/PILOT){
      gain=value;node=id;
    }
  }
  return {node};
}
module.exports={hotspots,hasPlan,choose};
