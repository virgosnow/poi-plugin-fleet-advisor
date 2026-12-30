'use strict';
// Snapshot-only orchestration. No workbench draft, observed battle prediction
// or controller preview is created by an external planning request.
const pages=require('./page_queries');
const plans=require('../domain/routes/route_plans');
const routes=require('../domain/routes/normal_routes');
const land=require('../recommendation/land_base');
const {canAssumeResupply}=require('../recommendation/land_base_economy');
const {defenseAirPower}=require('../domain/combat/land_base_defense');
const {maps}=require('../../data/sortie/land_base/maps.json');
const {evaluateCandidate}=require('../domain/fleet/fleet_metrics');
const {resolveQuestCodes}=require('../domain/quests/quest_requirements');
const {probabilities}=require('./battle_prediction');
const {assessRouteChoices}=require('./route_combat_assessments');
const {routeChoices,routeGroups,routeNeighbor}=require('./route_ranking');
const {error}=require('../shared/errors');

const invalid=message=>{throw error('INVALID_QUERY',message);};
const itemIds=bases=>bases.flatMap(b=>b.slots.map(s=>s.itemId)).filter(id=>id>0);
// A moved plane defaults to full capacity, while an unchanged one retains
// its observed count. A single group flag cannot represent a partial refill.
function compactResupply(slots){
  const eligible=slots.filter(canAssumeResupply);
  const selected=eligible.filter(slot=>slot.assumeResupply);
  if(selected.length&&selected.length===eligible.length)return {assumeResupply:true};
  if(!selected.length&&!eligible.some(slot=>slot.planned))return {};
  return {resupplySlots:selected.map(slot=>slot.slotId)};
}
const compact=bases=>bases.map(({rid,mode,slots,targets})=>({rid,mode,targets:targets.filter(Boolean),
  itemIds:slots.map(s=>s.itemId),...compactResupply(slots)}));
