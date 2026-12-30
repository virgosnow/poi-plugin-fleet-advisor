'use strict';
const routeData=require('../shared/route_data');
const {fields,resourceCost}=require('../domain/combat/sortie_summary');
const halfCreditCost=500;
// Normalize expected cargo per Boss encounter before weighting it.
const transportScale=100;

// Keep explicit objectives separate from ordinary fleet selection.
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
// Branch data are raw sums. Average over all departures before applying
// diminishing returns, so splitting a batch never changes its score.
function costTotals(rows){
  const sum={samples:0,fuel:0,ammo:0,repairFuel:0,steel:0,buckets:0};
  for(const {cost,weight=1,journeys} of rows){
    const n=journeys?.samples??cost?.samples;
    if(!cost||!(n>0)||!Number.isFinite(n))return null;
    sum.samples+=weight*n;
    for(const key of fields){
      if(!Number.isFinite(cost[key])||cost[key]<0)return null;
      sum[key]+=weight*cost[key];
    }
  }
  return sum.samples>0?sum:null;
}
// Pool successes and visits separately. A small branch or a seed with
// one arrival must not get the same vote as a full batch of Boss fights.
const courses=['disadvantage','reverse'];
function sample(rows,probability){
  const samples=rows[0]?.journeys?.samples;
  if(!(samples>0))return null;
  let transportPoints=rows[0]?.target?.transport?0:null;
  let arrivals=0,kills=0,damage=0,fleetDamage=0,a=0,engagements;
  for(const {target,weight,journeys} of rows){
    if(!target||journeys?.samples!==samples)return null;
    const {visits,flagshipSunk,flagshipDamage,aOrBetter}=target;
    if(!Number.isInteger(visits)||visits<0||visits>samples)return null;
    if(!visits)continue;
    const w=weight*probability;
    arrivals+=w*visits;
    // Damage is diagnostic for ordinary Boss fights. It is never needed
    // to compute the two combat rates.
    const count=v=>Number.isInteger(v)&&v>=0&&v<=visits;
    if(kills!==null)kills=count(flagshipSunk)?kills+w*flagshipSunk:null;
    if(a!==null)a=count(aOrBetter)?a+w*aOrBetter:null;
    if(transportPoints!==null){
      const {transport,sVictories}=target;
      // A-or-better includes S. Sum cargo before pooling visits across routes and seeds.
      if(transport&&count(sVictories)&&count(aOrBetter)&&aOrBetter>=sVictories)
        transportPoints+=w*(sVictories*transport.s+(aOrBetter-sVictories)*transport.a);
      else transportPoints=null;
    }
    if(damage!==null)damage=fraction(flagshipDamage)?damage+w*visits*flagshipDamage:null;
    if(fleetDamage!==null)fleetDamage=fraction(target.fleetDamage)?fleetDamage+w*visits*target.fleetDamage:null;
    if(target.engagements)engagements=mergeCourses(engagements,target.engagements,w);
  }
  const cost=costTotals(rows);
  return {samples,arrivals,...(transportPoints!==null?{transportPoints}:{}),...(cost?{cost}:{}),...(engagements?{engagements}:{}),kills,damage,fleetDamage,a};
}
function mergeCourses(base,extra,weight){
  const result={};
  for(const key of courses){
    const prev=base?.[key],next=extra[key];
    result[key]={visits:(prev?.visits||0)+weight*next.visits,wins:(prev?.wins||0)+weight*next.wins};
  }
  return result;
}
function extend(plan,suffix,mode){
  if(!mode||plan.batches&&!plan.progress||suffix.some(r=>!r.progress||r.incomplete&&!r.combinedS||r.unmatched))return null;
  const sum=plan.progress?{...plan.progress}:{mode,samples:0,arrivals:0,kills:0,damage:0,fleetDamage:0,a:0};
  if(mode==='balanced'){
    const parts=suffix.map(r=>r.progress);
    if(plan.progress)parts.push(plan.progress);
    const cost=costTotals(parts);
    if(cost)sum.cost=cost;
    else delete sum.cost;
    if(parts.every(p=>Number.isFinite(p.transportPoints)))
      sum.transportPoints=parts.reduce((total,p)=>total+p.transportPoints,0);
    else delete sum.transportPoints;
  }
  for(const {progress:p} of suffix){
    sum.samples+=p.samples;
    sum.arrivals+=p.arrivals;
    if(p.engagements&&mode==='balanced')sum.engagements=mergeCourses(sum.engagements,p.engagements,1);
    for(const key of ['kills','damage','fleetDamage','a'])
      sum[key]=sum[key]==null||p[key]==null?null:sum[key]+p[key];
  }
  return mode==='kill'&&sum.kills===null?null:sum;
}
function rates(plan){
  const {mode,samples:n,arrivals,kills,damage,fleetDamage,a,cost,transportPoints}=plan.progress;
  const mean=cost&&Object.fromEntries(fields.map(k=>[k,cost[k]/cost.samples]));
  const rate=v=>v==null?null:v/n;
  return {mode,arrivals:arrivals/n,...(Number.isFinite(transportPoints)?{transportPoints:rate(transportPoints)}:{}),
    ...(mean?{cost:mean}:{}),kills:rate(kills),damage:rate(damage),fleetDamage:rate(fleetDamage),a:rate(a)};
}
function conditional(wins,arrivals){
  return arrivals>0?wins/arrivals:0;
}
function encounterValue(p,wins){
  const credit=Number.isFinite(p.transportPoints)?p.transportPoints/transportScale:wins;
  return conditional(credit,p.arrivals);
}
// Match the caller's units (raw samples or rates). Diversion and retreat
// reduce arrival only. The second term is conditional on actually fighting.
function value(p,wins){
  if(p?.mode==='kill')return p.kills;
  if(p?.mode!=='balanced'||!Number.isFinite(p.arrivals))return wins;
  const n=p.samples??1,c=p.cost;
  const encounter=n*encounterValue(p,wins);
  const cost=resourceCost(c);
  // Without cost data retain the relative weights of the two known terms.
  const transport=Number.isFinite(p.transportPoints);
  if(cost===null)return transport?(p.arrivals+3*encounter)/4:(p.arrivals+encounter)/2;
  const combat=transport ? .2*p.arrivals+.6*encounter : .4*(p.arrivals+encounter);
  return combat+.2*n/(1+cost/halfCreditCost);
}
// Short comparisons of deck layouts use rates conditional on identical
// verified routes. Apply branch weights here, without a second route factor.
function layoutValue(diagnostics,mode,winRate){
  if(!mode)return winRate;
  const n=diagnostics.journeys.samples;
  const rows=diagnostics.branches?.length?diagnostics.branches:[{target:diagnostics.target,weight:1,
    journeys:diagnostics.journeys,cost:diagnostics.cost}];
  if(rows.some(row=>row.journeys&&row.journeys.samples!==n))return winRate;
  const stats=sample(rows,1);
  return stats&&(mode!=='kill'||stats.kills!==null)?value({...stats,mode},winRate*n)/n:winRate;
}
// Compare raw counts on matching batches, or rates across routes. Keep
// prescribed quest ranks and the legacy zero-win fallback for missing data.
function compare(a,b,aw,bw){
  // Use each plan's own score even in a mixed field. Falling back to S
  // for both sides of a missing reading could create a ranking cycle.
  if(!a&&!b)return 0;
  const gap=value(b,bw)-value(a,aw);
  if(gap||a?.mode!=='kill'&&b?.mode!=='kill')return gap;
  return (b?.kills??0)-(a?.kills??0)||(b?.damage??0)-(a?.damage??0)||(b?.a??0)-(a?.a??0);
}
function rank(a,b){
  return compare(a.progress,b.progress,a.wins,b.wins)||b.wins-a.wins||b.arrivals-a.arrivals;
}
function rankRates(a,b){
  return compare(a.progress,b.progress,a.winRate,b.winRate)||b.winRate-a.winRate||
    (b.arrivalRate??-1)-(a.arrivalRate??-1);
}
// Search thresholds only. A near-tied alternative must satisfy all
// requirements on its own; don't assemble a fictitious fleet from maxima.
// Quest ranking remains the requested victory rank per departure. Spend a
// single rescue pass only when both arrival and task success are poor. A
// preliminary fleet-only plan has a stricter gate while support is pending.
function weakQuestPlan(plan,pendingDispatch=false){
  return !!plan?.code&&['A','S'].includes(plan.rank)&&plan.samples>=1024&&
    fraction(plan.arrivalRate)&&fraction(plan.winRate)&&plan.winRate<=plan.arrivalRate&&
    plan.arrivalRate<.50&&plan.winRate<(pendingDispatch ? .10 : .20);
}
function needsBroaderSearch(plans,{automatic=true}={}){
  const first=plans[0];
  if(first?.rank!=='S'||first.code||!fraction(first.winRate))return false;
  const complete=p=>fraction(p.arrivalRate)&&(p.progress?.mode==='kill'?
    fraction(p.progress.kills)&&fraction(p.progress.damage):p.progress?.mode==='balanced');
  if(!complete(first))return first.winRate<.20;
  const score=p=>value(p.progress,p.winRate),leader=score(first);
  return !plans.some(p=>{
    if(p?.rank!=='S'||p.code||p.objectiveKey!==first.objectiveKey||p.destination!==first.destination||
      !fraction(p.winRate)||!complete(p)||p.progress.mode!==first.progress.mode||score(p)<leader-.02)return false;
    if(p.progress.mode==='kill')return p.arrivalRate>=.60&&p.progress.kills>=.20&&p.progress.damage>=.40||
      p.arrivalRate>=.75&&p.progress.kills>=.15&&p.progress.damage>=.50;
    const success=Number.isFinite(p.progress.transportPoints)?p.progress.a:p.winRate;
    if(p.arrivalRate<.60)return automatic&&Number.isInteger(p.samples)&&p.samples>=1024&&
      p.arrivalRate>=.50&&success>=.40;
    return success>=.20||success>=.15&&p.arrivalRate>=.75;
  });
}
module.exports={mode,sample,extend,rates,conditional,encounterValue,value,layoutValue,compare,rank,rankRates,weakQuestPlan,needsBroaderSearch};
