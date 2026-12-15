'use strict';
const plans=require('../domain/routes/route_plans');
const victory=require('./boss_victory');
const land=require('./land_base');

// A group shares the same journeys and speed strategy, never the probability
// of a particular ship composition. The synthetic key stays inside the search.
function searchGroups(options,preferredKey){
  return plans.groupOptions(options).map(members=>{
    if(members.length===1)return {search:members[0],members};
    const first=members[0],preferred=members.find(o=>o.key===preferredKey);
    const search={...first,key:`group:${first.groupKey}`,
      fleetRequirement:{any:members.map(o=>o.fleetRequirement||true)},
      templates:members.flatMap(o=>o.templates||[])};
    return {search,members,preferred};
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
function* chooseMembers(store,group,viable,executable,args,goal){
  const {members,preferred}=group;
  const entries=[];
  for(const option of members){
    const row=viable.find(row=>plans.fleetRequirementAssessment(row.route,option).eligible&&executable(row));
    if(!row)continue;
    if(option===preferred)return [option];
    entries.push({option,row});
  }
  if(!entries.length)return [preferred||members[0]];
  entries.sort((a,b)=>viable.indexOf(a.row)-viable.indexOf(b.row));
  const first=entries[0].option;
  if(!goal||entries.length===1||args.airGoal==='supremacy')return [first];
  const inputs=[],seen=new Set();
  for(const {row,option} of entries){
    const key=victory.fitKey(row.scheme);if(seen.has(key))continue;seen.add(key);
    const basis=victory.routeBasis(row,option,goal.destination);if(!basis)return [first];
    const report={valid:true,scheme:row.scheme,route:row.route,metrics:{airPower:row.route.airControl?.fleetAirPower}};
    const landBases=args.landBases?.length?land.recommendLandBases(store,{area:args.area,
      routeNodes:plans.orderedPathNodes(basis.paths),scheme:row.scheme,bases:args.landBases}).bases:undefined;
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
  const [best,next]=scores;
  // Preserve the original path-ranked candidate when the probe is weak.
  // Never expand every variant or count a different dispatch as a branch.
  if(best.wins<4||goal.code&&best.wins-next.wins<=4)
    return [best.option,first===best.option?next.option:first];
  return [best.option];
}

function betterResult(candidate,incumbent){
  const a=candidate.questPlan,b=incumbent.questPlan;
  if(!a||!b||a.objectiveKey!==b.objectiveKey||!Number.isFinite(a.winRate)||!Number.isFinite(b.winRate))return false;
  return a.winRate>b.winRate||a.winRate===b.winRate&&a.arrivalRate>b.arrivalRate;
}
module.exports={searchGroups,representatives,chooseMembers,betterResult};
