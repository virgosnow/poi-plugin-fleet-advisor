'use strict';
const bucketPrice=require('../expeditions/expedition_income').bucketEquivalent();
const fields=['fuel','ammo','repairFuel','steel','buckets'];

// Shared by ranking (batch totals or means) and the live forecast (totals).
function resourceCost(cost,samples=cost?.samples??1){
  if(!cost||!(bucketPrice>0)||!Number.isFinite(samples)||samples<=0||
    fields.some(k=>!Number.isFinite(cost[k])||cost[k]<0))return null;
  return (cost.fuel+cost.ammo+cost.repairFuel+cost.steel+bucketPrice*cost.buckets)/samples;
}

// Adaptive refinement can run more samples on one branch than on another.
// Weight each branch's rates, then divide pooled S victories by pooled visits.
function forecastSummary(d,routeProbability=1){
  if(!d)return null;
  const branches=d.branches?.length?d.branches:null;
  const rows=branches||[d];
  let arrivals=0,wins=0,cost=0,samples=0,weightSum=0;
  if(branches&&branches.every(row=>Number.isFinite(row.probability)))
    routeProbability=branches.reduce((sum,row)=>sum+row.probability,0);
  for(const {journeys,target,cost:raw,weight=1} of rows){
    const n=journeys?.samples,visits=target?.visits??journeys?.completed??(n-journeys?.stoppedBeforeTarget);
    if(!Number.isSafeInteger(n)||n<=0||!Number.isSafeInteger(visits)||visits<0||visits>n||
      !Number.isFinite(weight)||weight<=0)return null;
    samples+=n;
    weightSum+=weight;
    arrivals+=weight*visits/n;
    const s=target?.sVictories;
    if(wins!==null)wins=Number.isSafeInteger(s)&&s>=0&&s<=visits?wins+weight*s/n:null;
    const mean=resourceCost(raw,n);
    if(cost!==null)cost=mean===null?null:cost+weight*mean;
  }
  if(Math.abs(weightSum-1)>1e-8)return null;
  const known=!d.branchUncertain&&Number.isFinite(routeProbability)&&routeProbability>=0&&routeProbability<=1+1e-8;
  return {samples,arrival:known?Math.min(1,arrivals/weightSum*routeProbability):null,
    reached:arrivals>0,bossS:arrivals>0&&wins!==null?wins/arrivals:null,cost:cost===null?null:cost/weightSum};
}
module.exports={fields,resourceCost,forecastSummary};
