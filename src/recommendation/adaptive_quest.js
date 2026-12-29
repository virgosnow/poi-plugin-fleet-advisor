'use strict';
const plans=require('../domain/routes/route_plans');
const {LIMITS}=require('../domain/combat/route_estimate');
const land=require('./land_base');
const progress=require('./boss_progress');
const {measureProbe}=require('./route_probe');

// One unit is one 64-departure branch batch. Charge the same again per
// supplied airbase, and reserve at least two thirds for matched follow-ups.
const BUDGET=384,PILOT=2,REVIEW=8,EXTENDED=16;
const seeds=Array.from({length:EXTENDED},(_,i)=>Math.imul(i+1,0x9e3779b1)>>>0);
const pathsOf=summary=>summary.branches.map(branch=>branch.nodes);
function basisFor(summary,destination){
  if(!summary?.closed||!summary.branches.length||summary.branches.length>LIMITS.paths||
    summary.branches.some(b=>b.nodes.at(-1)!==destination))return null;
  const probabilities=Object.fromEntries(summary.branches.map(b=>[b.nodes.join('>'),b.chance.probability]));
  return {paths:pathsOf(summary),probability:summary.arrival.probability,probabilities};
}
// Refitting may change the exits or even the total without changing the
// representative journey. Recompute, never use the saved odds as evidence.
function selectedBasis(row,option,destination){
  const summary=plans.adaptiveArrival(row.route,option),basis=basisFor(summary,destination);
  const selected=option.adaptivePlan;
  if(!basis||!Number.isFinite(selected.probability)||Math.abs(basis.probability-selected.probability)>1e-8||
    JSON.stringify(basis.paths)!==JSON.stringify(selected.paths)||
    JSON.stringify(summary.playerChoices)!==JSON.stringify(selected.playerChoices))return null;
  return basis;
}

// Neighbours change just one reached manual exit; the route resolver fills
// in any newly reached choices. Never sample a single convenient random path.
function* policies(row,option,destination){
  const queue=[plans.adaptiveArrival(row.route,option)],seen=new Set();
  for(const summary of queue){
    const basis=basisFor(summary,destination);
    if(!basis)continue;
    const key=JSON.stringify(basis.paths);if(seen.has(key))continue;
    seen.add(key);
    const {playerChoices}=summary;
    const adaptivePlan={playerChoices,paths:basis.paths,probability:basis.probability};
    yield {row,option:{...option,nodes:summary.best.nodes,adaptivePlan},basis};
    if(seen.size>=6)return;
    for(const {from,to} of playerChoices){
      const point=summary.branches.flatMap(b=>b.pointAssessments).find(p=>p.from===from&&plans.isPlayerChoice(p.assessment));
      for(const exit of point?.assessment.destinations||[])if(exit!==to){
        const choices=playerChoices.map(choice=>choice.from===from?{from,to:exit}:choice);
        queue.push(plans.adaptiveArrival(row.route,option,choices));
      }
    }
  }
}

// Only an explicit arrival objective can use completed journeys as success.
// In particular, missing B-rank data is not a reason to reinterpret a win.
function arrivalObjective(quests,area,phase,target,destination){
  if(!destination||!quests.length)return null;
  const matched=quests.filter(q=>q.goals?.some(g=>g.map===area&&(!g.phase||phase==='gauge'+g.phase)&&
    (g.kind==='reachGoal'&&area==='1-6'&&target==='N'||g.kind==='reachNode'&&g.node===destination&&g.node===target)));
  if(matched.length!==quests.length)return null;
  const code=matched.map(q=>q.code).sort().join('+');
  return {rank:'arrival',destination,code,objectiveKey:JSON.stringify([area,phase||'',code,'arrival'])};
}

