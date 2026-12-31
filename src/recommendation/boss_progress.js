'use strict';
const {scoringMode,isCombatMode}=require('../domain/combat/sortie_goal');
const {fields,resourceCost,balancedScore}=require('../domain/combat/sortie_summary');
// Normalize once per comparison field, never in the sort comparator. A
// cached observation can enter several different fields, so replace its
// summary locally rather than writing a field-dependent divisor into it.
function normalizeTransport(plans){
  const field=plans.filter(plan=>plan?.progress?.mode==='transport');
  if(!field.length)return;
  const reference=Math.max(...field.map(({progress:p})=>Math.max(p.usefulTP||0,p.tpReference||0)));
  if(!reference)return;
  for(const plan of field){
    if(plan.progress.tpReference!==reference)plan.progress={...plan.progress,tpReference:reference};
    if(plan.comparisons?.some(c=>c.progress?.mode==='transport'&&c.progress.tpReference!==reference))
      plan.comparisons=plan.comparisons.map(c=>c.progress?.mode==='transport'?
        {...c,progress:{...c.progress,tpReference:reference}}:c);
  }
}

function mode(route,goal){
  return scoringMode(route,{questRank:goal.code||goal.rank==='arrival'?goal.rank:undefined},goal.destination);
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
function sample(rows,probability,arrivalOnly=false){
  const samples=rows[0]?.journeys?.samples;
  if(!(samples>0))return null;
  const loads=rows[0]?.target?.transport&&rows.map(row=>row.target?.transport);
  const usefulTP=loads?.every(t=>Number.isFinite(t?.s)&&Number.isFinite(t.a)&&t.s>=t.a&&t.a>=0)?
    Math.max(...loads.map(t=>t.s)):null;
  let transportPoints=usefulTP===null?null:0,nightDamage=0;
  let arrivals=0,kills=0,damage=0,fleetDamage=0,a=0,s=0,supportedS=0,supportedKills=0,engagements;
  for(const {target,weight,journeys} of rows){
    if(!target&&!arrivalOnly||journeys?.samples!==samples)return null;
    const {flagshipSunk,flagshipDamage,aOrBetter}=target||{};
    const visits=arrivalOnly?journeys.completed:target.visits;
    if(!Number.isInteger(visits)||visits<0||visits>samples)return null;
    if(!visits)continue;
    const w=weight*probability;
    arrivals+=w*visits;
    // Damage is diagnostic for ordinary Boss fights. It is never needed
    // to compute the two combat rates.
    const count=v=>Number.isInteger(v)&&v>=0&&v<=visits;
    if(arrivalOnly)continue;
    const night=target.nightFlagshipDamageSum;
    if(nightDamage!==null)nightDamage=Number.isFinite(night)&&night>=0&&night<=visits?nightDamage+w*night:null;
    if(s!==null)s=count(target.sVictories)?s+w*target.sVictories:null;
    if(supportedS!==null)supportedS=count(target.supportedSVictories)?supportedS+w*target.supportedSVictories:null;
    if(supportedKills!==null)supportedKills=count(target.supportedFlagshipSunk)?supportedKills+w*target.supportedFlagshipSunk:null;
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
  return {samples,arrivals,...(transportPoints!==null?{transportPoints,usefulTP}:{}),...(cost?{cost}:{}),...(engagements?{engagements}:{}),kills,damage,fleetDamage,a,s,
    ...(arrivals&&!arrivalOnly&&nightDamage!==null?{nightDamage}:{}),
    ...(arrivals&&supportedS!==null?{supportedS}:{}),...(arrivals&&supportedKills!==null?{supportedKills}:{})};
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
  if(!mode||plan.batches&&!plan.progress||suffix.some(r=>!r.progress||r.incomplete&&!r.combinedS&&!r.modelWeights||r.unmatched))return null;
  const sum=plan.progress?{...plan.progress}:{mode,samples:0,arrivals:0,kills:0,damage:0,fleetDamage:0,a:0,s:0};
  {
    const parts=suffix.map(r=>r.progress);
    if(plan.progress)parts.push(plan.progress);
    const visited=parts.filter(p=>p.arrivals>0);
    for(const key of ['supportedS','supportedKills','nightDamage']){
      if(isCombatMode(mode)&&visited.length&&visited.every(p=>Number.isFinite(p[key])))
        sum[key]=visited.reduce((n,p)=>n+p[key],0);
      else delete sum[key];
    }
    const cost=costTotals(parts);
    if(cost)sum.cost=cost;
    else delete sum.cost;
    delete sum.tpReference;
    if(mode==='transport'&&parts.every(p=>Number.isFinite(p.transportPoints))){
      sum.transportPoints=parts.reduce((total,p)=>total+p.transportPoints,0);
      sum.usefulTP=Math.max(...parts.map(p=>p.usefulTP||0));
    }else{
      delete sum.transportPoints;delete sum.usefulTP;
    }
  }
  for(const {progress:p} of suffix){
    sum.samples+=p.samples;
    sum.arrivals+=p.arrivals;
    if(p.engagements&&isCombatMode(mode))sum.engagements=mergeCourses(sum.engagements,p.engagements,1);
    for(const key of ['kills','damage','fleetDamage','a','s'])
      sum[key]=sum[key]==null||p[key]==null?null:sum[key]+p[key];
  }
  return sum;
}
function rates(plan){
  const {mode,samples:n,arrivals,kills,damage,fleetDamage,a,s,cost,transportPoints,supportedS,supportedKills}=plan.progress;
  const mean=cost&&Object.fromEntries(fields.map(k=>[k,cost[k]/cost.samples]));
  const rate=v=>v==null?null:v/n;
  return {mode,arrivals:arrivals/n,...(Number.isFinite(transportPoints)?{transportPoints:rate(transportPoints),
    usefulTP:plan.progress.usefulTP,...(plan.progress.tpReference?{tpReference:plan.progress.tpReference}:{})}:{}),
    ...(mean?{cost:mean}:{}),kills:rate(kills),damage:rate(damage),fleetDamage:rate(fleetDamage),a:rate(a),s:rate(s),
    ...(supportedS!=null?{supportedS:rate(supportedS)}:{}),...(supportedKills!=null?{supportedKills:rate(supportedKills)}:{})};
}
function scoredS(p,wins){
  return p.mode==='balanced'&&Number.isFinite(p.supportedS)?p.supportedS:p.s??wins;
}
// Preserve the requested victory rank separately from the gauge outcome.
const scoredKills=p=>p.supportedKills??p.kills??0;
function successes(plan){
  return plan.progress?.mode==='kill'?scoredKills(plan.progress):plan.winRate??plan.wins;
}
function conditional(wins,arrivals){
  return arrivals>0?wins/arrivals:0;
}
function encounterValue(p,wins){
  const reference=p.tpReference??p.usefulTP;
  if(Number.isFinite(reference)){
    const amount=p.expectedTP??conditional(p.transportPoints,p.arrivals);
    if(Number.isFinite(amount))return reference>0?Math.min(1,amount/reference):0;
  }
  const s=p.s??wins;
  return conditional(Number.isFinite(p.a)?s+(p.a-s)*.7:s,p.arrivals);
}
// Match the caller's units (raw samples or rates). Diversion and retreat
// reduce arrival only. The outcome is conditional on actually fighting.
function value(p,wins){
  if(!p||!Number.isFinite(p.arrivals))return wins;
  const n=p.samples??1,c=p.cost;
  if(p.mode==='arrival')return n*balancedScore(p.arrivals/n,null,resourceCost(c));
  const s=scoredS(p,wins);
  let outcome=conditional(p.mode==='kill'?scoredKills(p):s,p.arrivals);
  if(p.mode==='transport'&&Number.isFinite(p.a)){
    outcome=encounterValue(p,wins);
  }
  return n*balancedScore(p.arrivals/n,outcome,resourceCost(c));
}
// Short comparisons of deck layouts use rates conditional on identical
// verified routes. Apply branch weights here, without a second route factor.
function layoutSample(diagnostics){
  const n=diagnostics.journeys.samples;
  const rows=diagnostics.branches?.length?diagnostics.branches:[{target:diagnostics.target,weight:1,
    journeys:diagnostics.journeys,cost:diagnostics.cost}];
  if(rows.some(row=>row.journeys&&row.journeys.samples!==n))return null;
  return sample(rows,1);
}
function layoutValue(diagnostics,mode,winRate){
  if(!mode)return winRate;
  const n=diagnostics.journeys.samples,stats=layoutSample(diagnostics);
  return stats?value({...stats,mode},winRate*n)/n:winRate;
}
// Compare raw counts on matching batches, or rates across routes. Keep
// prescribed quest ranks and the legacy zero-win fallback for missing data.
function compare(a,b,aw,bw){
  // Use each plan's own score even in a mixed field. Falling back to S
  // for both sides of a missing reading could create a ranking cycle.
  if(!a&&!b)return 0;
  return value(b,bw)-value(a,aw);
}
function rank(a,b){
  return compare(a.progress,b.progress,a.wins,b.wins)||successes(b)-successes(a)||b.arrivals-a.arrivals;
}
function rankRates(a,b){
  // A route outside the shortlist or a failed replay still has a useful
  // baseline, but cannot displace a finalist with a verified support score.
  const paired=plan=>plan.progress?.unsupportedArrival!=null||Number.isFinite(plan.progress?.mode==='kill'?plan.progress.supportedKills:plan.progress?.supportedS);
  return Number(paired(b))-Number(paired(a))||compare(a.progress,b.progress,a.winRate,b.winRate)||successes(b)-successes(a)||
    (b.arrivalRate??-1)-(a.arrivalRate??-1);
}
// Search thresholds only. A near-tied alternative must satisfy all
// requirements on its own; don't assemble a fictitious fleet from maxima.
// Quest success remains a diagnostic for expanding the search. Spend a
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
  if(first.progress?.mode==='transport')return !(first.progress.a>=.20&&first.arrivalRate>=.60);
  const complete=p=>fraction(p.arrivalRate)&&isCombatMode(p.progress?.mode);
  if(!complete(first))return first.winRate<.20;
  const score=p=>value(p.progress,p.winRate),leader=score(first);
  return !plans.some(p=>{
    if(p?.rank!=='S'||p.code||p.objectiveKey!==first.objectiveKey||p.destination!==first.destination||
      !fraction(p.winRate)||!complete(p)||p.progress.mode!==first.progress.mode||score(p)<leader-.02)return false;
    if(p.arrivalRate<.60)return automatic&&Number.isInteger(p.samples)&&p.samples>=1024&&
      p.arrivalRate>=.50&&successes(p)>=.40;
    return successes(p)>=.20||successes(p)>=.15&&p.arrivalRate>=.75;
  });
}
module.exports={normalizeTransport,mode,successes,sample,extend,rates,scoredS,conditional,encounterValue,value,layoutSample,layoutValue,compare,rank,rankRates,weakQuestPlan,needsBroaderSearch};
