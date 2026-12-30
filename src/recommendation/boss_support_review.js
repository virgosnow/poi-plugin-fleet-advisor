'use strict';
const {getEncounter}=require('../shared/route_data');
const {useBossSupport,useRouteSupport}=require('../domain/combat/sortie_summary');
const {measureProbe,victorySettings}=require('./route_probe');
const {fitKey,routeBasis,victorySeeds}=require('./boss_victory');
const {betterResult}=require('./route_groups');
const {branchProbabilities}=require('./boss_economy');
const progress=require('./boss_progress');
const perf=require('../shared/performance_trace');
const {isCombatMode}=require('../domain/combat/sortie_goal');

const LIMIT=16;
const rank=(a,b)=>progress.rankRates(a.questPlan,b.questPlan);
function rankPlans(rows){
  const goal=rows.find(r=>r.questPlan?.objectiveKey)?.questPlan.objectiveKey;
  if(goal&&rows.every(r=>!r.questPlan||r.questPlan.objectiveKey===goal))
    rows.sort((a,b)=>Number(!!b.questPlan)-Number(!!a.questPlan)||(betterResult(a,b)?-1:betterResult(b,a)?1:0));
}

// A fit is specific to its route. The same ordered slots on a different
// journey can arrive with different damage, ammo and morale.
function shortlist(passes){
  const field=[];
  for(const pass of passes){
    if(!pass.supportFits)continue;
    for(const base of pass.recommendations){
      const {routeKey,questPlan:plan,route}=base;
      if(!route.area.startsWith('5-')||!pass.supportFits.has(routeKey)||!isCombatMode(plan?.progress?.mode)||
        !getEncounter(route.area).bossNodes?.includes(plan.destination))continue;
      const option=pass.finalRoutes.get(routeKey),seen=new Set();
      for(const row of [base,...pass.supportFits.get(routeKey)]){
        const p=row.questPlan,key=fitKey(row.scheme);
        if(seen.has(key)||p.objectiveKey!==plan.objectiveKey||p.destination!==plan.destination||
          p.progress?.mode!==plan.progress.mode||p.progress.mode==='kill'&&
          (!Number.isFinite(p.progress.kills)||p.progress.kills<0||p.progress.kills>p.progress.arrivals)||
          !Number.isFinite(p.progress.s)||p.progress.s<0||!Number.isFinite(p.progress.arrivals)||
          p.progress.arrivals<p.progress.s||p.progress.arrivals>1)continue;
        seen.add(key);
        field.push({row,base,option,reuse:pass.supportEntries?.get(p)});
      }
    }
  }
  // Keep the global leaders, plus the highest ranked fit for each route
  // they missed. A represented route never gets another slot by default.
  const seenRoutes=new Set();
  return field.sort((a,b)=>rank(a.row,b.row)).filter(({row},index)=>{
    if(index>=LIMIT&&seenRoutes.has(row.routeKey))return false;
    seenRoutes.add(row.routeKey);
    return true;
  });
}

function request({row,option,reuse},pairedSupport,routeSupport){
  const {route,scheme,questPlan:plan}=row;
  const {code,rank,destination,objectiveKey}=plan;
  const basis=routeBasis(row,option,destination);
  if(!basis)return null;
  if(basis.paths.length>1&&!basis.probabilities){
    const probabilities=branchProbabilities(route,option,basis);
    if(!probabilities)return null;
    basis.probabilities=probabilities;
  }
  const report={valid:true,scheme,route,metrics:{airPower:route.airControl?.fleetAirPower}};
  return {report,option,basis,goal:{code,rank,destination,objectiveKey},pairedSupport,routeSupport,reuse:routeSupport?undefined:reuse};
}

// The gate belongs to the complete original series. Force paired draws in
// every worker chunk and verify the match before copying the supported outcome.
function withSupport(row,readings,pairedSupport,routeSupport){
  if(readings.some(r=>!r?.progress||r.incomplete&&!r.combinedS||r.unmatched))return null;
  const plan=row.questPlan,p=plan.progress,stats=progress.extend({},readings,p.mode);
  if(!stats||stats.s==null||stats.samples!==readings.length*victorySettings.samples)return null;
  if(routeSupport){
    // Recompute both combat terms and repair costs from the same supported
    // journeys. Never divide a new Boss outcome by the original visits.
    if(p.mode==='kill'&&stats.kills==null||pairedSupport&&stats.arrivals>0&&
      (stats.supportedS==null||p.mode==='kill'&&stats.supportedKills==null))return null;
    const wins=plan.rank==='A'?stats.a:stats.s;
    if(wins==null||p.cost&&!stats.cost)return null;
    const progressRates=progress.rates({progress:stats});
    const {encounterRisk,...updated}=plan;
    return {...row,questPlan:{...updated,progress:{...progressRates,unsupportedArrival:p.arrivals},
      winRate:wins/stats.samples,arrivalRate:progressRates.arrivals,
      ...(plan.wins!=null?{wins,arrivals:stats.arrivals}:{})}};
  }
  if(stats.supportedS==null||Math.abs(stats.s/stats.samples-p.s)>1e-8||
    Math.abs(stats.arrivals/stats.samples-p.arrivals)>1e-8)return null;
  const paired={...p,supportedS:stats.supportedS/stats.samples};
  if(p.mode==='kill'){
    if(stats.supportedKills==null||stats.kills==null||Math.abs(stats.kills/stats.samples-p.kills)>1e-8)return null;
    paired.supportedKills=stats.supportedKills/stats.samples;
  }
  return {...row,questPlan:{...plan,progress:paired}};
}

function* finishSearch(store,passes){
  const field=shortlist(passes),groups=new Map(),winners=new Map();
  // Make the decision once, after truncating the joint field. Even a
  // strong incumbent must compete on the same terms as its challengers.
  const routeSupport=field.some(({row})=>useRouteSupport(row.questPlan.progress.arrivals));
  const enabled=field.some(({row})=>{
    const {s,arrivals}=row.questPlan.progress;
    return useBossSupport(s,arrivals);
  });
  if(enabled||routeSupport)for(const entry of field){
    const {samples}=entry.row.questPlan;
    const input=request(entry,enabled,routeSupport);
    if(!input)continue;
    const n=samples/(victorySettings.samples*input.basis.paths.length);
    if(!Number.isSafeInteger(n)||n<1)continue;
    if(!groups.has(n))groups.set(n,[]);
    entry.input=input;
    groups.get(n).push(entry);
  }
  for(const [n,group] of groups){
    const {area,phase}=group[0].row.route;
    if(enabled)perf.count('bossSupport.finalists',group.length);
    if(routeSupport)perf.count('routeSupport.finalists',group.length);
    const readings=yield* measureProbe(store,'boss-final',{area,phase},group.map(e=>e.input),victorySeeds(n));
    if(readings.length!==n*group.length)continue;
    for(const [i,entry] of group.entries())
      entry.reviewed=withSupport(entry.row,readings.slice(i*n,(i+1)*n),enabled,routeSupport);
  }
  for(const {base,reviewed} of field){
    if(reviewed&&(!winners.has(base)||betterResult(reviewed,winners.get(base))))winners.set(base,reviewed);
  }
  return passes.map(pass=>{
    if(!pass.supportFits)return pass;
    const rows=pass.recommendations.map(row=>winners.get(row)||row);
    if(winners.size)rankPlans(rows);
    return pass.publish(rows,field.length?enabled:undefined,field.length?routeSupport:undefined);
  });
}
module.exports={rankPlans,shortlist,finishSearch};
