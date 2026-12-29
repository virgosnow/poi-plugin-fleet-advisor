'use strict';
const routeData=require('../shared/route_data');
const progress=require('./boss_progress');
const plans=require('../domain/routes/route_plans');
const air=require('../domain/routes/route_air');
const {stateFor}=require('../domain/combat/enemy_land_air');
const {preservesRouting}=require('../application/joint_fitting_comparison');
const {preservesRoles}=require('./loadout/surface_air_recovery');
const {nightDoubles}=require('./loadout/boss_fitting');
const {superiorityBeneficiaries}=require('./scoring');
const resources=require('./resource_routes');
const {routeDifficulty}=require('./route_economy');

// This gate only opens additional hull trials. All measured outfits
// compete by the same score; there is no second economy bonus.
function comfortable(p){
  if(!p?.progress?.cost||p.progress.mode!=='balanced'||p.incomplete||p.unmatched||p.dispatch||p.batches<16)return false;
  const d=routeDifficulty(p.row.profile),n=64*p.batches;
  return (d.enabled||d.ordinarySurface)&&p.arrivals>=n*.92&&progress.conditional(p.wins,p.arrivals)>=.90;
}

function ordinaryBoss(option,goal,route){
  if(goal.code!=null||goal.rank!=='S'||option.adaptivePlan||option.fallback||option.training||option.resource||
    option.resourceGoal||option.saury||require('./transport_farming').applies(option)||require('./dual_target_farming').applies(option)||
    option.arrivalMode&&option.arrivalMode!=='boss'||route.target!=='boss'||!route.area)return false;
  const map=routeData.getRoute(route.area);
  return (route.phase?map.bossPhases?.[route.phase]:map.bossNodes)?.includes(goal.destination)===true;
}

// A merged route's total probability alone cannot identify its branch mix.
// Use the same absolute probabilities for the supply estimate and for checking
// the normalized weights returned by each simulation batch.
function branchProbabilities(route,option,basis){
  const {branches}=plans.optionPlanning(route,option);
  const values={};let total=0;
  for(const nodes of basis.paths){
    const key=nodes.join('>'),p=branches?.find(b=>b.nodes.join('>')===key)?.chance?.probability;
    if(!(p>0&&p<=1)||!Number.isFinite(p)||key in values)return null;
    values[key]=p;total+=p;
  }
  return Math.abs(total-basis.probability)<1e-9?values:null;
}

function supply(store,{row,basis}){
  if(basis.paths.length>1&&!basis.economyProbabilities)return null;
  for(const entry of row.scheme.ships){
    const master=store.const?.$ships?.[store.info?.ships?.[entry.id]?.api_ship_id];
    if(!(master?.api_fuel_max>0&&master?.api_bull_max>0))return null;
  }
  let total=0;
  for(const nodes of basis.paths){
    const {fuel,ammo}=resources.pathCost(store,row.scheme,row.route.area,nodes);
    if(!Number.isFinite(fuel)||!Number.isFinite(ammo)||fuel<0||ammo<0)return null;
    const weight=basis.paths.length===1?1:basis.economyProbabilities[nodes.join('>')]/basis.probability;
    total+=(fuel+ammo)*weight;
  }
  return total>0&&Number.isFinite(total)?total:null;
}

