'use strict';
const {preservesRouting}=require('../application/joint_fitting_comparison');
const {preservesFit}=require('./boss_economy');
const encounters=require('./boss_encounters');
const progress=require('./boss_progress');

// Each observation is a weighted total over the same 64 departures per
// branch. Use paired differences, not independent binomial error bars.
function spread(a,b,index){
  const n=a.batches;
  let sum=0,squares=0;
  for(let i=0;i<n;i++){
    const d=a.series[i][index]-b.series[i][index];
    sum+=d;squares+=d*d;
  }
  return Math.sqrt(Math.max(0,squares-sum*sum/n)*n/(n-1));
}
function validSeries(plan,n,probability){
  if(!Array.isArray(plan.series)||plan.series.length!==n)return false;
  let wins=0,arrivals=0;
  for(const pair of plan.series){
    if(!Array.isArray(pair))return false;
    const [w,a]=pair;
    if(!Number.isFinite(w)||!Number.isFinite(a)||w<0||a<w||a>64*probability+1e-8)return false;
    wins+=w;arrivals+=a;
  }
  return Math.abs(wins-plan.wins)<1e-8&&Math.abs(arrivals-plan.arrivals)<1e-8;
}
function comparable(a,b){
  const x=a.row.route,y=b.row.route;
  return !a.unmatched&&!b.unmatched&&a.dispatch===b.dispatch&&a.row.routeKey===b.row.routeKey&&
    x.area===y.area&&x.phase===y.phase&&x.target===y.target&&x.encounterStage===y.encounterStage&&
    x.probability===y.probability&&a.basis.probability===b.basis.probability&&
    JSON.stringify(a.basis)===JSON.stringify(b.basis);
}
function preservesFloor(a,b,rank){
  if(!a.encounters)return !b.encounters;
  if(!b.encounters||!encounters.matched(a.encounters,b.encounters))return false;
  const floor=encounters.summarize(a,rank)?.worstCommonWinRate;
  return floor==null||(encounters.summarize(b,rank)?.worstCommonWinRate??-1)>=floor;
}
function close(a,b,rank){
  const n=a.batches*64;
  if(n<1024||a.batches!==b.batches||!a.wins||!b.wins||!comparable(a,b)||
    !validSeries(a,a.batches,a.basis.probability)||!validSeries(b,b.batches,b.basis.probability)||!preservesFloor(a,b,rank))return false;
  // A noisy comparison cannot license a large loss, even at low win rates.
  const gap=a.wins-b.wins;
  const limit=Math.min(n*.0025,a.wins*.02);
  return gap>=0&&gap<=Math.min(limit,spread(a,b,0))&&progress.compare(b.progress,a.progress,b.wins,a.wins)<=limit;
}
function safer(store,option,best,completed,rank){
  let selected=best;
  for(const plan of completed){
    if(plan.arrivals<=selected.arrivals||!close(best,plan,rank)||
      plan.arrivals-best.arrivals<Math.max(64*best.batches*.01,2*spread(best,plan,1))||
      !preservesRouting(best.row,plan.row,option,best.dispatch?.bases)||!preservesFit(store,best.row,plan.row))continue;
    selected=plan;
  }
  return selected;
}
function sameFit(base,trial){
  const a=base.scheme,b=trial.scheme;
  if(a.fleet!==b.fleet||a.ships.length!==b.ships.length||a.ships[0].id!==b.ships[0].id)return false;
  const byId=new Map(b.ships.map(s=>[s.id,s]));
  return a.ships.every(s=>{
    const next=byId.get(s.id);
    return next&&s.ex===next.ex&&s.slots.length===next.slots.length&&s.slots.every((id,i)=>id===next.slots[i]);
  });
}
function choose(base,trials,priorities,rank,protectedWinner){
  // Compare once against the exact leader, never by fuzzy pairwise sorting.
  const field=[base,...trials.filter(p=>priorities.has(p)&&p.batches===base.batches&&comparable(base,p)&&
    (!protectedWinner||p.wins>=base.wins&&p.arrivals>=base.arrivals&&preservesFloor(base,p,rank)))];
  field.sort(progress.rank);
  const leader=field[0];let best=leader;
  if(protectedWinner)return leader;
  for(const plan of field){
    if(!(priorities.get(plan)>(priorities.get(best)||0))||!close(leader,plan,rank))continue;
    const loss=leader.arrivals-plan.arrivals;
    if(loss<=Math.min(64*leader.batches*.0025,spread(leader,plan,1)))best=plan;
  }
  return best;
}
module.exports={validSeries,comparable,sameFit,safer,choose};
