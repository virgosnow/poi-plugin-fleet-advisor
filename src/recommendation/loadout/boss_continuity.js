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
function preservesCore(base,next,option,bases,{exchange=false}={}){
  const a=base.scores,b=next.scores;
  if(b.airRankingTier<a.airRankingTier||b.airGoalTier<a.airGoalTier||
    a.routeAirEstimate?.margins?.supremacy?.min>=0&&!(b.routeAirEstimate?.margins?.supremacy?.min>=0)||
    b.openingAswCount<a.openingAswCount||
    b.openingTorpedoCount<a.openingTorpedoCount-Number(exchange&&a.openingTorpedoCount>=2)||
    (b.groundAttack?.bonus||0)<(a.groundAttack?.bonus||0)||
    a.specialAttack?.bonus>0&&(b.specialAttack?.bonus<a.specialAttack.bonus||a.specialAttack.label!==b.specialAttack?.label||
      JSON.stringify(a.specialAttack.participants)!==JSON.stringify(b.specialAttack?.participants)))return false;
  return preservesRouting(base,next,option,bases);
}

// Compare the complete incumbent, after air fitting has claimed its slots.
// Keep one challenger per hull and gun role. Small air gains on a scoutless
// cruiser must not crowd out a real main/secondary observation combination.
function expansionFits(store,base,{option,bases,inventory,automaticFilters,heldSlots,fit}){
  if(!inventory||!fit||!base.profile?.counts?.surface?.maximum||!base.scheme.ships.some(e=>{
    const ex=store.info.ships[e.id]?.api_slot_ex;return ex===-1||ex>0;
  }))return [];
  const stock=equipmentForFleet(inventory,base.scheme.ships,automaticFilters);
  const {expansionGunFits}=require('./expansion_guns');
  const best=new Map();
  for(const scheme of expansionGunFits(store,base.scheme,stock,heldSlots)){
    const changed=scheme.ships.find((h,i)=>h.ex!==base.scheme.ships[i].ex);
    if(!changed)continue;
    const gun=store.const.$equips[store.info.equips[changed.ex]?.api_slotitem_id];
    const name=gun?.api_type[2]===4?'expansion-secondary':'expansion-main';
    const candidate=fit({name,scheme});
    if(!candidate||!preservesCore(base,candidate.row,option,bases))continue;
    const key=changed.id+':'+name,old=best.get(key),scores=candidate.row.scores;
    const target=require('../../domain/fleet/fleet_metrics').projectShip(store,changed.id,changed);
    const scout=target.items.some(item=>[10,11].includes(item.type)&&target.master.api_maxeq?.[changed.slots.indexOf(item.id)]>0);
    const priority=[scores.airRankingTier,scores.openingTorpedoCount,Number(scout),scores.strengthProxy];
    const diff=priority.findIndex((v,i)=>v!==old?.priority[i]);
    if(!old||diff>=0&&priority[diff]>old.priority[diff])best.set(key,{candidate,priority});
  }
  return [...best.values()].slice(0,3).map(item=>item.candidate);
}

