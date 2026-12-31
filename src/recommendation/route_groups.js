'use strict';
const {isCombatMode}=require('../domain/combat/sortie_goal');
const {measureProbe}=require('./route_probe');
const progress=require('./boss_progress');
const {isDeepStrictEqual}=require('node:util');
const plans=require('../domain/routes/route_plans');
const victory=require('./boss_victory');
const {routeGroundTargets}=require('../domain/combat/installation_attack');
const land=require('./land_base');
const {strongestHullFit}=require('./gear_shortlist');

// Share the journey search, never the probability of a particular fleet.
// A mixed group fits its speed-specific members separately, then admits each
// outfit only through the complete constraints of one concrete member.
function matchesMember(route,option,group){
  if(!plans.fleetRequirementAssessment(route,option).eligible)return false;
  if(option.strategy)return plans.strategyAssessment(route,option).eligible;
  const peer=group?.speedPeers?.get(option.key);
  return !peer||!plans.strategyAssessment(route,peer).eligible;
}
function searchGroups(options,preferredKey){
  return plans.groupOptions(options).map(members=>{
    if(members.length===1)return {search:members[0],members};
    const first=members[0],preferred=members.find(o=>o.key===preferredKey);
    const search={...first,key:`group:${first.groupKey}`,
      fleetRequirement:{any:members.map(o=>o.fleetRequirement||true)},
      templates:members.flatMap(o=>o.templates||[])};
    const mixed=members.some(o=>!isDeepStrictEqual(o.strategy,first.strategy));
    if(mixed)delete search.strategy;
    // When the same hulls have a separate speed fit (5-1), a fast+ outfit
    // must not consume the ordinary-speed pilot as well as its own.
    const speedPeers=new Map();
    if(mixed)for(const member of members){
      if(member.strategy)continue;
      const peer=members.find(o=>o.strategy&&isDeepStrictEqual(o.fleetRequirement,member.fleetRequirement));
      if(peer)speedPeers.set(member.key,peer);
    }
    return {search,members,preferred,mixed,speedPeers};
  });
}

// Cover each original formation before filling the remaining bounded slots
// by score. A ship combination fitting multiple guides is still tried once.
function representatives(rows,members,limit,key){
  const selected=new Map();
  const add=row=>{if(row&&selected.size<limit&&!selected.has(key(row)))selected.set(key(row),row);};
  add(rows[0]);
  if(members?.length>1)for(const option of members)
    add(rows.find(row=>plans.fleetRequirementAssessment(row.route,option).eligible));
  for(const row of rows){if(selected.size===limit)break;add(row);}
  return [...selected.values()];
}

