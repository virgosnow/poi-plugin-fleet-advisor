'use strict';
const {routeEncounters}=require('../../domain/combat/combat_encounters');
const {equipmentForFleet}=require('./equipment_borrowing');
const {preservesRouting}=require('../../application/joint_fitting_comparison');
const {armoredAlternatives,armoredCount}=require('../armored_carriers');
const {assessVictorySeeds}=require('../../application/combat_assessment');
const {victorySeeds,sampleOutcome,routeBasis}=require('../boss_victory');

// Spend extra comparisons on long-lived surface targets, not on training,
// installations or pure ASW. This is a search gate, not a damage multiplier.
function demandingBoss(profile,destination){
  if(!destination||!profile?.targetNodes?.includes(destination))return false;
  const node=profile.mapPreview?.nodes?.find(n=>n.id===destination);
  if(!node?.boss||node.kind!=='battle')return false;
  const evidence=routeEncounters({...profile,routePaths:[{nodes:[destination]}],incomplete:false,truncated:false});
  return evidence.status==='known'&&evidence.nodes.some(n=>n.formations.some(f=>
    !f.escort.length&&f.ships[0]?.kind==='surface'&&f.ships.some(h=>h.kind==='surface'&&h.hp?.max>=150&&h.armor?.max>=100)));
}

// Retain a real representative at each cut without giving a carrier extra
// simulated damage. Stay within the ranking's existing eligibility set.
function armoredRepresentative(ranked,eligible){
  let best=null,count=0;
  for(const row of ranked){
    const n=armoredCount(row);
    if(n>count&&eligible(row)){best=row;count=n;}
  }
  return best;
}
function preservesCore(base,next,option,bases){
  const a=base.scores,b=next.scores;
  if(b.airRankingTier<a.airRankingTier||b.airGoalTier<a.airGoalTier||
    a.routeAirEstimate?.margins?.supremacy?.min>=0&&!(b.routeAirEstimate?.margins?.supremacy?.min>=0)||
    b.openingAswCount<a.openingAswCount||b.openingTorpedoCount<a.openingTorpedoCount||
    (b.groundAttack?.bonus||0)<(a.groundAttack?.bonus||0)||
    a.specialAttack?.bonus>0&&(b.specialAttack?.bonus<a.specialAttack.bonus||a.specialAttack.label!==b.specialAttack?.label||
      JSON.stringify(a.specialAttack.participants)!==JSON.stringify(b.specialAttack?.participants)))return false;
  return preservesRouting(base,next,option,bases);
}