// After the final gun fit, give a light opening fleet at most two trials:
// protect a higher-level destroyer in the lead, then try a sturdier opening CL.
// Refit replacements together from the new fleet's permitted inventory.
function lightEscortFits(store,base,{option,ctx,fit,inventory,automaticFilters}){
  const {scheme,scores,profile}=base;
  if(!(profile?.counts?.surface?.minimum>=3)||!(scores.openingTorpedoCount>=2)||scores.specialAttack?.bonus>0)return [];
  const hulls=scheme.ships.map(s=>ctx.byId.get(s.id));
  if(hulls.some(h=>![2,3,4,16,21].includes(h.stype)))return [];
  const escorts=hulls.filter(h=>h.stype===2);
  if(escorts.length<2)return [];
  const {plannedStats}=require('./combat_value');
  const {hasDuplicateShipFamily}=require('../context');
  const {emptyLoadout,completeCombatLoadout}=require('./loadout_policy');
  const original=new Map(scheme.ships.map(s=>[s.id,s]));
  const power=h=>{const p=plannedStats(store,original.get(h.id));return p.firePower+p.torpedo;};
  const fits=[];
  function replace(rows,old,flagship){
    const rest=rows.filter(h=>h!==old);
    const choices=ctx.roster.filter(h=>h.stype===old.stype&&h.ship.api_maxhp>0&&
      h.ship.api_maxhp>=old.ship.api_maxhp&&h.level>=old.level&&
      (flagship?h.level>old.level:h.ship.api_maxhp>old.ship.api_maxhp)&&!hasDuplicateShipFamily([...rest,h]))
      .sort((a,b)=>b.level-a.level||b.ship.api_maxhp-a.ship.api_maxhp||a.id-b.id);
    for(const h of choices.slice(0,3)){
      const fleet=flagship?[h,...rest]:rows.map(r=>r===old?h:r);
      const draft=emptyLoadout(store,{fleet:scheme.fleet,ships:fleet});
      draft.ships=draft.ships.map(s=>original.get(s.id)||s);
      const stock=equipmentForFleet(inventory,fleet,automaticFilters);
      const proposal=completeCombatLoadout(store,draft,stock,{area:base.route.area,profile});
      const candidate=fit({name:flagship?'escort-flagship':'opening-cruiser',scheme:proposal});
      if(candidate&&preservesCore(base,candidate.row,option)){
        fits.push(candidate);return fleet;
      }
    }
    return rows;
  }
  const rows=replace(hulls,escorts.sort((a,b)=>power(a)-power(b))[0],true);
  const type=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2];
  const cruiser=rows.find(h=>h.stype===3&&original.get(h.id).slots.some(id=>type(id)===22)&&
    !original.get(h.id).slots.some(id=>[10,11,45].includes(type(id))));
  if(cruiser)replace(rows,cruiser,false);
  return fits;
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
  const challengers=options.challengers||(options.challenger?[{row:options.challenger}]:null);
  if(!goal)return base;
  const {coverCandidates,preferCover}=require('./surface_cover');
  const cover=options.surfaceCover&&!challengers?coverCandidates(store,base,options,goal.destination):[];
  const cleared=!challengers&&base.route.area==='5-5'&&base.route.encounterStage==='after'&&goal.destination==='S';
  const decks=cleared?require('./cleared_cover').clearedCover(store,base,options):[];
  const guns=challengers?[]:expansionFits(store,base,options);
  const demanding=!challengers&&demandingBoss(base.profile,goal.destination);
  const armor=options.fit&&options.inventory&&!challengers?
    require('../../domain/combat/armored_boss').bossArmor(base.profile,goal.destination):0;
  if(!cover.length&&!decks.length&&!guns.length&&!demanding&&!challengers&&!armor)return base;
  const basis=routeBasis(base,option,goal.destination);
  if(!basis||basis.paths.length>4)return base;
  const fits=cover.length?cover.concat(guns):challengers||
    decks.concat(guns,demanding?continuityFits(store,base,options):[]);
  if(armor){
    const {torpedoFits}=require('./armor_finishers');
    const stock=equipmentForFleet(options.inventory,base.scheme.ships,options.automaticFilters);
    const config={heldSlots:options.heldSlots,area:base.route.area,node:goal.destination,armor};
    const variants=torpedoFits(store,base.scheme,stock,config);
    for(const scheme of variants){
      const candidate=options.fit({scheme,name:'night-ci'});
      if(candidate&&preservesCore(base,candidate.row,option,bases))fits.push(candidate);
    }
    const seed=fits.findLast(f=>f.name==='night-ci')?.row||base;
    const proposals=require('./armor_support').supportFits(store,seed,stock,config);
    const anchor=proposals.find(c=>c.name==='salvo-radar')?.scheme||seed.scheme;
    proposals.push(...require('./mixed_finishers').mixedFinishers(store,anchor,stock,options.heldSlots));
    for(const proposal of proposals){
      const candidate=options.fit(proposal);
      if(candidate&&preservesCore(base,candidate.row,option,bases))fits.push(candidate);
    }
  }
  if(!fits.length)return base;
  const progress=require('../boss_progress'),mode=progress.mode(base.route,goal);
  const seeds=victorySeeds(cover.length||decks.length?(goal.code?64:32):16);
  function measure(row){
    const trial=routeBasis(row,option,goal.destination);
    if(JSON.stringify(trial)!==JSON.stringify(basis))return null;
    const report={valid:true,scheme:row.scheme,route:row.route,metrics:{airPower:row.route.airControl?.fleetAirPower}};
    const selected=require('../../domain/combat/sortie_goal').forGoal(option,goal);
    const results=assessVictorySeeds({store,report,option:selected,landBases:bases,samples:64,timeBudgetMs:1200},seeds,{comparison:true,collectHitSources:false});
    if(results.length!==seeds.length)return null;
    const readings=[];
    let wins=0,arrivals=0,encounters=false;
    for(const result of results){
      if(result.status!=='estimated'||result.refinementTimedOut)return null;
      const reading=sampleOutcome(result.diagnostics,basis,goal);
      if(!reading||reading.unmatched||(cover.length||decks.length||options.challengers)&&reading.incomplete)return null;
      readings.push(reading);
      encounters||=!!reading.encounters;
      wins+=reading.wins;arrivals+=reading.arrivals;
    }
    return {row,wins,arrivals,batches:seeds.length,encounters,progress:progress.extend({batches:0},readings,mode)};
  }
  const initial=measure(base);if(!initial)return base;
  const field=fits.map(({row})=>measure(row)).filter(Boolean);
  progress.normalizeTransport([initial,...field]);
  if(cover.length&&mode!=='kill')return preferCover(initial,field,goal.destination).row;
  let winner=base,score=initial;
  for(const next of field){
    const {row}=next;
    if(mode!=='kill'&&!options.transport&&next.arrivals<initial.arrivals)continue;
    if(options.transport&&(!Number.isFinite(next.progress?.transportPoints)||!Number.isFinite(initial.progress?.transportPoints)))continue;
    const difference=progress.compare(next.progress,score.progress,next.wins,score.wins);
    if(difference>0||!difference&&next.wins<=score.wins)continue;
    winner=row;score=next;
  }
  return winner;
}
module.exports={preservesCore,demandingBoss,armoredRepresentative,continuityFits,expansionFits,lightEscortFits,compareFixed};
