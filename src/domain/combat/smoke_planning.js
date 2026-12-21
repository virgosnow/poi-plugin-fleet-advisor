'use strict';
// Compare actual failed departures rather than conditional taiha at a node
// reached only a handful of times. The 10% screen is a search budget, not a
// game mechanic. Air-only and opening-night encounters offer no modelled gain.
const MIN_VISITS=8,MIN_LOSS=.1;
function screened(result,area,aswOnly){
  const d=result?.diagnostics;
  if(result?.status!=='estimated'||!d||d.branchUncertain)return [];
  const scores=new Map();let boss=false;
  for(const {weight=1,nodes,journeys,target} of d.branches||[d]){
    if(!journeys?.samples||!nodes?.length||!(weight>0))return [];
    for(const {id,kind,visits,severe} of nodes){
      if(!(visits>=MIN_VISITS)||(aswOnly?kind!=='asw':!['battle','asw'].includes(kind)))continue;
      if(target?.id===id){
        if(area==='5-5'&&id==='S'&&severe>=MIN_LOSS*visits)boss=true;
        continue;
      }
      const stops=severe-(journeys.terminalExit===id?journeys.escortArrivals||0:0);
      if(stops>0)scores.set(id,(scores.get(id)||0)+weight*stops/journeys.samples);
    }
  }
  const ordered=[...scores].filter(([,loss])=>loss>=MIN_LOSS).sort((a,b)=>b[1]-a[1]);
  if(aswOnly)return ordered.map(([id])=>id);
  // Always retain a genuine en-route alternative to the 5-5 Boss.
  return ordered.slice(0,boss?1:2).map(([id])=>id).concat(boss?['S']:[]);
}
function hotspots(result,area){return screened(result,area,false);}
function aswHotspots(result){return screened(result,null,true);}
function hasPlan(result){
  const d=result?.diagnostics;
  return result?.status==='estimated'&&!d?.branchUncertain&&!!(d?.branches||[d]).some(row=>
    (row?.formations||row?.nodes)?.some(node=>node.smoke?.rate>0));
}
// The same fitted fleet must choose the same node in a 64-sample worker
// batch, a resumed forecast and a fresh 4096-sample reading. Use a separate
// fixed pilot, never the draws on which the final forecast is reported.
const PILOT=128,SEED=0x51a0ce,REVIEW=256,REVIEW_SEED=0x6a59ef;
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
// Survival is not useful if it simply trades away the target battle. A Boss
// smoke must actually improve kills, not just reduce repair cost.
function gain(prior,next,minimum=3/PILOT){
  const s=next.s-prior.s,flag=next.flag-prior.flag,arrival=next.arrival-prior.arrival;
  if(s<0||flag<0||arrival<0||Math.max(s,flag,arrival)<minimum)return 0;
  return s+.5*flag+.25*arrival;
}
// Compare the node conditional on reaching it, not on visiting the Boss.
// Paths bypassing it still count in the full-route outcomes above.
function aswReading(result,id){
  const d=result?.diagnostics;
  if(result?.status!=='estimated'||result.refinementTimedOut||!d||d.branchUncertain)return null;
  let visits=0,clears=0,empty=0;
  for(const {weight=1,journeys,nodes,target} of d.branches||[d]){
    if(journeys?.samples!==REVIEW||!Number.isInteger(journeys.completed)||!nodes?.length||
      target&&(!Number.isInteger(target.sVictories)||!Number.isInteger(target.flagshipSunk)))return null;
    const row=nodes.find(node=>node.id===id);
    if(!row)continue;
    if(row.kind!=='asw'||!Number.isInteger(row.sVictories)||!Number.isInteger(row.zeroSunk)||
      row.sVictories+row.zeroSunk>row.visits)return null;
    visits+=weight*row.visits;clears+=weight*row.sVictories;empty+=weight*row.zeroSunk;
  }
  return visits>=MIN_VISITS?{visits,clear:clears/visits,empty:empty/visits}:null;
}
function choose(area,compare){
  const base=compare(null,PILOT,SEED);
  if(base.status!=='estimated')return base;
  const prior=outcomes(base),candidates=[];
  for(const id of hotspots(base,area)){
    const trial=compare(id,PILOT,SEED);
    if(trial.status!=='estimated')return trial;
    const value=gain(prior,outcomes(trial));
    if(value>0)candidates.push({id,value});
  }
  const asw=aswHotspots(base);
  let control,incomplete=false,node=null;
  for(const {id} of candidates.sort((a,b)=>b.value-a.value)){
    if(asw.includes(id)){
      control??=compare(null,REVIEW,REVIEW_SEED);
      const before=aswReading(control,id);
      if(!before){incomplete=true;continue;}
      const trial=compare(id,REVIEW,REVIEW_SEED),after=aswReading(trial,id);
      if(!after||before.visits!==after.visits){incomplete=true;continue;}
      // A large loss of ASW effectiveness needs a substantial route benefit.
      // These are comparison guardrails, not game mechanics or measured odds.
      const costly=Math.max(before.clear-after.clear,after.empty-before.empty)>=.10;
      if(!gain(outcomes(control),outcomes(trial),costly?.08:3/PILOT))continue;
    }
    node=id;break;
  }
  return incomplete?{node,refinementTimedOut:true}:{node};
}
module.exports={hotspots,aswHotspots,hasPlan,choose};
