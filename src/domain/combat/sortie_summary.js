'use strict';
const bucketPrice=require('../expeditions/expedition_income').bucketEquivalent();
const fields=['fuel','ammo','repairFuel','steel','buckets'];

const bossSupportThreshold=.5;
const useRouteSupport=arrival=>Number.isFinite(arrival)&&arrival>=0&&arrival<.5;
function useBossSupport(s,visits=1){
  return Number.isFinite(s)&&s>=0&&visits>0&&s<bossSupportThreshold*visits;
}

// Shared by ranking (batch totals or means) and the live forecast (totals).
function resourceCost(cost,samples=cost?.samples??1){
  if(!cost||!(bucketPrice>0)||!Number.isFinite(samples)||samples<=0||
    fields.some(k=>!Number.isFinite(cost[k])||cost[k]<0))return null;
  return (cost.fuel+cost.ammo+cost.repairFuel+cost.steel+bucketPrice*cost.buckets)/samples;
}

// Adaptive refinement can run more samples on one branch than on another.
// Weight each branch's rates, then divide pooled outcomes by pooled visits.
function forecastSummary(d,routeProbability=1){
  if(!d)return null;
  const branches=d.branches?.length?d.branches:null;
  const rows=branches||[d];
  let arrivals=0,wins=0,supported=0,kills=0,supportedKills=0,cost=0,samples=0,weightSum=0;
  if(branches&&branches.every(row=>Number.isFinite(row.probability)))
    routeProbability=branches.reduce((sum,row)=>sum+row.probability,0);
  for(const {journeys,target,cost:raw,weight=1} of rows){
    const n=journeys?.samples,visits=target?.visits??journeys?.completed??(n-journeys?.stoppedBeforeTarget);
    if(!Number.isSafeInteger(n)||n<=0||!Number.isSafeInteger(visits)||visits<0||visits>n||
      !Number.isFinite(weight)||weight<=0)return null;
    samples+=n;
    weightSum+=weight;
    arrivals+=weight*visits/n;
    if(visits){
      const add=(sum,count)=>sum!==null&&Number.isSafeInteger(count)&&count>=0&&count<=visits?sum+weight*count/n:null;
      wins=add(wins,target?.sVictories);
      supported=add(supported,target?.supportedSVictories);
      kills=add(kills,target?.flagshipSunk);
      supportedKills=add(supportedKills,target?.supportedFlagshipSunk);
    }
    const mean=resourceCost(raw,n);
    if(cost!==null)cost=mean===null?null:cost+weight*mean;
  }
  if(Math.abs(weightSum-1)>1e-8)return null;
  const known=!d.branchUncertain&&Number.isFinite(routeProbability)&&routeProbability>=0&&routeProbability<=1+1e-8;
  return {samples,arrival:known?Math.min(1,arrivals/weightSum*routeProbability):null,
    ...(supported!==null&&arrivals>0?{supportedBossS:supported/arrivals}:{}),
    ...(kills!==null&&arrivals>0?{flagshipSunk:kills/arrivals}:{}),
    ...(supportedKills!==null&&arrivals>0?{supportedFlagshipSunk:supportedKills/arrivals}:{}),
    reached:arrivals>0,bossS:arrivals>0&&wins!==null?wins/arrivals:null,cost:cost===null?null:cost/weightSum};
}
// One scale for fleet ranking and post-selection support. Missing economy
// data preserves the 1:3 ratio between arrival and the conditional outcome.
function balancedScore(arrival,outcome,cost){
  // A null outcome means an arrival objective, never an unknown S rate.
  const saving=cost==null?null:1/(1+(cost/1200)**2);
  if(outcome===null)return saving===null?arrival:.8*arrival+.2*saving;
  // Half credit at the midpoint of the high-cost band (900-1500).
  // Tiny savings at either extreme should not dominate combat differences.
  return saving===null ? .25*arrival+.75*outcome : .2*arrival+.6*outcome+.2*saving;
}
module.exports={useBossSupport,useRouteSupport,fields,resourceCost,forecastSummary,balancedScore};