// A small matched pilot compares real fleets, not template scores. A few
// wins on a hard map are too little evidence to discard the runner-up.
function* chooseMembers(store,group,viable,executable,args,goal,escortPilot){
  const {members,preferred}=group;
  const entries=[];
  for(const option of members){
    const row=viable.find(row=>matchesMember(row.route,option,group)&&executable(row));
    if(!row)continue;
    if(option===preferred)return [option];
    entries.push({option,row});
  }
  if(!entries.length)return [preferred||members[0]];
  entries.sort((a,b)=>viable.indexOf(a.row)-viable.indexOf(b.row));
  const first=entries[0].option;
  if(!goal||entries.length===1||args.airGoal==='supremacy')return [first];
  // Mirror the 5-5 finalist reserve. An air-first representative alone can
  // eliminate a whole tactic before its Boss salvo ever receives a trial.
  const pilots=entries.slice(),escortBases=new Map();
  // A mixed Boss can invalidate a strong surface fit. Compare one equipped
  // escort alternative per member before eliminating its entire hull group.
  if(goal.rank==='S'&&escortPilot)for(const {row,option} of entries){
    const trial=escortPilot(row,option,goal);
    if(trial)pilots.push({row:trial,option,original:row});
  }
  if(args.area==='5-5')for(const {option} of entries){
    const row=victory.strongestSalvo(viable.filter(r=>matchesMember(r.route,option)),executable);
    if(row)pilots.push({row,option});
  }
  // Interchangeable light and heavy cruisers can give the same guide
  // very different opening attacks. Keep one combat-ranked fleet too.
  for(const {option} of entries){
    if(!option.templates?.some(slots=>slots.filter(types=>types.includes(3)&&
      (types.includes(5)||types.includes(6))).length>=2))continue;
    const row=strongestHullFit(viable,r=>matchesMember(r.route,option,group),executable);
    if(row)pilots.push({row,option});
  }
  const inputs=[],seen=new Set();
  for(const {row,option,original} of pilots){
    const key=victory.fitKey(row.scheme);if(seen.has(key))continue;
    const basis=victory.routeBasis(row,option,goal.destination);if(!basis)return [first];
    const report={valid:true,scheme:row.scheme,route:row.route,metrics:{airPower:row.route.airControl?.fleetAirPower}};
    const landBases=original?escortBases.get(original):args.landBases?.length?land.recommendLandBases(store,{area:args.area,
      routeNodes:plans.orderedPathNodes(basis.paths),scheme:row.scheme,bases:args.landBases}).bases:undefined;
    if(original&&args.landBases?.length&&(!landBases||!land.validatePlan(store,{area:args.area,scheme:row.scheme,bases:landBases}).valid))continue;
    seen.add(key);escortBases.set(row,landBases);
    inputs.push({option,goal,report,basis,landBases});
  }
  if(inputs.length<2)return [first];
  const seeds=[4026727,0x9e3779b1];
  const results=yield* measureProbe(store,'boss-pilot',{area:args.area,phase:args.phase},inputs,seeds);
  if(results.length!==inputs.length*seeds.length||results.some(r=>!r))return [first];
  const scores=inputs.map(({option,report},index)=>{
    const batch=results.slice(index*seeds.length,(index+1)*seeds.length);
    return {option,wins:batch.reduce((sum,r)=>sum+r.wins,0),arrivals:batch.reduce((sum,r)=>sum+r.arrivals,0),
      progress:progress.extend({},batch,progress.mode(report.route,goal))};
  });
  progress.normalizeTransport(scores);
  scores.sort(progress.rank);
  const best=scores[0],next=scores.find(s=>s.option!==best.option);
  if(!next)return [best.option];
  // Preserve the original path-ranked candidate when the probe is weak.
  const selected=new Set([best.option]);
  // A 128-sortie pilot can overstate savings before the last air and
  // escort refits. Keep the strongest combat representative for a matched
  // full review when cost alone would eliminate its entire hull group.
  if(isCombatMode(best.progress?.mode)&&best.progress.cost){
    const combat=p=>progress.value({...p.progress,cost:null},p.wins)/p.progress.samples;
    const strongest=scores.filter(p=>p.progress?.cost).sort((a,b)=>combat(b)-combat(a))[0];
    if(combat(strongest)>combat(best))selected.add(strongest.option);
  }
  // A pilot sees only one equipment layout per hull group. On landing
  // routes a cruiser can provide both opening fire and a full ground kit
  // only after final fitting. Retain one structurally different alternative.
  const representative=option=>entries.find(e=>e.option===option)?.row;
  const lead=representative(best.option);
  if(lead?.profile&&routeGroundTargets(lead.profile).length){
    const shape=row=>row.route.ships.map(h=>h.stype).sort((a,b)=>a-b).join(',');
    const peer=scores.find(p=>p.option!==best.option&&shape(representative(p.option))!==shape(lead));
    if(peer)selected.add(peer.option);
  }
  if(progress.successes(best)<4||(goal.code||pilots.some(p=>p.original))&&progress.successes(best)-progress.successes(next)<=4)
    selected.add(first===best.option?next.option:first);
  // A propulsion trade can reverse after task fitting: the 5-1 cruiser pair
  // trades a 15% diversion for slots. Recheck both against the actual goal.
  if(goal.code&&group.speedPeers?.size)for(const [key,peer] of group.speedPeers){
    const ordinary=entries.find(e=>e.option.key===key)?.option;
    if(ordinary&&entries.some(e=>e.option===peer)&&(selected.has(ordinary)||selected.has(peer))){
      selected.add(ordinary);selected.add(peer);
    }
  }
  return [...selected];
}

function betterResult(candidate,incumbent){
  const a=candidate.questPlan,b=incumbent.questPlan;
  if(!a||!b||a.objectiveKey!==b.objectiveKey||!Number.isFinite(a.winRate)||!Number.isFinite(b.winRate))return false;
  return progress.rankRates(a,b)<0;
}
module.exports={searchGroups,representatives,chooseMembers,betterResult,matchesMember};