const states=['loss','disadvantage','none','parity','superiority','supremacy'];
function airTier(step){
  const own=step?.before?.min,required=step?.required?.supremacy;
  if(!Number.isFinite(own)||!Number.isFinite(required))return -1;
  return states.indexOf(stateFor(own,required===1?0:required/3));
}
function retainsAir(old,next){
  if(!old)return true;
  if(old.status==='unknown'||!next||next.status==='unknown')return false;
  if(['superiority','supremacy'].some(key=>old.margins?.[key]?.min>=0&&!(next.margins?.[key]?.min>=0)))return false;
  return (old.paths||[]).every((path,i)=>path.steps.every((step,j)=>{
    const other=next.paths?.[i]?.steps?.[j];
    return other&&other.node===step.node&&other.round===step.round&&airTier(step)>=0&&airTier(other)>=airTier(step);
  }));
}
function preservesFit(store,base,next){
  const a=base.scores,b=next.scores;
  if(!a||!b||!Number.isFinite(a.airRankingTier)||!Number.isFinite(b.airRankingTier)||!preservesRoles(a,b)||
    b.airGoalTier<a.airGoalTier||b.airGoalShortfall>a.airGoalShortfall||!retainsAir(a.routeAirEstimate,b.routeAirEstimate)||
    b.openingAswCount<a.openingAswCount||b.dayShellingRounds<a.dayShellingRounds||
    (a.nightSupport?.supportTier||0)>(b.nightSupport?.supportTier||0)||
    a.specialAttack?.bonus>0&&(!(b.specialAttack?.bonus>=a.specialAttack.bonus)||a.specialAttack.label!==b.specialAttack.label||
      JSON.stringify(a.specialAttack.participants)!==JSON.stringify(b.specialAttack.participants)))return false;
  return nightDoubles(store,next)>=nightDoubles(store,base)&&
    superiorityBeneficiaries(store,next.scheme)>=superiorityBeneficiaries(store,base.scheme);
}

// Compare cheaper challengers on the same path, dispatch and full seed set.
function* compare(store,option,best,{economyFits,register,completed,pilot,measure}){
  const samples=best.batches*64;
  if(samples<1024||!(best.wins>=samples*.5)||best.unmatched)return best;
  const baseline=supply(store,best);if(!baseline)return best;
  const easy=comfortable(best);
  const bases=best.dispatch?.bases,base=best.row;
  const raw=air.routeAirReference(base.route,base.route.area,{examples:best.basis.paths});
  const reference=air.withLandBases(store,raw,bases,base.route.area);
  const estimate=row=>air.estimateRouteAir(row.route.airControl?.fleetAirPower,reference);
  const oldAir=estimate(base);
  if(oldAir.status!=='estimated')return best;
  const extra=(economyFits?.(best,easy)||[]).slice(0,2).map(register).filter(Boolean);
  const prices=new Map(),trials=new Map();
  for(const p of new Set([...extra,...completed,...pilot])){
    if(p===best||p.unmatched||p.dispatch!==best.dispatch||p.batches>best.batches||p.batches<best.batches&&trials.size>=2)continue;
    const row=p.row;
    if(row.route.area!==base.route.area||row.route.phase!==base.route.phase||row.routeKey!==base.routeKey||
      row.route.target!==base.route.target||row.route.encounterStage!==base.route.encounterStage||
      row.route.probability!==base.route.probability||p.basis.probability!==best.basis.probability||
      JSON.stringify(p.basis.paths)!==JSON.stringify(best.basis.paths)||
      JSON.stringify(p.basis.economyProbabilities)!==JSON.stringify(best.basis.economyProbabilities))continue;
    const cost=supply(store,p);
    if(!cost||cost>baseline*.85+1e-9||!preservesRouting(base,row,option,bases)||!preservesFit(store,base,row)||
      !retainsAir(oldAir,estimate(row)))continue;
    prices.set(p,cost);
    if(p.batches<best.batches)trials.set({...p},p);
  }
  // Copy prefixes: an interrupted extension must not alter a completed reading.
  if(trials.size){
    const measured=yield* measure([...trials.keys()],best.batches,'boss-final');
    for(const trial of measured){
      const original=trials.get(trial);
      Object.assign(original,trial);
      if(!completed.includes(original))completed.push(original);
    }
  }
  if(best.progress?.cost){
    const contenders=[...prices.keys()].filter(p=>!p.unmatched&&!p.incomplete&&
      p.batches===best.batches&&p.progress?.cost);
    return [best,...contenders].sort(progress.rank)[0];
  }
  // Legacy readings with no measured costs keep the supply-only guard.
  const margin=samples*.01;
  const eligible=[...prices.keys()].filter(p=>!p.unmatched&&p.batches===best.batches&&p.wins>=samples*.5&&
    p.wins>=best.wins-margin&&p.arrivals>=best.arrivals-margin&&
    progress.compare(p.progress,best.progress,p.wins,best.wins)<=margin);
  return eligible.sort((a,b)=>prices.get(a)-prices.get(b)||b.wins-a.wins||b.arrivals-a.arrivals)[0]||best;
}
module.exports={ordinaryBoss,branchProbabilities,preservesFit,compare,comfortable};
