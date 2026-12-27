'use strict';
const progress=require('./boss_progress');
const {isDeepStrictEqual}=require('node:util');
const plans=require('../domain/routes/route_plans');
const victory=require('./boss_victory');
const land=require('./land_base');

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
  const items=inputs.flatMap((_,i)=>seeds.map(seed=>[i,seed]));
  const results=yield {kind:'boss-pilot',args:{area:args.area,phase:args.phase},inputs,items};
  if(results.length!==items.length||results.some(r=>!r))return [first];
  const scores=inputs.map(({option})=>({option,wins:0,arrivals:0}));
  results.forEach((result,i)=>{const score=scores[items[i][0]];score.wins+=result.wins;score.arrivals+=result.arrivals;});
  scores.sort((a,b)=>b.wins-a.wins||b.arrivals-a.arrivals);
  const best=scores[0],next=scores.find(s=>s.option!==best.option);
  if(!next)return [best.option];
  // Preserve the original path-ranked candidate when the probe is weak.
  const selected=new Set([best.option]);
  if(best.wins<4||(goal.code||pilots.some(p=>p.original))&&best.wins-next.wins<=4)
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
  const order=progress.compare(a.progress,b.progress,a.winRate,b.winRate);
  if(order)return order<0;
  return a.winRate>b.winRate||a.winRate===b.winRate&&a.arrivalRate>b.arrivalRate;
}
module.exports={searchGroups,representatives,chooseMembers,betterResult,matchesMember};