const describe=(store,bases)=>bases.map(base=>{
  const {range,airPower,reasons,status}=land.inspectSquadron(store,base);
  return {...base,reading:{range,sortieAirPower:airPower,defense:defenseAirPower(store,base),reasons,status}};
});
function queryBases(store,{snapshotId,area}){
  const map=maps.find(row=>row.id===area&&row.available);
  if(!map)invalid('该海域没有已收录的基地航空队');
  const bases=land.sourceBases(store,area);
  const complete=store.airbaseSync?.complete===true;
  return {snapshotId,area,baseAreaId:map.baseAreaId,maxSortieSquadrons:map.maxSortieSquadrons,
    status:!complete?'unknown':bases.length?'ready':'unavailable',bases:describe(store,bases)};
}
function checkBases(store,area,bases,scheme,routeNodes){
  if(!bases?.length)return;
  const check=land.validatePlan(store,{area,bases,scheme});
  if(!check.valid)invalid(check.issues.join('；'));
  if(routeNodes&&bases.some(base=>base.targets.some(id=>id&&!routeNodes.includes(id))))
    invalid('基地航空队目标不在当前路线中');
  const reserved=new Set(itemIds(bases));
  if(scheme.ships.some(ship=>[...ship.slots||[],ship.ex].some(id=>reserved.has(id))))invalid('基地航空队与舰队装备重复');
}
// Reconstruct counts, capacities, transfer state and area from the snapshot.
// Never trust client-provided plane stats, distance, ownership or readiness.
function resolveBases(store,{area,landBases},scheme={ships:[]}){
  if(!landBases?.length)return [];
  const observed=land.sourceBases(store,area);
  const selected=new Map(landBases.map(base=>[base.rid,base]));
  if(selected.size!==landBases.length||landBases.some(b=>!observed.some(o=>o.rid===b.rid)))
    invalid('基地航空队编号重复或未在当前海域同步');
  const available=new Map();
  for(const {rid} of observed)for(const row of land.inventory(store,{area,baseRid:rid,scheme}))available.set(row.itemId,row);
  const bases=observed.map(base=>{
    const edit=selected.get(base.rid),targets=edit?.targets||[],mode=edit?.mode??(targets.length?1:base.mode);
    if(targets.length&&mode!==1)invalid('只有出击中的基地航空队可以指定目标');
    if(edit?.itemIds&&base.slots.length!==4)invalid('基地航空队槽位未完整同步');
    const requested=edit?.resupplySlots;
    if(requested&&edit.assumeResupply!==undefined)invalid('基地航空队不能同时指定整队和分槽补给');
    const slots=base.slots.map((slot,i)=>{
      const id=edit?.itemIds?.[i]??slot.itemId;
      let next={...slot,locked:true};
      if(id!==slot.itemId){
        const row=available.get(id);
        if(!row||slot.itemId===null||slot.itemId>0&&slot.state!==1)invalid('所选飞机不可用或正在转场');
        next=land.draftSlot(row,next,i);
      }
      // Resolve the destination first. Only snapshot counts can qualify it.
      if(requested){
        if(requested.includes(next.slotId)){
          if(!canAssumeResupply(next))invalid('指定补给的槽位须有已就绪且未满载的飞机');
          next.assumeResupply=true;
        }else delete next.assumeResupply;
      }else if(edit?.assumeResupply&&canAssumeResupply(next))next.assumeResupply=true;
      return next;
    });
    return {...base,mode,modeLocked:true,targets,targetsLocked:true,slots,range:slots.some(s=>s.planned)?null:base.range};
  });
  const ids=itemIds(bases);
  if(new Set(ids).size!==ids.length)invalid('基地航空队不能重复使用同一架飞机');
  checkBases(store,area,bases,scheme);
  return bases;
}
function inspect(store,scheme,{area,target='boss',phase}){
  const {plan}=pages.resolveCandidate(store,scheme);
  const route=routes.evaluateNormalRoute(store,{area,target,phase:phase||undefined,scheme,fleet:scheme.fleet});
  return {valid:true,scheme,route,metrics:evaluateCandidate(store,plan)};
}
const nodes=(report,option)=>{
  const paths=plans.fleetPaths(report.route,option);
  return paths.length?plans.orderedPathNodes(paths):[];
};
function context(store,args){
  const scheme=pages.readScheme(store,args);
  const detail=pages.mapDetail(store,args);
  const report=inspect(store,scheme,detail);
  let option=detail.selectedRoute||plans.routeOptions(args.area,detail.target,detail.phase||undefined).find(row=>row.fallback);
  if(!option)invalid('请指定所选海域的路线');
  if(option.fallback){
    const policy=plans.adaptiveArrival(report.route,option);
    if(policy?.closed)option={...option,adaptivePlan:{playerChoices:policy.playerChoices,paths:policy.branches.map(b=>b.nodes)}};
  }
  return {store,report,option};
}
function rates(report,option,combat){
  if(combat?.status!=='estimated'||!combat.diagnostics||combat.conditionalTarget)return null;
  const result=probabilities(report.route,option,combat,plans.fleetPaths(report.route,option));
  return result?{...result,retreat:Math.max(0,result.routeProbability-result.arrival)}:null;
}
function resultFor({report,option},combat,bases=[],warnings=[]){
  return {scheme:report.scheme,routeKey:option.key,combat,rates:rates(report,option,combat),
    landBases:compact(bases),warnings};
}
async function simulate(service,store,args){
  const input=context(store,args),{report,option}=input;
  const bases=resolveBases(store,args,report.scheme);
  checkBases(store,args.area,bases,report.scheme,nodes(report,option));
  const combat=await service.assessWorkbenchCombat({...input,landBases:bases});
  return {snapshotId:args.snapshotId,area:args.area,...resultFor(input,combat,bases)};
}
async function refit(service,store,args){
  const {landBases,...query}=args;
  if(!landBases?.length)return service.recommendNormalEquipment(query);
  const scheme=pages.readScheme(store,args);
  const bases=resolveBases(store,args,scheme);
  const result=await service.recommendNormalEquipment({...query,scheme,landBases:bases});
  const {report,option}=context(store,{...query,scheme:result.scheme});
  checkBases(store,args.area,bases,result.scheme,nodes(report,option));
  return {...result,landBases:compact(bases)};
}
async function selectBases(service,input,bases){
  const {store,report,option}=input,area=report.route.area,routeNodes=nodes(report,option);
  if(!routeNodes.length)return {status:'unreachable',...resultFor(input,{status:'unreachable',reasons:['当前编成无法沿所选路线到达']})};
  const proposal={autoFit:true,bases};
  const selected=await service.selectWorkbenchLandBaseCombat({...input,proposal});
  const plan=selected.proposal;
  checkBases(store,area,plan.bases,report.scheme,routeNodes);
  return {status:selected.fitStatus,incomplete:!!selected.incomplete,...resultFor(input,selected.assessment,plan.bases,plan.warnings)};
}
async function recommendBases(service,store,args){
  const view=queryBases(store,args);
  if(view.status!=='ready')return view;
  const input=context(store,args);
  const result=await selectBases(service,input,land.sourceBases(store,args.area));
  return {snapshotId:args.snapshotId,area:args.area,...result};
}

