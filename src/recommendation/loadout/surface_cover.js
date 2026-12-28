'use strict';
const {preservesRouting}=require('../../application/joint_fitting_comparison');
const {preservesEnrouteParity}=require('../../application/surface_air_comparison');
const {superiorityBeneficiaries}=require('../scoring');
const {nightDoubles}=require('./boss_fitting');
const progress=require('../boss_progress');
const {equipmentForFleet}=require('./equipment_borrowing');

// These are distinct thresholds, not a distribution over the listed formations.
// The ordinary route score still reports the maximum and its actual shortfall.
function coverage(scores,destination){
  const reference=scores?.routeAirReference,estimate=scores?.routeAirEstimate;
  if(reference?.status!=='known'||reference.landBase||estimate?.status!=='estimated'||!estimate.paths?.length)return null;
  const node=reference.nodes.find(n=>n.id===destination&&n.boss&&n.kind==='battle');
  if(!(node?.enemyAirPower>0)||node.enemyAirPowerRange||node.issues?.length)return null;
  const powers=[...new Set([node.enemyAirPower,...(node.airFormations||[]).map(f=>f.enemyAirPower)])]
    .filter(n=>Number.isFinite(n)&&n>0);
  const arrivals=estimate.paths.map(path=>path.boss?.node===destination?path.boss.before?.min:null);
  if(!arrivals.every(Number.isFinite)||powers.some(n=>n>node.enemyAirPower))return null;
  const power=Math.min(...arrivals),covered=powers.filter(n=>power>=Math.ceil(n*1.5)).length;
  const fragile=scores.aircraftRisk?.slots.filter(s=>s.type===11&&s.risk>=.35).length||0;
  return {covered,full:covered===powers.length,parity:power>node.enemyAirPower*2/3,fragile};
}

function coverCandidates(store,base,{option,bases,inventory,heldSlots,automaticFilters,fit},destination){
  const {scores,scheme,route}=base;
  if(!fit||!inventory||bases?.length||scores?.airPriority==='combat'||scores?.groundAttack?.targets?.length||
    route.ships.some(s=>[7,11,13,14,18].includes(s.stype))||!route.ships.some(s=>[3,4,6,21].includes(s.stype)))return [];
  const prior=coverage(scores,destination);
  if(!prior||!superiorityBeneficiaries(store,scheme))return [];
  const fighterHeavy=route.airControl?.fleetAirPower?.slots?.filter(s=>s.aircraftType===45).length>=2;
  if(!prior.fragile&&!fighterHeavy&&prior.full)return [];
  const stock=equipmentForFleet(inventory,scheme.ships,automaticFilters);
  if(!stock.some(item=>item.master.api_type[2]===45))return [];
  const {surfaceCoverFits}=require('./surface_cover_fits');
  const tiers=new Map(),doubles=nightDoubles(store,base);
  for(const proposal of surfaceCoverFits(store,scheme,stock,heldSlots,scores.aircraftRisk)){
    const candidate=fit({name:'surface-cover',scheme:proposal});
    if(!candidate)continue;
    const {row}=candidate,next=coverage(row.scores,destination);
    if(!next?.covered||!next.parity||next.fragile>prior.fragile||
      row.scores.openingAswCount<scores.openingAswCount||row.scores.specialAttack?.bonus<scores.specialAttack?.bonus||
      !preservesRouting(base,row,option,bases)||!preservesEnrouteParity(store,base,row,option,bases))continue;
    const night=nightDoubles(store,row),spotters=superiorityBeneficiaries(store,row.scheme);
    if(night<doubles||!spotters)continue;
    // Keep a complete, useful outfit per breakpoint. More planes within the
    // same tier are not a reason to sacrifice a scout, gun or opening attack.
    const priority=[-next.fragile,night,row.scores.openingTorpedoCount,spotters,row.scores.strengthProxy];
    const old=tiers.get(next.covered),i=priority.findIndex((v,k)=>v!==old?.priority[k]);
    if(!old||i>=0&&priority[i]>old.priority[i])tiers.set(next.covered,{candidate,priority});
  }
  return [...tiers.keys()].sort((a,b)=>b-a).slice(0,3).map(key=>tiers.get(key).candidate);
}

// Compare once with the exact leader, never grant a second margin on a tie.
function preferCover(base,trials,destination){
  if(base.unmatched||base.incomplete)return base;
  const field=[base,...trials.filter(p=>p.batches===base.batches&&!p.unmatched&&!p.incomplete)];
  field.sort(progress.rank);
  const leader=field[0],old=coverage(leader.row.scores,destination),n=64*leader.batches;
  if(!old||!leader.wins||n<1024)return leader;
  let best=leader,chosen=old;
  for(const plan of field){
    const next=coverage(plan.row.scores,destination);
    if(!next?.covered||!next.parity||next.fragile>old.fragile||plan.arrivals<leader.arrivals-.005*n||
      plan.row.scores.openingTorpedoCount<leader.row.scores.openingTorpedoCount)continue;
    // A conservative representative can miss both the lower air threshold
    // and a bomber wipe-out. Allow the wider trade only when fixing both.
    const protect=!leader.encounters&&!plan.encounters&&old.fragile>next.fragile&&next.covered>old.covered&&!old.parity;
    const margin=protect ? .04 : .01;
    const allowed=Math.min(n*margin,leader.wins*.08);
    if(leader.wins-plan.wins>allowed||progress.compare(plan.progress,leader.progress,plan.wins,leader.wins)>allowed)continue;
    if(next.covered>chosen.covered||next.covered===chosen.covered&&next.fragile<chosen.fragile){best=plan;chosen=next;}
  }
  return best;
}
module.exports={coverage,coverCandidates,preferCover};
