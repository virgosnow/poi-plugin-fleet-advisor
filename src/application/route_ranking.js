'use strict';
const progress=require('../recommendation/boss_progress');
const routePlans=require('../domain/routes/route_plans');
const {LABELS}=require('../domain/combat/combat_balance');
const routeBlocked=option=>['notFound','unconfirmed'].includes(option?.status);
const category=option=>option?.saury?'saury':option?.resource?'resource':option?.training?'training':option?.routeCategory||'';
const specialRoute=option=>['quest','training','resource','saury'].includes(category(option));
const combatScore=option=>{
  const {status,balance}=option?.combat||{};
  if(routeBlocked(option)||!['estimated','ready'].includes(status)||
    !Number.isInteger(balance?.rank)||balance.rank<0||balance.rank>4||
    !Number.isFinite(balance.ratio)||balance.ratio<0||
    !Number.isFinite(balance.blueShare)||balance.blueShare<0||balance.blueShare>1||
    !LABELS.includes(balance.label))return null;
  return balance;
};
const compareCombat=(a,b)=>{
  const score=o=>!routeBlocked(o)&&(o.combat?.sortieScore||o.row?.sortieScore);
  const x=score(a),y=score(b);
  if(x&&y)return y.value-x.value;
  const left=combatScore(a),right=combatScore(b);
  if(!left||!right)return Number(!!right)-Number(!!left);
  return right.rank-left.rank||right.ratio-left.ratio;
};
function victory(option){
  const plan=option?.row?.questPlan;
  if(!plan||routeBlocked(option))return null;
  const legacy=!plan.objectiveKey&&['B170','B182'].includes(plan.code)&&Number.isFinite(plan.wins)&&plan.samples>0;
  const rate=legacy?plan.wins/plan.samples:plan.winRate;
  if(!Number.isFinite(rate)||rate<0||rate>1||!legacy&&!plan.objectiveKey)return null;
  if(option.questObjectiveKey!==undefined&&option.questObjectiveKey!==plan.objectiveKey)return null;
  const arrival=Number.isFinite(plan.arrivalRate)&&plan.arrivalRate>=rate&&plan.arrivalRate<=1?plan.arrivalRate:null;
  const task=!!(option.questObjectiveKey||plan.code);
  return {key:plan.objectiveKey||plan.code,winRate:rate,arrivalRate:arrival,task,progress:plan.progress};
}
function rankRoutes(options){
  // Compare rates only for matching goals. Combat breaks exact ties.
  const scores=new Map(options.map(option=>[option,victory(option)]));
  options.sort((a,b)=>Number(!!scores.get(b)?.task)-Number(!!scores.get(a)?.task)||
    Number(!!scores.get(b))-Number(!!scores.get(a))||compareCombat(a,b));
  const objectives=new Map();
  options.forEach((option,index)=>{
    const score=scores.get(option);
    if(!score)return;
    const key=score.key;
    if(!objectives.has(key))objectives.set(key,[]);
    objectives.get(key).push({option,index,...score});
  });
  for(const rows of objectives.values()){
    // Once every sibling has a comparable forecast, use the exact readings
    // shown in the picker. A supported pair has its own separate review.
    const comparable=rows.every(r=>Number.isFinite(r.option.combat?.sortieScore?.value)&&
      r.option.combat.supportScore==null&&!r.option.combat.refinementTimedOut);
    const ranked=rows.slice().sort((a,b)=>(comparable?compareCombat(a.option,b.option):0)||progress.rankRates(a,b));
    const first=ranked[0],score=first.option.combat?.supportScore;
    if(!first.task&&Number.isFinite(score)){
      const better=ranked.findIndex(({option,task})=>!task&&Number.isFinite(option.combat?.supportScore)&&
        option.combat.supportScore>score);
      if(better>0)ranked.unshift(...ranked.splice(better,1));
    }
    rows.forEach(({index},i)=>{options[index]=ranked[i].option;});
  }
  // Only move a reviewed farming winner ahead of a sibling for the same
  // objective. Keep other targets, explicit quest ranks and blocked rows put.
  const preferred=options.findIndex(o=>o.row?.farmingPreferred&&!o.row.sortieScore&&!o.combat?.sortieScore&&!scores.get(o)&&combatScore(o));
  if(preferred>0){
    const winner=options[preferred];
    const first=options.findIndex(o=>o.routeTarget===winner.routeTarget&&o.questKind===winner.questKind&&
      !scores.get(o)&&!routeBlocked(o)&&o.row);
    if(first>=0&&first<preferred)[options[first],options[preferred]]=[winner,options[first]];
  }
  return options;
}
function representatives(options,value){
  return routePlans.groupOptions(options).map(members=>{
    if(members.length===1)return members[0];
    // Group before ranking: an unsearched sibling must never become a shortcut
    // destination just because the winner has no combat forecast yet.
    return members.find(o=>o.key===value&&!routeBlocked(o))||members.find(o=>o.groupWinner&&!routeBlocked(o))||
      members.find(o=>!routeBlocked(o)&&(o.row||o.status==='available'))||members.find(routeBlocked)||members[0];
  });
}
function routeGroups(options,currentPhase,value){
  const groups=new Map();
  for(const option of options){
    const phase=option.phase||'';
    if(!groups.has(phase))groups.set(phase,{phase,label:option.phaseLabel||
      (phase.startsWith('gauge')?`第 ${phase.slice(5)} 阶段`:'推荐路线'),options:[]});
    groups.get(phase).options.push(option);
  }
  for(const group of groups.values()){
    const regular=group.options.filter(option=>!specialRoute(option));
    const special=['quest','training','resource','saury'].flatMap(kind=>
      rankRoutes(group.options.filter(option=>category(option)===kind)));
    group.options=[...rankRoutes(representatives(regular,value)),...special];
  }
  return [...groups.values()].sort((a,b)=>Number(b.phase===currentPhase)-Number(a.phase===currentPhase));
}
// Follow the picker order without crossing a gauge, target or special objective.
const routeNeighbor=(options,value,phase,direction)=>{
  const selected=options.find(option=>option.key===value);
  const candidates=options.filter(option=>!option.fallback&&(option.phase||'')===(phase||''));
  const scope=selected||candidates.find(option=>!specialRoute(option))||candidates[0];
  const rows=routeGroups(candidates.filter(option=>category(option)===category(scope)&&
    option.routeTarget===scope.routeTarget),phase,value)[0]?.options||[];
  if(!rows.length)return null;
  const current=rows.findIndex(option=>option.key===value);
  for(let step=1;step<=rows.length;step++){
    const index=current<0?(direction>0?step-1:rows.length-step):(current+direction*step+rows.length*2)%rows.length;
    const option=rows[index];
    if(option.key!==value&&!routeBlocked(option))return option.key;
  }
  return null;
};
function routeChoices(result,{catalog,area,phase,quests,routeOnly=false,context}={}){
  const choices=result?.routeResults?result.routeResults.map(r=>({...r,row:r.recommendationIndex===null?null:result.recommendations[r.recommendationIndex]})):
    (result?.recommendations||[]).filter(row=>row.routeKey).map(row=>({key:row.routeKey,label:row.routeKey,row}));
  if(!catalog)return choices;
  // Use the immutable guide for the full journey set, but keep the actual
  // search result (including its adaptive policy) for every downstream user.
  const guides=new Map(catalog.map(option=>[option.key,option]));
  return choices.map(choice=>{
    const guide=guides.get(choice.key);
    if(!guide)return choice;
    const option={...guide,...choice,questContext:context};
    if(guide.paths)option.paths=guide.paths;
    const reference=choice.row?.questPlan?.progress?.tpReference;
    if(reference>0)option.tpReference=reference;
    if(guide.groupKey&&!routeOnly&&choice.row)option.groupWinner=true;
    if(quests?.length&&choice.row){
      const destination=option.adaptivePlan?.paths?.[0]?.at(-1)||option.nodes?.at(-1);
      const goal=require('../recommendation/boss_victory').objective(quests,area,option.phase||phase,destination);
      option.questObjectiveKey=goal?.objectiveKey??null;
      if(goal?.code)option.questRank=goal.rank;
      else if(choice.row.questPlan?.rank==='arrival')option.questRank='arrival';
    }
    return option;
  });
}
module.exports={routeChoices,routeGroups,routeBlocked,specialRoute,category,combatScore,routeNeighbor};