// Compare the winner itself, not just the initial search seed. Only the
// automatic path supplies a roster and may change hulls or fleet order.
function continuityFits(store,base,{option,bases,roster,inventory,automaticFilters,heldSlots=[],lockedIds,lockedPositions,fit,refit}){
  const profile=base.profile,scheme=base.scheme;
  if(!base.route.ships.some(h=>[11,18].includes(h.stype)))return [];
  const {finisherFits,finisherOrders}=require('./night_finisher');
  const {nightCarrierFits}=require('./night_carrier');
  const seen=new Set([JSON.stringify(scheme.ships)]),output=[];
  function add(name,proposal){
    const candidate=fit({name,scheme:proposal});
    if(!candidate||!preservesCore(base,candidate.row,option,bases))return null;
    const key=JSON.stringify(candidate.row.scheme.ships);if(seen.has(key))return null;
    seen.add(key);output.push(candidate);return candidate.row;
  }
  const stock=row=>equipmentForFleet(inventory,row.scheme.ships,automaticFilters);
  const opts={profile,heldSlots,lockedPositions};
  let armored=null;
  if(roster&&base.route.ships.some(h=>h.stype===11)){
    for(const alternative of armoredAlternatives(store,scheme,roster,{lockedIds,heldSlots,inventory,automaticFilters})){
      const trial=refit(alternative);
      if(trial)armored=add('armored-carrier',trial);
      if(armored)break;
    }
  }
  const {hybridFinishers}=require('./hybrid_finisher');
  for(const proposed of hybridFinishers(store,scheme,inventory,{roster,lockedIds,heldSlots,automaticFilters})){
    const hybrid=add('hybrid-finisher',proposed);
    if(!hybrid)continue;
    if(armored){
      const ships=hybrid.scheme.ships.map((h,i)=>armored.scheme.ships[i].id!==scheme.ships[i].id?armored.scheme.ships[i]:h);
      add('armored-hybrid',{...scheme,ships});
    }
    break;
  }
  for(const proposed of finisherFits(store,scheme,stock(base),opts)){
    if(add('night-escort',proposed))break;
  }
  if(roster)for(const proposed of finisherOrders(store,scheme,opts))add('night-order',proposed);
  for(const row of [base,armored]){
    if(!row)continue;
    const fits=nightCarrierFits(store,row.scheme,stock(row),{heldSlots});
    // A large night package can cost more opening strikes than it earns.
    // Keep a second, less disruptive fit in the same pilot category.
    const changes=proposal=>proposal.ships.reduce((n,ship,i)=>n+ship.slots.filter((id,k)=>id!==row.scheme.ships[i].slots[k]).length,0);
    const first=fits.find(proposed=>add(row===base?'night-carrier':'armored-night',proposed));
    if(first&&row===base){
      const cheaper=fits.filter(f=>changes(f)<changes(first)).sort((a,b)=>changes(a)-changes(b));
      cheaper.find(proposed=>add('night-carrier',proposed));
    }
  }
  return output;
}
// Fixed-hull refits have no Boss competition record. Compare the actual
// proposed outfits on the same paths without changing the user's order.
function compareFixed(store,base,options,goal){
  const {option,bases}=options;
  if(!goal)return base;
  const {coverCandidates,preferCover}=require('./surface_cover');
  const cover=options.surfaceCover&&!options.challenger?coverCandidates(store,base,options,goal.destination):[];
  const cleared=!options.challenger&&base.route.area==='5-5'&&base.route.encounterStage==='after'&&goal.destination==='S';
  const decks=cleared?require('./cleared_cover').clearedCover(store,base,options):[];
  const demanding=demandingBoss(base.profile,goal.destination);
  if(!cover.length&&!decks.length&&!demanding)return base;
  const basis=routeBasis(base,option,goal.destination);
  if(!basis||basis.paths.length>4)return base;
  const fits=cover.length?cover:options.challenger?[{row:options.challenger}]:
    decks.concat(demanding?continuityFits(store,base,options):[]);
  if(!fits.length)return base;
  const seeds=victorySeeds(cover.length||decks.length?(goal.code?64:32):16);
  function measure(row){
    const trial=routeBasis(row,option,goal.destination);
    if(JSON.stringify(trial)!==JSON.stringify(basis))return null;
    const report={valid:true,scheme:row.scheme,route:row.route,metrics:{airPower:row.route.airControl?.fleetAirPower}};
    const results=assessVictorySeeds({store,report,option,landBases:bases,samples:64,timeBudgetMs:1200},seeds,{comparison:true});
    if(results.length!==seeds.length)return null;
    let wins=0,arrivals=0,encounters=false;
    for(const result of results){
      if(result.status!=='estimated'||result.refinementTimedOut)return null;
      const reading=sampleOutcome(result.diagnostics,basis,goal);
      if(!reading||reading.unmatched||(cover.length||decks.length)&&reading.incomplete)return null;
      encounters||=!!reading.encounters;
      wins+=reading.wins;arrivals+=reading.arrivals;
    }
    return {row,wins,arrivals,batches:seeds.length,encounters};
  }
  const initial=measure(base);if(!initial)return base;
  if(cover.length)return preferCover(initial,cover.map(({row})=>measure(row)).filter(Boolean),goal.destination).row;
  let winner=base,score=initial;
  for(const {row} of fits){
    const next=measure(row);
    if(!next||next.arrivals<initial.arrivals||next.wins<=score.wins)continue;
    winner=row;score=next;
  }
  return winner;
}
module.exports={demandingBoss,armoredRepresentative,continuityFits,compareFixed};