// Use the same route comparison, objective keys, grouping and tie breaks as
// the picker. Keep worker result objects immutable and re-index every link.
async function recommend(service,store,args){
  const {area,snapshotId,landBases:specified,...rest}=args;
  const manual=specified!==undefined;
  const bases=manual?resolveBases(store,args):land.sourceBases(store,area);
  const reserved=itemIds(bases);
  const found=await service.recommendNormalFleet({...rest,area,snapshotId,
    ...(bases.length&&(!args.target||args.target==='boss')?{landBases:bases}:{}),
    ...(reserved.length?{landBaseEquipmentIds:reserved}:{})});
  if(!found.recommendations?.length)return {...found,selectedRouteKey:null};
  const {phase,target,fleet}=found;
  const quests=resolveQuestCodes(args.questCodes||[]);
  const catalog=plans.recommendedOptions(area,target,phase||undefined,found.selectionFilters.settings,store);
  const choices=routeChoices(found,{catalog,area,phase,quests,routeOnly:!!args.routeKey});
  const blocked=new Set();
  const available=choices.filter(o=>o.row?.scheme&&o.chance).filter(option=>{
    if(!manual||!bases.length)return true;
    const path=plans.fleetPaths(option.row.route,option).flat();
    if(!bases.some(b=>b.targets.some(id=>!path.includes(id))))return true;
    blocked.add(option.key);
    return false;
  }).map(option=>{
    // A saved dispatch comparison belongs to its own air groups. Never
    // substitute it for a different, explicitly requested assignment.
    const proposal=option.row.questPlan?.proposal;
    if(!manual||!proposal||JSON.stringify(compact(proposal.bases))===JSON.stringify(compact(bases)))return option;
    return {...option,row:{...option.row,questPlan:null}};
  });
  if(blocked.size&&!available.length)invalid('基地航空队目标不在可用路线中');
  const prepared=new Map();
  const combat=await assessRouteChoices({store,service,slots:[],fleet,settings:{area,target,phase},
    options:available,awaitingDispatch:!manual&&!!bases.length,landBases:manual?bases:undefined,
    reviewBases:args.routeKey||quests.length?null:(option,report)=>
      service.selectWorkbenchLandBaseCombat({store,report,option,proposal:{autoFit:true,bases}}),
    onPrepared:(option,value)=>prepared.set(option.key,value)},
    {merge:(_store,_slots,scheme)=>scheme,inspect:(_service,state,scheme,settings)=>inspect(state,scheme,settings),
      assess:input=>service.assessWorkbenchCombat(input)});
  const byKey=new Map(available.map(o=>[o.key,{...o,combat:combat[o.key]}]));
  const ranked=catalog.map(o=>byKey.get(o.key)).filter(Boolean);
  const winner=args.routeKey||available.find(o=>o.fallback)?.key||routeNeighbor(ranked,'',phase,1)||available[0]?.key;
  const order=new Set([winner,...routeGroups(ranked,phase,'').flatMap(g=>g.options.map(o=>o.key)),
    ...found.recommendations.map(row=>row.routeKey)]);
  const rows=new Map(found.recommendations.map(row=>[row.routeKey,row]));
  const recommendations=[];
  for(const key of order){
    if(!rows.has(key)||blocked.has(key))continue;
    const option=byKey.get(key),report=prepared.get(key)?.report,row=option?.row||rows.get(key);
    const {landBaseProposal,...assessment}=combat[key]||{status:'unknown'};
    const selected=key===winner;
    let extra={combat:assessment,rates:report?rates(report,option,assessment):null};
    if(report&&bases.length){
      const input={store,report,option};
      if(manual||landBaseProposal){
        const fitted=manual?bases:landBaseProposal.bases;
        checkBases(store,area,fitted,row.scheme,nodes(report,option));
        extra=resultFor(input,assessment,fitted,landBaseProposal?.warnings);
      }else if(selected)extra=await selectBases(service,input,bases);
      else extra.awaitingDispatch=true;
    }
    recommendations.push({...row,...extra,rank:recommendations.length+1});
  }
  const indices=new Map(recommendations.map((row,i)=>[row.routeKey,i]));
  const routeResults=found.routeResults?.map(o=>({...o,recommendationIndex:indices.get(o.key)??null,
    ...(blocked.has(o.key)?{status:'notFound',message:'基地航空队目标不在当前路线中',chance:null}:{})}));
  const airGoalSummary=blocked.size?{...found.airGoalSummary,returnedCount:recommendations.length,
    confirmedCount:recommendations.filter(r=>r.scores.airGoalTier===3).length,
    combatPriorityCount:recommendations.filter(r=>r.scores.airPriority==='combat').length}:found.airGoalSummary;
  if(blocked.size&&airGoalSummary.status!=='notRequested')
    airGoalSummary.status=airGoalSummary.confirmedCount?'confirmedOptions':'noConfirmedOption';
  return {...found,selectedRouteKey:winner??null,recommendations,routeResults,airGoalSummary};
}
module.exports={queryBases,refit,simulate,recommendBases,recommend};
