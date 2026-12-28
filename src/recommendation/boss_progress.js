'use strict';
const routeData=require('../shared/route_data');

// All components use the same denominator (departures, including retreats).
// The UI's conditional damage and kill rates remain per boss encounter.
function mode(route,goal){
  if(goal.code||goal.rank!=='S')return null;
  // N and Z both require a sinking on every step, even before final form.
  // A preview of an unopened gauge uses the same progress rule.
  if(route.area==='5-6'&&route.encounterStage!=='after'){
    const gauge=routeData.getEncounter(route.area).gauges.find(g=>g.bossNode===goal.destination);
    if(gauge?.mechanism==='bossSunk')return 'kill';
  }
  return 'balanced';
}
const fraction=value=>Number.isFinite(value)&&value>=0&&value<=1;
function sample(rows,probability){
  let kills=0,damage=0,fleetDamage=0,a=0;
  for(const {target,weight} of rows){
    if(!target)return null;
    const {visits,flagshipSunk,flagshipDamage,aOrBetter}=target;
    if(!Number.isInteger(visits)||visits<0||!Number.isInteger(flagshipSunk)||flagshipSunk<0||flagshipSunk>visits||
       visits&&!fraction(flagshipDamage))return null;
    kills+=weight*flagshipSunk;
    // No visit contributes zero, whereas an unreported damage reading
    // on a visited branch invalidates that component for the whole series.
    if(visits){
      damage+=weight*visits*flagshipDamage;
      if(fleetDamage!==null)fleetDamage=fraction(target.fleetDamage)?fleetDamage+weight*visits*target.fleetDamage:null;
    }
    if(a!==null)a=Number.isInteger(aOrBetter)&&aOrBetter>=0&&aOrBetter<=visits?a+weight*aOrBetter:null;
  }
  return {kills:kills*probability,damage:damage*probability,fleetDamage:fleetDamage===null?null:fleetDamage*probability,
    a:a===null?null:a*probability};
}
function extend(plan,suffix,mode){
  // A verified combined fleet has damage and S data, even without an A model.
  if(!mode||plan.batches&&!plan.progress||suffix.some(r=>!r.progress||r.incomplete&&!r.combinedS||r.unmatched))return null;
  const sum=plan.progress?{...plan.progress}:{mode,kills:0,damage:0,fleetDamage:0,a:0};
  for(const {progress:p} of suffix){
    sum.kills+=p.kills;sum.damage+=p.damage;
    sum.fleetDamage=sum.fleetDamage==null||p.fleetDamage==null?null:sum.fleetDamage+p.fleetDamage;
    sum.a=sum.a===null||p.a===null?null:sum.a+p.a;
  }
  return sum;
}
function rates(plan){
  const n=64*plan.batches,{mode,kills,damage,fleetDamage,a}=plan.progress;
  return {mode,kills:kills/n,damage:damage/n,fleetDamage:fleetDamage==null?null:fleetDamage/n,a:a===null?null:a/n};
}
// Equal credit for clearing, flagship HP removed and mean enemy HP fraction
// removed. All three are already per departure. Rewarding arrivals again
// would double-count survival and give a harmless fleet free credit.
function value(p,wins){
  if(p?.mode==='kill')return p.kills;
  if(p?.mode==='balanced'&&Number.isFinite(p.fleetDamage)&&Number.isFinite(p.damage))
    return (wins+p.damage+p.fleetDamage)/3;
  return wins;
}
// Short comparisons of deck layouts use rates conditional on identical
// verified routes. Apply branch weights here, without a second route factor.
function layoutValue(diagnostics,mode,winRate){
  if(!mode)return winRate;
  const n=diagnostics.journeys.samples;
  const rows=diagnostics.branches?.length?diagnostics.branches:[{target:diagnostics.target,weight:1}];
  if(rows.some(row=>row.journeys&&row.journeys.samples!==n))return winRate;
  const stats=sample(rows,1);
  return stats?value({...stats,mode},winRate*n)/n:winRate;
}
// Compare raw counts on matching batches, or rates across routes. Keep
// prescribed quest ranks and the legacy zero-win fallback for missing data.
function compare(a,b,aw,bw){
  // Use each plan's own score even in a mixed field. Falling back to S
  // for both sides of a missing reading could create a ranking cycle.
  if(!a&&!b)return 0;
  const gap=value(b,bw)-value(a,aw);
  if(gap||a?.mode!=='kill'&&b?.mode!=='kill'&&(aw||bw))return gap;
  return (b?.kills??0)-(a?.kills??0)||(b?.damage??0)-(a?.damage??0)||(b?.a??0)-(a?.a??0);
}
function rank(a,b){
  return compare(a.progress,b.progress,a.wins,b.wins)||b.wins-a.wins||b.arrivals-a.arrivals;
}
function rankRates(a,b){
  return compare(a.progress,b.progress,a.winRate,b.winRate)||b.winRate-a.winRate||
    (b.arrivalRate??-1)-(a.arrivalRate??-1);
}
module.exports={mode,sample,extend,rates,value,layoutValue,compare,rank,rankRates};
