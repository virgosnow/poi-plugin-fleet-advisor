'use strict';
const routePlans=require('../../domain/routes/route_plans');
const {supplyOnly}=require('./expedition_model');
const encounterStageRules=require('../../domain/combat/encounter_stage');
const {countersAbsent}=require('../../domain/routes/map_gauge');
const sortieProfile=require('../../domain/routes/sortie_profile');
const routeThreats=require('../../domain/routes/route_threats');
const normalRoutes=require('../../domain/routes/normal_routes');
const routeReasons=require('./route_reasons');
const routeAir=require('../../domain/routes/route_air');
const landBaseRecommendation=require('../../recommendation/land_base');
const routeData=require('../../shared/route_data');
// Shared route projections for workbench and application queries.
const {withArrivalNotes}=require('./route_notes');
function mapOverview(area,target='boss',phase,settings,store){
  const activePhase=phase||(target==='boss'?routePlans.currentPhase(area,store):routePlans.targetPhase(area,target));
  const encounterStage=encounterStageRules.encounterStage(store,area,activePhase);
  const profile=sortieProfile.previewForMap(area,{target,phase:activePhase,encounterStage});
  const options=routePlans.recommendedOptions(area,target,phase,settings,store);
  return {profile,options};
}
// Labels describe the conditional roll at this branch, never the cumulative
// chance of a full journey. Re-evaluate each path so history-dependent rules
// use its own visited nodes; conflicting histories must not invent one number.
function routeEdgeProbabilities(route,option){
  if(!route?.area||!route.ships?.length||!option||option.phase&&option.phase!==route.phase)return [];
  const plans=routePlans,edges=new Map();
  const paths=option.fallback?plans.displayFleetPaths(route,option):plans.optionPaths(option);
  const branches=paths.map(nodes=>({nodes,...plans.planningPath(route,nodes,
    {allowTentative:false,includeLosRequirements:false})}));
  for(const branch of branches){
    const points=new Map(branch.pointAssessments.map(p=>[p.from,p.assessment]));let from='start';
    for(const to of branch.nodes){
      const assessment=points.get(from),destinations=assessment?.possibleDestinations||assessment?.destinations||[];
      if(destinations.length&&!destinations.includes(to))break;
      if(assessment){
        if(plans.isPlayerChoice(assessment)){from=to;continue;}
        const probability=assessment.status==='fixed'?1:assessment.status==='random'&&!assessment.tentative?
          assessment.probabilities?.find(p=>p.to===to)?.probability??assessment.referencePathProbability:null;
        if(!Number.isFinite(probability)||probability<=0||probability>1)break;
        const key=`${from}>${to}`,previous=edges.get(key);
        if(previous&&Math.abs(previous.probability-probability)>1e-9)previous.conflicting=true;
        else if(!previous)edges.set(key,{from,to,probability});
      }
      from=to;
    }
  }
  return [...edges.values()].filter(edge=>!edge.conflicting&&edge.probability<1-1e-9)
    .map(({from,to,probability})=>({from,to,probability}));
}
function selectedMapProfile(overview,selection,actual,route,hasFleet=!!route?.ships?.length,store){
  const option=overview.options.find(o=>o.key===selection);
  if(option?.phase){const encounterStage=encounterStageRules.encounterStage(store,overview.profile.area,option.phase);
    overview={...overview,profile:sortieProfile.previewForMap(overview.profile.area,{target:overview.profile.target,phase:option.phase,encounterStage})};}
  const plans=routePlans;
  const requested=option?plans.optionPaths(option):selection?overview.profile.routePaths.filter(p=>p.nodes.join('>')===selection).map(p=>p.nodes):[];
  const current=route?.area===overview.profile.area&&route.ships?.length&&(!option?.phase||option.phase===route.phase);
  // The full style is a preview only for an empty draft. A blocked fleet or
  // stale inspection must not make impossible alternatives look reachable.
  // Unknown (but not disproved) branches remain visible alongside random ones.
  const paths=!hasFleet?requested:current&&requested.length?plans.displayFleetPaths(route,option||{nodes:requested[0]}):[];
  // Reference targets/encounters remain available even for a blocked draft;
  // highlightPaths alone describes the currently traversable alternatives.
  const selected=(paths.length?paths:requested).flatMap(nodes=>{
    const same=p=>p.nodes.join('>')===nodes.join('>');
    const actualPath=actual?.area===overview.profile.area?actual.routePaths?.find(same):null;
    const path=actualPath||overview.profile.routePaths?.find(same);return path?[path]:[];
  });
  return {...overview.profile,highlightPaths:paths,
    edgeProbabilities:hasFleet&&current?routeEdgeProbabilities(route,option):[],
    referenceOnly:!paths.length||!selected.some(p=>actual?.area===overview.profile.area&&actual.routePaths?.includes(p)),pathCount:selected.length,
    routePaths:selected,examples:selected.map(p=>p.nodes),threat:selected.length?
      routeThreats.routeThreat(overview.profile.mapPreview.nodes,selected):overview.profile.threat};
}
// Use the recorded final formations, not differences in air power. A boss
// belonging to another gauge is not the selected gauge's final encounter.
function finalStageNotice(profile){
  if(!/^\d-\d$/.test(profile?.area||'')||!profile.routePaths?.length)return '';
  let data;try{data=routeData.getEncounter(profile.area);}catch(_){return '';}
  const targets=new Set(profile.targetNodes||[]);
  if(!data.gauges?.some(g=>g.mechanism==='bossSunk'&&targets.has(g.bossNode)))return '';
  const changed=profile.routePaths.some(path=>(path.nodes||[]).some(id=>{
    const node=data.nodes?.[id];if(!node||node.boss&&!targets.has(id))return false;
    const patterns=Object.values(node.phases||{}).flatMap(group=>group.patterns||[]);
    if(patterns.some(row=>row.finalForm===true))return true;
    const cross=data.crossCheck?.nodes?.[id]?.kcwikiVariants||[];
    return encounterStageRules.applyCrosscheckEvidence(profile.area,id,cross,patterns)
      .some(row=>row.finalForm===true&&!row.evidenceConflict);
  }));
  return !changed?'':profile.encounterStage==='final'?'当前为斩杀阶段，敌方编成与平时不同':'斩杀阶段敌方编成会变化';
}
function mapProgress(store,area){
  const map=routeData.getRoute(area);
  const catalog=routeData.getEncounter(area).gauges||[];
  if(!catalog.length)return null;
  const phaseKeys=Object.keys(map.bossPhases||{}).sort((a,b)=>Number(a.replace('gauge',''))-Number(b.replace('gauge','')));
  const gauges=phaseKeys.length?phaseKeys.flatMap(key=>map.bossPhases[key].map(node=>
    ({...catalog.find(g=>g.bossNode===node),bossNode:node,phase:key}))):catalog;
  const id=Number(area.replace('-','')),maps=store.info?.maps,row=maps?.[id];
  // Poi replaces this list from the full mapinfo response. The always-open
  // 1-1 entry distinguishes a loaded list from initial/event-only state.
  const locked=!row&&maps?.[11]?.api_id===11&&store.const?.$maps?.[id]?.api_id===id;
  const number=Number(row?.api_gauge_num);
  const current=gauges.length===1?0:Number.isInteger(number)&&number>0&&number<=gauges.length?number-1:null;
  const observedTotal=row?.api_required_defeat_count,defeated=row?.api_defeat_count;
  const hasTotal=Number.isSafeInteger(observedTotal)&&observedTotal>0;
  const hasDefeated=Number.isSafeInteger(defeated)&&defeated>=0&&defeated<=observedTotal;
  // Cleared is historical across monthly resets. Active counters take precedence.
  const stage=(area==='5-5'||row&&countersAbsent(row))?encounterStageRules.encounterStage(store,area):null;
  const allCleared=stage==='after';
  return gauges.map((gauge,index)=>{
    const transport=gauge.mechanism==='transport',unit=transport?'TP':gauge.mechanism==='arrival'?'次抵达':'次击破';
    const reference=transport?gauge.transportPoints:gauge.killsToClear;
    let total=Number.isFinite(reference)&&reference>0?reference:null,remaining=null,state='unknown';
    const active=!!row&&current===index;
    // On 5-6 G, type 3 reuses the defeat counters for delivered and required TP.
    // Only read them when the live unit agrees with the selected gauge.
    const hasCounter=active&&hasTotal&&stage!=='unknown'&&(row.api_gauge_type===3)===transport;
    if(hasCounter&&(!transport||hasDefeated))total=observedTotal;
    if(locked){remaining=total;state='locked';}
    else if(allCleared||row&&current!==null&&index<current){remaining=0;state='complete';}
    else if(row&&current!==null&&index>current){remaining=total;state='pending';}
    else if(hasCounter&&hasDefeated){
      remaining=total-defeated;state=remaining===0?'complete':'current';
    }
    const label=`${gauge.bossNode} 点`;
    const detail=state==='locked'?'未解锁':state==='complete'?'已完成':state==='pending'?'未开始':
      remaining!==null?`剩余 ${remaining} / ${total}${transport?' TP':''}`:'进度未知';
    const explanation=state==='locked'?'海域尚未解锁，按本地资料显示完整进度条':state==='unknown'?'尚未取得该阶段的有效剩余量':
      state==='pending'?'后续阶段尚未开始；不代表解谜或起点已解锁':detail;
    return {node:gauge.bossNode,phase:gauge.phase||'',stage:index+1,unitKind:transport?'transport':gauge.mechanism==='arrival'?'arrival':'defeat',label,total,remaining,state,detail,isCurrent:active&&state!=='complete',
      title:`第 ${index+1} 阶段 · ${label} · ${explanation}${total!==null?` · 总计 ${total} ${unit}`:''}`};
  });
}
function displayThreat(profile,nodeId){
  if(!nodeId)return {...profile.threat,title:'道中最大威胁',warnings:[]};
  const node=profile.mapPreview?.nodes.find(n=>n.id===(nodeId.startsWith('start#')?'start':nodeId));
  return {title:`${nodeId.startsWith('start')?'出发点':nodeId+' 点'} · 主要威胁`,
    status:node?.threatStatus||'unknown',kind:node?.kind,warnings:node?.dataWarnings||[],
    enemies:(node?.enemyFamilies||node?.enemies||[]).map(e=>({...e,nodes:[nodeId]}))};
}
// Boss cards always show the first documented main fleet's flagship. This is
// presentation only: threat scoring and the reference battle remain unchanged.
function displayBossFlagship(profile,nodeId){
  const node=profile?.mapPreview?.nodes?.find(n=>n.id===nodeId);
  if(!node?.boss)return null;
  const enemy=node.bossFlagship;
  return {status:enemy?'qualitative':'unknown',enemies:enemy?[{...enemy,nodes:[nodeId]}]:[],warnings:[]};
}
// Describe the current fitted fleet, independently of a full recommendation search.
function draftRouteIssue(report,selected,ready){
  if(!ready||!report?.route?.ships?.length||!selected)return null;
  const plans=routePlans,details=plans.routeDiagnostics(report.route,selected,{structured:true});
  const route=report.route,strategy=plans.strategyAssessment(route,selected);
  const knownSpeed=['observed','computed','estimated'].includes(route.speed?.status);
  const knownRadar=(route.ships||[]).every(s=>typeof s.radarEquipped==='boolean');
  const unmetSpeed=!!strategy&&knownSpeed&&!strategy.speedMet,unmetRadar=!!strategy&&knownRadar&&!strategy.radarMet;
  const fleetCondition=selected.fleetRequirement?normalRoutes.predicate(selected.fleetRequirement,route.ships,{}):true;
  const unmetFleet=fleetCondition===false,impossible=details.chance?.max===0;
  if(!impossible&&!unmetSpeed&&!unmetRadar&&!unmetFleet)return null;
  const relevant=details.blocked.filter(p=>p.reasonCode!=='strategySpeed'||knownSpeed)
    .filter(p=>p.reasonCode!=='strategyRadar'||knownRadar)
    .filter(p=>p.reasonCode!=='fleetRequirement'||fleetCondition===false);
  const records=new Map();
  for(const p of relevant){
    const requirements=[...new Set((p.requirements||[]).filter(r=>r.state!=='matched').map(r=>r.condition))];
    const text=p.from===null||!p.current?p.summary:
      `${p.from==='start'?'出发点':p.from} → ${p.to}：${p.current}${requirements.length?'；需要 '+requirements.join(' 或 '):''}`;
    if(records.has(text))continue;
    const detail=p.reasonCode==='incompatiblePath'?{code:p.reasonCode,reasonId:p.reasonId,area:p.area,nodes:p.nodes,reason:p.reason,text}:
      p.from===null&&['strategySpeed','strategyRadar','fleetRequirement'].includes(p.reasonCode)?{
      code:p.reasonCode,minimumSpeed:p.minimumSpeed,radarCarriers:p.radarCarriers,expression:p.expression,text
    }:p.from!==null&&p.currentDetail&&Array.isArray(p.requirementDetails)?{
      code:'routeBlocked',from:p.from,to:p.to,current:p.currentDetail,
      requirements:requirements.map(condition=>p.requirementDetails.find(item=>item.text===condition)),text
    }:null;
    records.set(text,detail);
  }
  const warnings=[...records.keys()],warningDetails=[...records.values()].filter(Boolean);
  return {unreachable:impossible,value:impossible?'无法沿此路线抵达':'编成不满足路线要求',warnings,warningDetails};
}
function routeArrival(report,selected,ready,target='boss'){
  const result=routeArrivalResult(report,selected,ready,target);
  return selected?.phaseNote?withArrivalNotes(result,
    [{kind:'phase',text:selected.phaseNote},...(result.noteLines||(result.note?[{text:result.note}]:[]))]):result;
}
// Unknown three-way rolls use a 50% reference for a chosen exit; those
// references cannot be added as though they were a normalized distribution.
// When every exit immediately rejoins the same suffix, show that shared
// journey once, without applying a fictitious roll at the fork.
function adaptiveArrivalRows(branches,total){
  let rows=branches.map(branch=>({nodes:branch.nodes.slice(),probability:branch.chance.probability,points:branch.pointAssessments}));
  for(let i=0;i<rows.length;i++)for(const point of rows[i].points){
    const a=point.assessment,at=point.from==='start'?-1:rows[i].nodes.indexOf(point.from);
    if(at<0&&point.from!=='start'||a?.status!=='random'||!a.referencePathProbability||a.destinations?.length<3||a.probabilities?.some(p=>Number.isFinite(p.probability)))continue;
    const next=at+1;if(next>=rows[i].nodes.length)continue;
    const prefix=rows[i].nodes.slice(0,next).join('>'),suffix=rows[i].nodes.slice(next+1).join('>');
    const matching=rows.map((row,index)=>({row,index})).filter(({row})=>row.nodes.slice(0,next).join('>')===prefix&&row.nodes.slice(next+1).join('>')===suffix&&a.destinations.includes(row.nodes[next]));
    if(matching.length!==a.destinations.length||new Set(matching.map(({row})=>row.nodes[next])).size!==a.destinations.length)continue;
    const probability=matching[0].row.probability;
    if(probability!==null&&matching.some(({row})=>row.probability===null||Math.abs(row.probability-probability)>1e-9))continue;
    const nodes=rows[i].nodes.slice();nodes[next]=a.destinations.slice().sort().join('/');
    const merged={...rows[i],nodes,probability:probability===null?null:Math.min(1,probability/a.referencePathProbability)};
    const indices=new Set(matching.map(({index})=>index));rows=rows.filter((_,index)=>!indices.has(index));rows.splice(i,0,merged);
  }
  rows=rows.map(row=>{
    const unresolved=row.points.some(({from,assessment:a})=>{
      const at=from==='start'?-1:row.nodes.indexOf(from),next=at+1;
      return (at>=0||from==='start')&&a?.status==='random'&&a.referencePathProbability&&a.destinations?.length>2&&
        !a.probabilities?.some(p=>Number.isFinite(p.probability))&&!String(row.nodes[next]||'').includes('/');
    });
    return unresolved?{...row,probability:null}:row;
  });
  const sum=rows.reduce((n,row)=>n+(row.probability??0),0);
  if(Number.isFinite(total)&&sum>total+1e-8)rows=rows.map(row=>({...row,probability:null}));
  return rows;
}
// Keep the plain note for API consumers and the exact exits for localized UI rendering.
function choiceNotes(playerChoices){
  return playerChoices.length?[{playerChoices,text:`能动分歧：${playerChoices.map(p=>`${p.from} 点选 ${p.to}`).join('，')}`}]:[];
}
function routeArrivalResult(report,selected,ready,target='boss'){
  const label='按既定路线抵达目标';
  if(!selected)return {label,value:'请选择路线',note:'',tone:'pending',warnings:[]};
  if(!ready||!report.route)return {label,value:'待核对编成',note:'',tone:'pending',warnings:[]};
  const plans=routePlans,route=report.route,nodes=selected.nodes;
  const fleet=plans.fleetRequirementAssessment(route,selected);
  if(!fleet.eligible)return {label,value:'编成条件未满足',note:fleet.description,tone:'warning',warnings:plans.routeDiagnostics(route,selected).warnings};
  const strategy=plans.strategyAssessment(route,selected);
  if(strategy&&(selected.strategy.requireFixedArrival!==false||!strategy.eligible)){
    const speedNames={slow:'低速',fast:'高速',fastPlus:'高速＋',fastest:'最速'};
    const branches=strategy.branches.filter(b=>b.probability>0).map(b=>`${b.nodes[1]} 路 ${Math.round(b.probability*100)}%`).join(' / ');
    const manual=strategy.eligible?plans.bossArrivalChance(route,selected).playerChoices:[];
    const notes=strategy.eligible?[
      ...(selected.strategy.arrivalNote?[{text:selected.strategy.arrivalNote.replace('{branches}',branches)}]:[]),
      ...strategy.branches.filter(b=>b.probability>0).sort((a,b)=>b.probability-a.probability).map(b=>({nodes:b.nodes,probability:b.probability,value:`${Math.round(b.probability*1000)/10}%`})),
      ...choiceNotes(manual)]:
      [{text:`需全队${speedNames[selected.strategy.minimumSpeed]}统一${selected.strategy.radarCarriers?`、至少 ${selected.strategy.radarCarriers} 艘携带电探`:''}；当前速力：${speedNames[route.speed?.fleetSpeed]||'待确认'}。请补全或调整舰娘及提速装备。`}];
    return withArrivalNotes({label,usable:strategy.eligible,value:strategy.eligible?'固定到达':route.speed?.status==='unknown'?'条件待确认':'流派条件未满足',
      tone:strategy.eligible?'good':'warning',warnings:strategy.eligible?[]:plans.routeDiagnostics(route,selected).warnings},notes);
  }
  if(selected.fallback){
    const adaptive=plans.adaptiveArrival(route,selected),total=adaptive?.arrival.probability??null;
    const percent=n=>n>0&&n<0.001?'<0.1%':n<1&&n>0.999?'>99.9%':`${Math.round(n*1000)/10}%`;
    const branches=adaptiveArrivalRows(adaptive?.branches||[],total).sort((a,b)=>(b.probability??-1)-(a.probability??-1));
    const manual=adaptive?.playerChoices||[];
    return withArrivalNotes({label,usable:Number.isFinite(total)&&total>0,probability:total,
      probabilityText:total>0&&total<1?percent(total):null,
      value:total===1?'固定到达':total===0?(target==='boss'?'无法抵达 Boss':'无法抵达目标'):Number.isFinite(total)?`到达概率 ${percent(total)}`:'到达率待确认',
      tone:total===1?'good':'warning',unreachable:total===0,warnings:total===0?plans.routeDiagnostics(route,{...selected,paths:[adaptive.best.nodes]}).warnings:[]},
      [...branches.map(b=>({nodes:b.nodes,probability:b.probability,value:b.probability===null?'待确认':percent(b.probability)})),
        ...choiceNotes(manual)]);
  }
  if(selected.paths){
    const grouped=plans.optionPlanning(route,selected),probability=grouped.chance.probability;
    const arrival=selected.arrivalMode==='boss'?plans.bossArrivalChance(route,selected):null;
    const manualOption=selected.fallback?{...selected,nodes:grouped.nodes,paths:[grouped.nodes]}:selected;
    const manual=(arrival||plans.bossArrivalChance(route,manualOption)).playerChoices;
    const total=arrival?arrival.probability:probability;
    const percent=n=>`${Math.round(n*1000)/10}%`;
    const branches=grouped.branches.filter(b=>b.chance.max>0);
    // Complete journey probabilities already include these random forks.
    // Keep actual blockers and unknown conditions in the warning area.
    const warnings=probability===1?[]:plans.routeDiagnostics(route,selected).points
      .filter(point=>!branches.length||point.status!=='random').map(point=>point.summary);
    return withArrivalNotes({label,usable:Number.isFinite(total)&&total>0,probability:total,probabilityText:total>0&&total<1?percent(total):null,hasOtherBranches:Number.isFinite(total)&&Number.isFinite(probability)&&total-probability>1e-9,
      value:total===1?'固定到达':total===0?(target==='boss'?'无法抵达 Boss':'无法抵达目标'):Number.isFinite(total)?`到达概率 ${percent(total)}`:'到达率待确认',
      tone:total===1?'good':'warning',unreachable:total===0,warnings},
      [{kind:'probabilitySummary',text:probability===0?'当前编成无法走所选路线':selected.fallback?'按当前编成选择一条可达路线':selected.arrivalMode==='boss'?`所选合流路线 ${probability===null?'概率待确认':percent(probability)}`:'分支在后续节点汇合'},
        ...(Number.isFinite(total)&&Number.isFinite(probability)&&total-probability>1e-9?[{text:'总到达概率包含其他可抵达目标的分支'}]:[]),
        ...branches.sort((a,b)=>(b.chance.probability??-1)-(a.chance.probability??-1))
          .map(b=>({nodes:b.nodes,probability:b.chance.probability,value:b.chance.probability===null?'待确认':percent(b.chance.probability)})),
        ...choiceNotes(manual)]);
  }
  const observed=plans.pathChance(route,nodes);
  // Re-evaluate with candidate LoS and known propulsion rules. "Estimated"
  // distinguishes an unapplied loadout from API state, not an unknown rule.
  const calculated=observed.probability===null&&(route.ships?.length||route.lineOfSight?.status==='estimate'||route.speed?.status==='estimated')?
    plans.planningPath(route,nodes,{allowTentative:false}):null;
  const chance=calculated?.chance||observed;
  const displayRoute=calculated?{...route,pointAssessments:calculated.pointAssessments,fixedArrivalCondition:null}:route;
  const playerChoice=displayRoute.pointAssessments?.some(p=>['start',...nodes.slice(0,-1)].includes(p.from)&&plans.isPlayerChoice(p.assessment));
  const profile={...report.profile,routePaths:[{nodes}],examples:[nodes]};
  const warnings=chance.probability===1?[]:route.ships?.length?plans.routeDiagnostics(route,selected).warnings:
    [...new Set(routeReasons.routeReasons({route:displayRoute,profile}))];
  const percent=n=>n>0&&n<0.001?'<0.1%':n<1&&n>0.999?'>99.9%':`${Math.round(n*1000)/10}%`;
  // On branching maps the selected line is one possible journey. The graph
  // verdict includes the other Boss-bound branches, including hidden/dead exits.
  // Never sum independently optimized recommendations (their fleets differ).
  if(selected.arrivalMode==='boss'){
    const arrival=plans.bossArrivalChance(route,selected),total=arrival.probability;
    const hasOtherBranches=Number.isFinite(total)&&Number.isFinite(chance.probability)&&total-chance.probability>1e-9;
    const notes=[];
    if(chance.probability===null)notes.push({text:'所选路线概率待确认'});
    else if(chance.probability===0)notes.push({text:'当前编成无法走所选路线'});
    else if(chance.probability<1-1e-9){
      const pathChance=percent(chance.probability);
      notes.push({text:`所选路线 ${pathChance}`,pathChance});
    }
    if(hasOtherBranches)notes.push({text:'总到达概率包含其他可抵达目标的分支'});
    return withArrivalNotes({label,usable:Number.isFinite(total)&&total>0,probability:total,probabilityText:total>0&&total<1?percent(total):null,
      hasOtherBranches,value:total===1?'固定到达':Number.isFinite(total)?total===0?'无法抵达 Boss':`到达概率 ${percent(total)}`:'到达率待确认',
      tone:total===1?'good':'warning',unreachable:total===0,warnings},[...notes,...choiceNotes(arrival.playerChoices)]);
  }
  if(chance.probability===1)return {label,usable:true,probability:1,value:'固定到达',note:playerChoice?'能动分岐请按所选路线选择出口':'',tone:'good',warnings};
  if(chance.probability!==null)return {label,usable:chance.probability>0,probability:chance.probability,probabilityText:chance.probability>0?percent(chance.probability):null,unreachable:chance.probability===0,value:chance.probability===0?'无法沿此路线到达':`到达概率 ${percent(chance.probability)}`,
    note:chance.probability===0?'当前编成不满足所选路线，请调整舰娘或装备':playerChoice?'能动分岐按所选路线选择；随机出口概率见下方':'存在随机分岐；详细出口概率见下方',tone:'warning',warnings};
  return {label,value:'到达率待确认',note:'下列带路条件尚未明确，请按点位调整编成或补充资料',tone:'warning',warnings};
}
function applicationWarning(kind,report,selected,target='boss',{canAutoSupply=false}={}){
  if(kind==='expedition'&&report.expedition?.eligible===false){
    if(supplyOnly(report.expedition)&&canAutoSupply)return {label:'应用并补给',warning:false,
      hint:'点击应用将尝试自动补给；完成后请核对出航条件'};
    return {label:'⚠ 未达标，仍应用',
      hint:'远征出航条件未满足，应用后仍需调整；点击仍可应用当前编成'};
  }
  if(kind==='normal'&&target==='boss'&&(report.route?.verdict==='unreachable'||report.route?.area&&selected&&routeArrival(report,selected,true,target).unreachable))
    return {label:'⚠ 不可达，仍应用',hint:'当前编成无法按所选路线抵达 Boss；点击仍可应用当前编成并自行调整'};
  return null;
}
// Reuse the already-built rule trees. No fleet search or extra route evaluation.
function routeSpeedSummary(points,option){
  const names={slow:'低速',fast:'高速',fastPlus:'高速+',fastest:'最速'},ranks={slow:1,fast:2,fastPlus:3,fastest:4};
  const minimum=option?.strategy?.minimumSpeed,groups=new Map();
  const terms=node=>{
    if(!node||node.operator==='not')return [];
    if(node.speedCondition)return [node.speedCondition];
    if(node.operator==='any'&&!minimum){
      const matched=node.children.filter(n=>n.met===true);
      if(matched.some(n=>terms(n).length===0))return [];
      return matched.flatMap(terms);
    }
    return (node.children||[]).flatMap(terms);
  };
  for(const point of points||[]){
    if(point.playerChoice)continue;
    const exits=point.exits||String(point.to).split(/\s*\/\s*/);
    const onRoute=rule=>rule.destinations.split('/').some(to=>exits.includes(to));
    const rules=point.rules.filter(rule=>onRoute(rule)&&(minimum||rule.active));
    let values=rules.flatMap(rule=>terms(rule.conditionTree));
    if(minimum){
      values=values.filter(c=>c.kind==='minimum'?ranks[c.value]<=ranks[minimum]:c.value===minimum);
      if(values.length)values=[values.reduce((a,b)=>ranks[b.value]>ranks[a.value]?b:a)];
    }
    // A preceding slow-fleet diversion also creates a positive requirement,
    // even when the selected exit is the unconditional fallback.
    if(!minimum&&rules.some(r=>r.active))for(const rule of point.rules){
      if(rule.active)break;
      const c=rule.conditionTree?.speedCondition;
      if(!onRoute(rule)&&rule.state==='unmatched'&&c?.kind==='exact'&&c.value==='slow')
        values.push({kind:'minimum',value:'fast'});
    }
    for(const value of values){
      const label=names[value.value]+(value.kind==='minimum'&&value.value!=='fastest'?'以上':'');
      if(!groups.has(label))groups.set(label,new Set());groups.get(label).add(point.from==='start'?'出发':point.from);
    }
  }
  const lines=[...groups].map(([label,nodes])=>`${[...nodes].join('/')} 点 · ${label}`);
  if(!lines.length&&minimum)lines.push(`所选流派 · ${names[minimum]}统一`);
  return {hint:lines.join('；'),detail:lines.join('\n')};
}
function losSummary(report,profile,routeNodes){
  const los=report.metrics?.lineOfSight,route=report.route,plans=routePlans;
  const area=route?.area||profile?.area,selected=Array.isArray(routeNodes)&&routeNodes.length>0;
  const paths=selected?(Array.isArray(routeNodes[0])?routeNodes:[routeNodes]):[];
  const planned=selected&&route?.area?plans.optionPlanning(route,{nodes:paths[0],paths}):null;
  const requirements=Array.isArray(routeNodes)?planned?.losRequirements.map(r=>({...r,requiredScore:r.required}))||[]:
    route?.fixedArrivalCondition?.requirements||[];
  const gates=selected&&area?[...new Map(paths.flatMap(nodes=>plans.losGates(area,nodes,route?.phase||profile?.phase)).map(g=>[g.from+'>'+g.to,g])).values()]:[];
  const bypassed=planned&&gates.every(g=>planned.pointAssessments.some(p=>p.from===g.from&&
    p.assessment.status==='fixed'&&!p.assessment.tentative&&p.assessment.destinations[0]===g.to));
  const coefficients=[...new Set(gates.flatMap(g=>g.coefficients))];
  // With multiple checks, headline the tightest one; keep every connection,
  // coefficient, threshold and current value in the detail tooltip.
  const ordered=requirements.slice().sort((a,b)=>
    ((los?.rawScoresByCoefficient?.[a.coefficient]??-Infinity)-a.requiredScore)-
    ((los?.rawScoresByCoefficient?.[b.coefficient]??-Infinity)-b.requiredScore));
  const primary=ordered[0],coefficient=primary?.coefficient??(coefficients.length===1?coefficients[0]:null);
  const score=coefficient===null?undefined:los?.scoresByCoefficient?.[coefficient];
  const label='33 式索敌'+(coefficient===null?'':` · 系数 ${coefficient}`);
  const value=Number.isFinite(score)?score.toFixed(1):'—';
  const edge=r=>{
    const path=paths.find(nodes=>nodes.includes(r.from))||profile?.routePaths?.find(p=>p.nodes.includes(r.from))?.nodes||[];
    const index=path.indexOf(r.from),to=r.to||(index>=0?path[index+1]:null);
    return to?`${r.from}→${to}`:`${r.from} 点`;
  };
  if(primary){
    const measured=requirements.every(r=>Number.isFinite(los?.rawScoresByCoefficient?.[r.coefficient]));
    const meets=measured&&requirements.every(r=>los.rawScoresByCoefficient[r.coefficient]>=r.requiredScore);
    const conservative=measured&&requirements.every(r=>(los.status==='computed'?los.rawScoresByCoefficient[r.coefficient]:
      los?.lowerBoundScoresByCoefficient?.[r.coefficient]??-Infinity)>=r.requiredScore);
    const fails=measured&&requirements.some(r=>(los.status==='computed'?los.rawScoresByCoefficient[r.coefficient]:
      los?.upperBoundScoresByCoefficient?.[r.coefficient]??Infinity)<r.requiredScore);
    const hint=`门槛 ≥ ${primary.requiredScore} · ${edge(primary)}`+(requirements.length>1?` · 共 ${requirements.length} 处`:'');
    const detail=requirements.map(r=>`${edge(r)}：门槛 ≥ ${r.requiredScore} · 系数 ${r.coefficient} · 当前 ${Number.isFinite(los?.scoresByCoefficient?.[r.coefficient])?los.scoresByCoefficient[r.coefficient].toFixed(1):'待计算'}`).join('\n');
    const compactHint=`${edge(primary)} · 门槛 ≥ ${primary.requiredScore} · 系数 ${coefficient}`;
    return {label,value,coefficient,hint,compactHint,detail,checks:requirements.map(r=>({edge:edge(r),coefficient:r.coefficient,requiredScore:r.requiredScore,score:los?.scoresByCoefficient?.[r.coefficient]})),state:!measured?'待计算':conservative?'索敌达标':
      fails?'索敌不足':meets?'估算达标':'索敌待确认',stateCode:!measured?'pending':conservative?'meets':fails?'below':meets?'estimatedMeets':'unknown',bad:fails,uncertain:measured&&!conservative&&!fails};
  }
  if(selected&&area&&(!gates.length||bypassed))return {label:'33 式索敌',value:'—',coefficient:null,
    hint:bypassed&&gates.length?'当前编成无需索敌判定':'所选路线无索敌门槛',state:'无需索敌',stateCode:'notRequired',bad:false};
  if(routeNodes===undefined&&!area)return {label,value:'—',coefficient:null,
    hint:'未指定海域与路线',state:'未设门槛',bad:false};
  const hint=!selected?'选择路线后显示索敌门槛':gates.length?gates.map(edge).join(' · ')+' · 门槛待确认':'所选路线索敌资料待确认';
  return {label,value,coefficient,hint,state:!selected?'请选择路线':'门槛待确认',bad:false};
}
function fleetSummary(report,profile,routeNodes,{store,landBases}={}){
  const air=report.metrics?.airPower;
  const paths=Array.isArray(routeNodes)?routeNodes.length?(Array.isArray(routeNodes[0])?routeNodes:[routeNodes]):[]:null;
  const airProfile=paths?{...profile,routePaths:paths.map(nodes=>({nodes})),examples:paths}:profile;
  const {routeAirReference,withLandBases,estimateRouteAir}=routeAir;
  let reference=routeAirReference(report.route||{},profile?.area,airProfile);
  if(store&&landBases?.some(base=>base.targets?.some(Boolean))){
    const check=landBaseRecommendation.validatePlan(store,{area:profile?.area,bases:landBases,scheme:report.scheme});
    reference=check.valid?withLandBases(store,reference,landBases,profile?.area):
      {...reference,status:'unknown',superiority:null,supremacy:null,reason:check.issues.join('；')};
  }
  const estimate=estimateRouteAir(air,reference);
  // Resource and training routes may pass a boss or share its endpoint.
  const target=profile?.target??report.route?.target;
  const bossRoute=(!target||target==='boss')&&reference.paths?.length>0&&reference.paths.every(path=>
    reference.nodes.some(node=>node.id===path.at(-1)&&node.boss));
  const arrival=bossRoute&&estimate.boss||estimate.terminal;
  const airValue=air?.status==='range'?air.min===air.max?String(air.min):`${air.min}–${air.max}`:'—';
  const base=reference.superiority,secure=reference.supremacy;
  const range=value=>value.min===value.max?String(value.min):`${value.min}–${value.max}`;
  // After the base waves, the limiting node can move away from the original
  // unattenuated maximum. Derive both ends and their nodes from the same
  // per-node estimates used for the headline, never the pre-base maxima.
  const landSteps=reference.landBase&&estimate.status==='estimated'?
    (estimate.paths||[]).flatMap(path=>path.steps||[]):[];
  const validThreshold=value=>Number.isFinite(value)&&value>=0;
  let adjusted=null;
  if(landSteps.length&&landSteps.every(step=>typeof step.node==='string'&&
      ['superiority','supremacy'].every(goal=>validThreshold(step.required?.[goal])&&
        validThreshold((step.requiredLow||step.required)?.[goal])&&
        (step.requiredLow||step.required)[goal]<=step.required[goal]))){
    const max=(goal,low)=>Math.max(...landSteps.map(step=>(low?(step.requiredLow||step.required):step.required)[goal]));
    const superiority={min:max('superiority',true),max:max('superiority',false)},
      supremacy={min:max('supremacy',true),max:max('supremacy',false)};
    const limitingNodes=[...new Set(landSteps.filter(step=>
      ['superiority','supremacy'].some(goal=>step.required[goal]===(goal==='superiority'?superiority.max:supremacy.max)||
        (step.requiredLow||step.required)[goal]===(goal==='superiority'?superiority.min:supremacy.min))).map(step=>step.node))];
    adjusted={superiority,supremacy,limitingNodes};
  }
  const rawAirHint=base===null?reference.status==='unselected'?'请选择路线':'所选路线制空资料待确认':base===0?'敌方全程无制空':`空优 ${base} · 空确 ${secure}`+
    (reference.limitingNodes.length?` · ${reference.limitingNodes.join('/')} 点`:'');
  const airHint=reference.landBase?(adjusted?
    `空优 ${range(adjusted.superiority)} · 空确 ${range(adjusted.supremacy)} · ${adjusted.limitingNodes.join('/')} 点（参考）`:
    reference.status==='known'&&base===0?'敌方全程无制空':'基地航空后制空门槛待确认'):rawAirHint;
  const noAirBattle=base===0&&reference.nodes.every(n=>n.noAirBattle||n.kind==='asw');
  const endpoint=arrival?.node?`${arrival.node} 点`:'Boss';
  const airStateRaw=air?.status!=='range'?'待计算':base===null?'待确认':noAirBattle?'无需制空':
    estimate.status!=='estimated'?'损耗待确认':base===0&&air.max===0?'未配制空':
    estimate.margins.supremacy.min>=0?'全程空确':
    estimate.margins.superiority.min>=0?'全程空优':arrival?.before.max<(arrival?.requiredLow?.superiority??arrival?.required.superiority)?`${endpoint}制空不足`:
    arrival?.before.min<arrival?.required.superiority?`${endpoint}空优临界`:estimate.margins.superiority.max<0?'道中制空不足':'道中空优临界';
  const boss=bossRoute&&air?.status==='range'&&base>0&&require('./boss_air').bossAir(profile,reference,estimate);
  const airStateCode=boss?boss.code:air?.status==='range'&&base!==null&&!noAirBattle&&estimate.status==='estimated'&&!(base===0&&air.max===0)?
    estimate.margins.supremacy.min>=0?'supremacy':estimate.margins.superiority.min>=0?'superiority':'below':'unknown';
  const airState=boss?boss.state:reference.landBase&&['supremacy','superiority'].includes(airStateCode)?`预计${airStateRaw}`:airStateRaw;
  const lossDetail=estimate.status==='estimated'?(arrival?`${bossRoute&&estimate.boss?'抵达 Boss':'抵达终点'}时我方预计制空：${range(arrival.before)}\n`:'')+`${estimate.basis}\n`+estimate.paths.flatMap(p=>p.steps.map(s=>
    `${s.node} 点${s.round>1?`第 ${s.round} 轮`:''}：战前 ${range(s.before)} / 空优 ${s.required.superiority}`+(s.after?` → 战后 ${range(s.after)}`:''))).join('\n'):
    estimate.reason;
  const compactHint=reference.landBase?(adjusted?
    `${adjusted.limitingNodes.join('/')} 点 · 空优 ${range(adjusted.superiority)} · 空确 ${range(adjusted.supremacy)}（参考）`:airHint):
    base===null||base===0?airHint:`${reference.limitingNodes.join('/')} 点 · 空优 ${base} · 空确 ${secure}`;
  return {air:{value:airValue,state:airState,stateCode:airStateCode,hint:airHint,compactHint,
    ...(boss?{uncertain:boss.code==='bossPartial'}:{}),
    detail:['按所选路线估算，已计道中飞机损耗；全程空优／空确不是实战保证。',lossDetail||reference.reason||reference.basis].filter(Boolean).join('\n'),reference,estimate,
    bad:airStateCode==='below'||air?.status==='range'&&base===0&&air.max===0&&!noAirBattle&&estimate.status==='estimated'},
    los:losSummary(report,profile,routeNodes)};
}
module.exports={mapOverview,routeEdgeProbabilities,selectedMapProfile,finalStageNotice,mapProgress,displayThreat,displayBossFlagship,draftRouteIssue,routeArrival,applicationWarning,routeSpeedSummary,fleetSummary};
