'use strict';
const recommendationFilters=require('../../config/recommendation_filters');
const equivalentEquipment=require('./equivalent_equipment');
const expeditionPlanningStore=require('../../domain/fleet/expedition_planning_store');
const fleetPlan=require('../../domain/fleet/fleet_plan');
const normalRoutes=require('../../domain/routes/normal_routes');
const fleetMetrics=require('../../domain/fleet/fleet_metrics');
const V=require('../models/presentation_model');
const {normalizeName}=require('../../shared/name_matching');
const {profileForRoute}=require('../../domain/routes/sortie_profile');
const expeditions=require('../../domain/expeditions/expeditions');
const {TYPES}=require('../../application/models/ship_types');
const clone=x=>JSON.parse(JSON.stringify(x));
const {entry,importFleet,scheme,resolved,projected}=require('../../application/draft_fleet');
function family(store,id){
  const ship=store.info.ships[id],master=store.const.$ships[ship?.api_ship_id];
  return master?.api_yomi?.trim()?`reading:${master.api_yomi.normalize('NFKC').trim()}`:`master:${ship?.api_ship_id}`;
}
function roster(store,slots=[],index=-1,search='',{deferPortraits=false}={}){
  const term=normalizeName(search).toLowerCase(),used=new Set(slots.filter((x,i)=>x&&i!==index).map(x=>family(store,x.id)));
  const graph=store.const?.$shipgraph,graphIndex=!deferPortraits&&Array.isArray(graph)?new Map(graph.filter(Boolean).map(row=>[Number(row.api_id),row])):null;
  const portraits=new Map();let resolvePortrait;
  if(!deferPortraits)try{resolvePortrait=require('views/utils/ship-img').getShipImgPath;}catch(_){resolvePortrait=()=>null;}
  const portrait=id=>{if(!portraits.has(id))portraits.set(id,V.portraitUrl(store,id,resolvePortrait,graphIndex));return portraits.get(id);};
  return V.rosterRows(store).map(row=>{
    const ship=store.info.ships[row.id],master=store.const.$ships[ship.api_ship_id];
    const type=TYPES[master.api_stype]||store.const.$shipTypes?.[master.api_stype]?.api_name||'未知舰种';
    const fleetIndex=(store.info.fleets||[]).findIndex(f=>(f.api_ship||[]).includes(row.id));
    return {...row,type,typeId:master.api_stype,fleet:fleetIndex<0?null:fleetIndex+1,fleetLabel:fleetIndex<0?'未编入舰队':`第 ${fleetIndex+1} 舰队`,cond:ship.api_cond,portrait:deferPortraits?null:portrait(ship.api_ship_id),
      unavailable:row.unavailable||(used.has(family(store,row.id))?'同舰已编入':null)};
  }).filter(row=>!term||normalizeName(row.name+' '+row.type+' '+row.id).toLowerCase().includes(term));
}
// The owned roster and automatic-exclusion reasons do not depend on the
// selected draft position. They can be prepared while the workbench is idle.
function prepareReplacementCandidates(store,selection,{deferPortraits=false}={}){
  const excluded=selection?recommendationFilters.evaluator(store,selection.kind,selection.filters,selection.fleet):()=>[];
  return roster(store,[], -1,'',{deferPortraits}).map(row=>({...row,familyKey:family(store,row.id),
    searchText:normalizeName(row.name+' '+row.type+' '+row.id).toLowerCase(),preferenceReasons:excluded(row.id)}));
}
function replacementCandidates(store,slots,index,search='',scope='similar',selection,prepared,{sortFirstFleet=true}={}){
  const current=slots[index],typeId=store.const.$ships[store.info.ships[current?.id]?.api_ship_id]?.api_stype;
  const term=normalizeName(search).toLowerCase();
  const used=new Set(slots.filter((row,i)=>row&&i!==index).map(row=>family(store,row.id)));
  // Explicit selections override automatic preferences. First-fleet members
  // lead each list, then both groups descend by level. Search spans ship types.
  const rows=(prepared||prepareReplacementCandidates(store,selection))
    .filter(row=>(!term||row.searchText.includes(term))&&(search.trim()||scope==='all'||!typeId||row.typeId===typeId))
    .map(row=>({...row,unavailable:row.unavailable||(used.has(row.familyKey)?'同舰已编入':null)}));
  return sortFirstFleet?rows.sort((a,b)=>Number(b.fleet===1)-Number(a.fleet===1)||b.level-a.level||a.id-b.id):rows;
}
function landBasesForApplication(bases,observed){
  const drafts=Array.isArray(bases)?bases:[],live=Array.isArray(observed)?observed:[];
  const result=drafts.filter(base=>base.modePlanned||base.slots?.some(slot=>slot.planned));
  for(const base of live){
    if(result.some(row=>row.areaId===base.areaId&&row.rid===base.rid))continue;
    if(base.slots?.some(slot=>Number.isSafeInteger(slot.itemId)&&slot.itemId>0))result.push(base);
  }
  return result.sort((a,b)=>a.rid-b.rid);
}
function changeSummary(store,slots,fleet,options){
  const before=(store.info.fleets?.[fleet-1]?.api_ship||[]).filter(id=>id>0),after=slots.filter(Boolean).map(s=>s.id);
  const incoming=after.filter(id=>!before.includes(id)).length,outgoing=before.filter(id=>!after.includes(id)).length;
  const reordered=after.some((id,i)=>before.includes(id)&&before.indexOf(id)!==i);
  const owners=new Map(),borrowed=new Set();let equipmentSlots=0;
  for(const s of Object.values(store.info.ships))for(const id of [...(s.api_slot||[]),s.api_slot_ex])if(id>0)owners.set(id,s.api_id);
  const effective=equivalentEquipment.equivalentEquipmentScheme(store,slots,fleet,options);
  for(const s of effective.ships){
    const old=store.info.ships[s.id];if(!old)continue;
    [...s.slots,s.ex].forEach((id,i)=>{
      const prev=i===s.slots.length?old.api_slot_ex:old.api_slot[i];
      if((id>0?id:-1)!==(prev>0?prev:-1))equipmentSlots++;
      if(id>0&&owners.has(id)&&owners.get(id)!==s.id)borrowed.add(id);
    });
  }
  return [incoming?`换入 ${incoming} 艘`:'',outgoing?`移出 ${outgoing} 艘`:'',reordered?'调整顺序':'',equipmentSlots?`调整 ${equipmentSlots} 槽装备`:'',borrowed.size?`借用 ${borrowed.size} 件`:''].filter(Boolean).join(' · ')||'与目标舰队一致';
}
const {equipmentOptions,prepareEquipmentOptions,searchEquipmentOptions}=require('../../application/models/equipment_options');

