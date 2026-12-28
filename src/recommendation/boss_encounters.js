'use strict';
const progress=require('./boss_progress');
// Keep integer counts per branch until the entire matched prefix is known.
// A distribution index is local to a node/stage/incoming edge, not an ID.
const counts=['visits','sVictories','aOrBetter','flagshipSunk','residualSubmarine','threeOrMoreSevere'];
const objective=rank=>rank==='A'?'aOrBetter':'sVictories';
const identity=row=>row.enemyIds.join(',')+':'+row.enemyFormation;
const near=(a,b)=>Math.abs(a-b)<1e-8;

function validPool(pool,samples,onlyS=false){
  if(!Array.isArray(pool)||!pool.length)return false;
  const seen=new Set();let visits=0,share=0;
  for(const row of pool){
    if(!Array.isArray(row?.enemyIds)||!row.enemyIds.length||!row.enemyIds.every(id=>Number.isInteger(id)&&id>0)||
      typeof row.enemyFormation!=='string'||!row.enemyFormation||seen.has(identity(row))||
      !Number.isFinite(row.share)||row.share<=0||row.share>1||
      counts.some(k=>!Number.isInteger(row[k])||row[k]<0||row[k]>row.visits)||
      (onlyS?row.enemyIds.length!==12||row.aOrBetter!==0:row.sVictories>row.aOrBetter)||row.sVictories>row.flagshipSunk||row.sVictories+row.residualSubmarine>row.visits)return false;
    seen.add(identity(row));visits+=row.visits;share+=row.share;
  }
  return visits<=samples&&near(share,1);
}

// Missing or incomplete encounter evidence disables only the tie-break, not
// the independently validated win count. Never substitute the display branch.
function read(rows,basis,samples,onlyS=false){
  if(!rows[0]?.target?.encounters)return null;
  const branches=[];
  for(const {path,weight,probability,target} of rows){
    const pool=target?.encounters;
    if(!validPool(pool,samples,onlyS)||probability!==undefined&&(!Number.isFinite(probability)||!near(probability,weight*basis.probability))||
      basis.encounterProbabilities&&!near(basis.encounterProbabilities[path.join('>')],weight*basis.probability))return null;
    for(const k of (onlyS?['visits','sVictories','flagshipSunk']:['visits','sVictories','aOrBetter','flagshipSunk']))
      if(pool.reduce((n,row)=>n+row[k],0)!==target[k])return null;
    branches.push({path:path.join('>'),weight,pool});
  }
  return branches.sort((a,b)=>a.path.localeCompare(b.path));
}

function matched(a,b){
  return a.length===b.length&&a.every(({path,weight,pool},i)=>{
    const other=b[i];
    return path===other.path&&weight===other.weight&&pool.length===other.pool.length&&pool.every((row,j)=>
      row.share===other.pool[j].share&&identity(row)===identity(other.pool[j]));
  });
}

// Review trials and cached prefixes can both be shallow copies. Clone once
// per extension, never mutate an incumbent on a failed or partial review.
function extend(plan,readings){
  const prefix=plan.batches?plan.encounters:readings[0].encounters;
  if(!prefix)return null;
  const sums=structuredClone(prefix);
  for(let i=plan.batches?0:1;i<readings.length;i++){
    const next=readings[i].encounters;
    if(!next||!matched(sums,next))return null;
    for(const [b,branch] of sums.entries())for(const [j,row] of branch.pool.entries())
      for(const k of counts)row[k]+=next[b].pool[j][k];
  }
  return sums;
}

function summarize(plan,rank){
  const {encounters,basis,batches}=plan,samples=64*batches;
  if(plan.unmatched||!Array.isArray(encounters)||encounters.length!==basis.paths.length||!['A','S'].includes(rank))return null;
  const paths=new Set(basis.paths.map(path=>path.join('>'))),totals=new Map();let weightSum=0;
  const probabilities=basis.probabilities||basis.economyProbabilities||basis.encounterProbabilities;
  for(const branch of encounters){
    const {path,weight,pool}=branch||{};
    if(!paths.delete(path)||!Number.isFinite(weight)||weight<=0||!validPool(pool,samples)||
      probabilities&&!near(probabilities[path],weight*basis.probability))return null;
    weightSum+=weight;
    for(const item of pool){
      const key=identity(item);
      if(!totals.has(key))totals.set(key,{enemyIds:item.enemyIds.slice(),enemyFormation:item.enemyFormation,share:0});
      const row=totals.get(key);
      for(const k of ['share',...counts])row[k]=(row[k]||0)+weight*item[k];
    }
  }
  const total=k=>basis.probability*[...totals.values()].reduce((n,row)=>n+row[k],0);
  if(!near(weightSum,1)||!near(total('visits'),plan.arrivals)||!near(total(objective(rank)),plan.wins))return null;
  const rows=[...totals.values()].map(row=>{
    const rate=k=>row.visits?row[k]/row.visits:null;
    return {enemyIds:row.enemyIds,enemyFormation:row.enemyFormation,share:row.share,weightedVisits:row.visits,
      arrivalRate:row.visits*basis.probability/samples,sVictoryRate:rate('sVictories'),aOrBetterRate:rate('aOrBetter'),
      flagshipSunkRate:rate('flagshipSunk'),residualSubmarineRate:rate('residualSubmarine'),threeOrMoreSevereRate:rate('threeOrMoreSevere')};
  });
  // Reference frequency, not a candidate's observed arrivals, defines common.
  // A rare or undersampled draw must not decide a close equipment comparison.
  const common=rows.filter(row=>row.share>=.1);
  const enough=samples>=1024&&common.length>=2&&common.every(row=>row.weightedVisits>=128);
  const worstCommonWinRate=enough?Math.min(...common.map(row=>rank==='A'?row.aOrBetterRate:row.sVictoryRate)):null;
  return {rows,worstCommonWinRate};
}

// One immutable leader and one band, never a fuzzy sort or a chain of small
// downgrades. Use the requested rank on arrival only as the secondary test.
function choose(best,ranked,rank){
  if(best!==ranked[0]||!(best.wins>0)||!best.encounters)return best;
  const floor=summarize(best,rank)?.worstCommonWinRate;
  if(floor==null)return best;
  const margin=Math.min(64*best.batches*.0025,best.wins*.02),base=best.row.route;
  let selected=best,highest=floor;
  for(const plan of ranked){
    const route=plan.row.route;
    if(plan===best||plan.batches!==best.batches||plan.wins<best.wins-margin||plan.arrivals<best.arrivals||
      progress.compare(plan.progress,best.progress,plan.wins,best.wins)>margin||
      plan.basis.probability!==best.basis.probability||route.area!==base.area||route.phase!==base.phase||
      route.target!==base.target||route.encounterStage!==base.encounterStage)continue;
    const risk=summarize(plan,rank);
    if(risk?.worstCommonWinRate==null||risk.worstCommonWinRate<floor+.05||risk.worstCommonWinRate<=highest||
      !matched(best.encounters,plan.encounters))continue;
    highest=risk.worstCommonWinRate;selected=plan;
  }
  return selected;
}
module.exports={read,extend,summarize,choose,matched};