function* chooseAdaptiveSteps(store,option,candidates,bases,goal){
  const ordinary=candidates[0],fallback={row:ordinary,option,compared:false};
  const {area,phase,target}=ordinary?.route||{};
  const applicable=goal?.rank==='arrival'?target===goal.destination:target==='boss'&&['A','S'].includes(goal?.rank);
  const ordinaryBoss=target==='boss'&&goal?.rank==='S'&&goal.code===null;
  if(!area||!applicable||!option?.fallback||!goal?.code&&!ordinaryBoss||
    goal.objectiveKey&&goal.objectiveKey!==JSON.stringify([area,phase||'',goal.code,goal.rank])||
    area==='6-5'&&goal.code?.split('+').includes('B182'))return fallback;
  const args={area,phase},trials=[],seen=new Set(),rows=[];
  let remaining=BUDGET,maxChallenger=0;
  function add(candidate){
    const {row,basis}=candidate,{route,scheme}=row;
    const cost=basis.paths.length*(1+(bases?.length||0));
    const challenger=trials.length?Math.max(cost,maxChallenger):0;
    // Before admitting a pilot, leave room to complete the old winner and
    // even the most expensive leader, including one matched tie-break batch.
    const reserve=((trials[0]?.cost??cost)+challenger)*(REVIEW-PILOT+1);
    if(trials.length>=16||remaining-cost*PILOT<Math.max(BUDGET*2/3,reserve))return false;
    let landBases;
    if(bases?.length){
      const routeNodes=plans.orderedPathNodes(basis.paths);
      landBases=land.recommendLandBases(store,{area,routeNodes,scheme,bases})?.bases;
      if(!landBases?.length||landBases.some(b=>b.targets?.some(id=>id&&!routeNodes.includes(id)))||
        !land.validatePlan(store,{area,scheme,bases:landBases}).valid)return false;
    }
    const report={valid:true,scheme,route,metrics:{airPower:route.airControl?.fleetAirPower}};
    trials.push({...candidate,input:{option:candidate.option,goal,report,basis,landBases},cost,wins:0,batches:0});
    remaining-=cost*PILOT;maxChallenger=challenger;
    return true;
  }
  // Cover different fleets before spending more batches on another exit of
  // the same one. The incumbent must itself have a complete, legal basis.
  for(const row of candidates.slice(0,8)){
    const key=JSON.stringify(row.scheme.ships);if(seen.has(key))continue;
    seen.add(key);
    const choices=policies(row,option,goal.destination);
    const first=row.route.area===area&&row.route.phase===phase&&row.route.targetNodes?.includes(goal.destination)&&choices.next().value;
    if(!first||!add(first)){
      if(row===ordinary)return fallback;
      continue;
    }
    rows.push(choices);
  }
  // Round-robin also reserves exit alternatives for the other fleets. An
  // inadmissible challenger does not invalidate an already verified baseline.
  for(let active=rows;active.length&&trials.length<16;){
    active=active.filter(choices=>{
      const next=choices.next();
      if(!next.done)add(next.value);
      return !next.done;
    });
  }
  const original=trials[0];
  if(trials.length===1)return {...fallback,option:original.option};
  function* measure(group,start,end,kind){
    const inputs=group.map(plan=>plan.input);
    const results=yield* measureProbe(store,kind,args,inputs,seeds.slice(start,end));
    if(results.length!==inputs.length*(end-start))return false;
    for(let i=0;i<results.length;i++){
      const index=Math.floor(i/(end-start));
      const result=results[i],plan=group[index];
      if(!Number.isFinite(result?.wins)||!Number.isFinite(result.arrivals)||result.wins<0||
        result.wins>result.arrivals||result.arrivals>64*plan.basis.probability+1e-8)return false;
      plan.wins+=result.wins;
    }
    for(const [index,plan] of group.entries()){
      const suffix=results.slice(index*(end-start),(index+1)*(end-start));
      plan.progress=progress.extend(plan,suffix,progress.mode(plan.row.route,goal));
      plan.batches=end;
    }
    return true;
  }
  if(!(yield* measure(trials,0,PILOT,'boss-pilot')))return fallback;
  const value=plan=>progress.value(plan.progress,plan.wins);
  const ranked=(a,b)=>progress.compare(a.progress,b.progress,a.wins,b.wins)||b.wins-a.wins;
  const sorted=trials.slice().sort(ranked);
  const hulls=plan=>plan.row.scheme.ships.map(s=>s.id).sort((a,b)=>a-b).join(',');
  const other=sorted.find(plan=>hulls(plan)!==hulls(original));
  const review=[];
  const cost=group=>group.reduce((n,plan)=>n+plan.cost,0);
  for(const plan of new Set([original,sorted[0],other,...sorted].filter(Boolean))){
    if((cost(review)+plan.cost)*(REVIEW-PILOT+1)>remaining)continue;
    review.push(plan);
    if(review.length===4)break;
  }
  if(review.length<2||!review.includes(original)||!review.includes(sorted[0]))return fallback;
  remaining-=cost(review)*(REVIEW-PILOT);
  if(!(yield* measure(review,PILOT,REVIEW,'boss-final')))return fallback;
  const [leader,second]=review.slice().sort(ranked);
  const close=review.filter(plan=>value(leader)-value(plan)<=.03*64*REVIEW);
  let best=leader;
  if(value(leader)>0&&close.includes(second)){
    const finalists=[...new Set([original,...close])];
    const end=Math.min(EXTENDED,REVIEW+Math.floor(remaining/cost(finalists)));
    if(end<=REVIEW||!(yield* measure(finalists,REVIEW,end,'boss-dispatch')))return fallback;
    best=finalists.sort(ranked)[0];
  }
  // Preserve the old winner on a tie, including all-zero outcomes.
  if(ranked(best,original)>=-1e-8)best=original;
  return {row:best.row,option:best.option,compared:true};
}
module.exports={chooseAdaptiveSteps,selectedBasis,arrivalObjective};