// Only user constraints belong to the full-search input. Automatic output is
// discarded by the planner anyway; sending it back would change the disk cache
// key after the first completion. A manually chosen flagship and a pinned
// escort promoted by the search have different position constraints.
function recommendationHolds(slots,{preservePositions=true,preserveFlagship=false}={}){
  return slots.map((s,i)=>{
    if(!s||!s.pin&&!Object.keys(s.keep||{}).length)return null;
    const keep={...s.keep},held=k=>Object.prototype.hasOwnProperty.call(keep,k);
    return {id:s.id,pin:!!s.pin,keep,slots:s.slots.map((id,k)=>held(k)?id:null),ex:held('ex')?s.ex:null,
      ...(!preservePositions?{holdPosition:!!(preserveFlagship&&i===0&&s.pin&&!s.automaticFlagship)}:{})};
  });
}
function merge(store,old,candidate,{preservePositions=true}={}){
  const proposed=candidate.ships.map(x=>({...entry(store,x.id),...clone(x),pin:false,keep:{}}));
  const held=old.filter(s=>s&&(s.pin||Object.keys(s.keep||{}).length));
  for(const s of held)if(!proposed.some(x=>x.id===s.id))throw Error('推荐没有保留手动指定的舰娘，当前编成未改变');
  const pending=proposed.filter(x=>!preservePositions||!held.some(s=>s.id===x.id)),out=Array(6).fill(null);
  old.forEach((s,i)=>{if(!held.includes(s))return;const next=proposed.find(x=>x.id===s.id);next.pin=s.pin;next.keep={...s.keep};if(s.preselected){next.preselected=true;next.preselectionComplete=true;}
    for(const k of Object.keys(s.keep)){if(k==='ex')next.ex=s.ex;else next.slots[k]=s.slots[k];}if(preservePositions)out[i]=next;});
  for(let i=0;i<6;i++)if(!out[i])out[i]=pending.shift()||null;
  if(!preservePositions&&out[0]?.pin&&(old[0]?.id!==out[0].id||old[0].automaticFlagship))
    out[0].automaticFlagship=true;
  // A held equipment instance has one owner; remove the planner's other use.
  const heldItems=new Map();held.forEach(s=>Object.keys(s.keep).forEach(k=>{const id=k==='ex'?s.ex:s.slots[k];if(id>0)heldItems.set(id,{id:s.id,k});}));
  out.filter(Boolean).forEach(s=>{s.slots=s.slots.map((id,k)=>heldItems.has(id)&&(heldItems.get(id).id!==s.id||String(heldItems.get(id).k)!==String(k))?-1:id);
    if(heldItems.has(s.ex)&&(heldItems.get(s.ex).id!==s.id||heldItems.get(s.ex).k!=='ex'))s.ex=-1;});
  return out.filter(Boolean).concat(Array(6-out.filter(Boolean).length).fill(null));
}
function withEquipment(slots,candidate){
  if(JSON.stringify(slots.filter(Boolean).map(s=>s.id))!==JSON.stringify(candidate.ships.map(s=>s.id)))
    throw Error('配装结果改变了舰娘或顺序，当前编成已保留');
  return slots.map(s=>s?{...s,slots:candidate.ships.find(row=>row.id===s.id).slots.slice(),ex:candidate.ships.find(row=>row.id===s.id).ex}:null);
}
function inspect(service,store,slots,settings){
  const {fleet,kind,area,target,phase,missionId}=settings,candidate=scheme(slots,fleet);
  const out={scheme:candidate,settingsKey:JSON.stringify(settings),valid:false,profile:null,route:null,metrics:null,expedition:null,error:''};
  const evaluate=(source,hypothetical=false)=>{
    if(!candidate.ships.length)throw Error('先选择要固定的舰娘，或一键补全');
    const planning=kind==='expedition'?expeditionPlanningStore(source,fleet):source;
    const plan=planning===store&&!hypothetical?service.preview('fleet',candidate):fleetPlan.createFleetPlanner(()=>planning).preview('fleet',candidate);
    out.plan=plan;out.valid=true;
    if(kind==='normal'){
      const routes=normalRoutes;
      out.route=routes.evaluateNormalRoute(source,{area,target,phase:phase||undefined,fleet,scheme:candidate});
      out.route.fixedArrivalCondition=routes.fixedArrivalCondition(out.route);
      out.profile=profileForRoute(area,out.route);
    }
    out.metrics=fleetMetrics.evaluateCandidate(source,plan);
    if(kind==='expedition')out.expedition=expeditions.evaluateExpedition(source,fleet,missionId,candidate);
    out.valid=true;out.planningOnly=hypothetical;
  };
  try{evaluate(store);}catch(e){
    out.error=e.message;
    const imported=slots.some(slot=>slot?.imported);
    const expeditionDraft=kind==='expedition'&&candidate.ships.length&&!out.plan;
    if(imported||expeditionDraft)try{
      // This copy is for analysis only. It does not make ships or equipment
      // available for execution; the UI keeps application disabled.
      const fleets=(store.info?.fleets||[]).map(row=>({...row,api_mission:[0,0,0]}));
      const hypothetical={...store,info:{...store.info,fleets,repairs:[]}};
      if(imported)evaluate(hypothetical,true);
      else{
        // Departed ships and their equipment remain a useful reference.
        // Check the exact instances without locks, then read live stats.
        fleetPlan.createFleetPlanner(()=>hypothetical).preview('fleet',candidate);
        out.expedition=expeditions.evaluateExpedition(store,fleet,missionId,candidate);
        out.expedition.draftOnly=true;
        if(out.expedition.support)out.expedition.support.draftOnly=true;
      }
    }catch(_){out.valid=false;}
  }
  return out;
}
// A manual replacement can change the required outfit without changing the
// selected journey. Drums are still undecided here; the fitter verifies them.
function refitRoute(store,slots,options,selected){
  if(!selected?.groupKey)return selected;
  const ships=slots.filter(Boolean).map(entry=>({
    stype:store.const.$ships[store.info.ships[entry.id]?.api_ship_id]?.api_stype,drumEquipped:null
  }));
  const fits=option=>normalRoutes.predicate(option.fleetRequirement,ships,{})!==false;
  if(fits(selected))return selected;
  const alternatives=options.filter(o=>o.groupKey===selected.groupKey&&o.phase===selected.phase&&fits(o));
  if(alternatives.length===1)return alternatives[0];
  // The 5-1 cruiser pair has both an ordinary and a fast+ fit. A manual
  // swap does not by itself authorize forcing engines into every ship.
  const ordinary=alternatives.filter(o=>!o.strategy);
  return ordinary.length===1?ordinary[0]:selected;
}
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
    if(guide.groupKey&&!routeOnly&&choice.row)option.groupWinner=true;
    if(quests?.length&&choice.row){
      const destination=option.adaptivePlan?.paths?.[0]?.at(-1)||option.nodes?.at(-1);
      const goal=require('../../recommendation/boss_victory').objective(quests,area,option.phase||phase,destination);
      option.questObjectiveKey=goal?.objectiveKey??null;
    }
    return option;
  });
}
function badges(report){
  const air=report.route?.airControl,assessment=air?.assessment?.superiority;
  let airText='制空待确认';
  if(assessment?.status==='belowAtStart')airText='制空值不足';
  else if(assessment?.status==='meetsAtStart')airText='出击前空优';
  else if(assessment?.status==='noEnemyAirPower')airText='敌制空为零';
  const los=report.route?.fixedArrivalCondition;
  return {air:airText,airBad:assessment?.status==='belowAtStart',los:los?.confirmedMeets?'索敌达标':'索敌待确认'};
}
const {mapOverview,routeEdgeProbabilities,selectedMapProfile,finalStageNotice,mapProgress,displayThreat,displayBossFlagship,draftRouteIssue,routeArrival,applicationWarning,routeSpeedSummary,fleetSummary}=require('../../application/models/normal_map');
const income=require('../../domain/expeditions/expedition_income').missionIncome;

module.exports={TYPES,entry,importFleet,scheme,resolved,roster,prepareReplacementCandidates,replacementCandidates,landBasesForApplication,changeSummary,equipmentOptions,prepareEquipmentOptions,searchEquipmentOptions,recommendationHolds,merge,withEquipment,projected,inspect,refitRoute,routeChoices,badges,income,mapOverview,selectedMapProfile,finalStageNotice,routeEdgeProbabilities,mapProgress,displayThreat,displayBossFlagship,fleetSummary,routeArrival,draftRouteIssue,routeSpeedSummary,applicationWarning};
