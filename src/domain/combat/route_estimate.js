'use strict';
const {ownedShipMaster}=require('../fleet/owned_ship_master');
const routeData=require('../../shared/route_data');
// Bounded reference scenarios for the current fleet and selected paths only.
// This is a relative battle comparison, NOT a measured victory/retreat rate.
const {isDeepStrictEqual}=require('node:util');
const {performance}=require('perf_hooks');
const {routeEncounters}=require('./combat_encounters');
const observedFormations=require('./encounter_distribution');
const {projectedHull}=require('./combat_projection');
const {rankThreats,nodeThreat,equipmentLookup,simulateNodeThreat,uniqueThreatCandidates}=require('./combat_threat');
const battle=require('./combat_battle');
const smoke=require('./smoke');
const smokePlanning=require('./smoke_planning');
const {snapshotMemo}=require('../fleet/equipment_planner');
const spotting=require('./day_spotting');
const carrierCI=require('./carrier_cutin');
const jets=require('./jet_aviation');
const landBase=require('./land_base');
const air=require('./combat_air_asw');
const {buildGroundAttack}=require('./combat_ground');
const {flags:groundFlags}=require('./installation_attack');
const {fromRatio}=require('./combat_balance');
const {SCREEN,COMPARISON,FINAL,EXTENDED}=require('./forecast_samples');
const routeAir=require('../routes/route_air');
const {routeAirReference,withLandBases,estimateRouteAir}=routeAir;
const fleetDefense=require('./fleet_air_defense');
const enemyDay=require('./enemy_air_combat');
const enemyPlanes=require('./enemy_land_air');
const modifiers=require('./land_base_target_modifiers');
const {advanceSupply,createSupplyTracker}=require('./route_supply');
const {advanceMorale}=require('./route_morale');
const LIMITS=Object.freeze({paths:8,battlesPerPath:16,samples:SCREEN,timeMs:50});
const SURFACE_FORMATION={単縦:1,複縦:.8,輪形:.7,梯形:.75,単横:.6,
  第一警戒航行序列:.8,第二警戒航行序列:1,第三警戒航行序列:.7,第四警戒航行序列:1.1};
const ASW_FORMATION={単縦:.6,複縦:.8,輪形:1.2,梯形:1.1,単横:1.3,
  第一警戒航行序列:1.3,第二警戒航行序列:1.1,第三警戒航行序列:1,第四警戒航行序列:.7};
function enemyFormation(formation,fleet,kind){
  const options=formation?.formation||[];if(!options.length)return undefined;
  if(kind==='nightBattle')return options[0];
  const hasSubs=fleet.some(ship=>ship.submarine);
  const strength=value=>Math.max(SURFACE_FORMATION[value]??0,hasSubs?(ASW_FORMATION[value]??0):0);
  return options.slice().sort((a,b)=>strength(b)-strength(a))[0];
}
function unknown(reason,threats,reasonCode){return {status:'unknown',reasons:[reason],threats,...reasonCode?{reasonCode}:{}};}
// Keep each node's reference scenarios paired across candidate fleets and
// routes. A different number of attacks at an earlier node must not silently
// replace every random draw at the Boss. This does not make a scenario count
// an observed probability, and combat within a node remains stochastic.
function nodeScenarioSeed(seed,sample,node){
  let hash=(0x4b414e43+sample*7919+(Number(seed)||0))>>>0;
  for(const char of String(node))hash=Math.imul(hash^char.charCodeAt(0),16777619)>>>0;
  return hash;
}
// Separate from attack, smoke and enemy draws. All fleets see the same roll;
// a live Saiun changes only T-disadvantage, not the favorable interval.
function engagementSampler(prepared,nodeId){
  if(prepared.hitModel!=='route'||prepared.combined||!['battle','asw'].includes(prepared.kind))return null;
  const stream=nodeId+':engagement',saiun=prepared.allies.some(ship=>ship.saiun);
  return (seed,sample)=>{
    const roll=battle.random(nodeScenarioSeed(seed,sample,stream))();
    if(roll<.45)return 1;
    if(roll<.75)return .8;
    if(roll<.9)return 1.2;
    return saiun?.8:.6;
  };
}
// Mixed encounters trade submarine suppression and evasion against surface
// damage. Compare a small, independently seeded set instead of assuming one
// formation for every fleet. Counts are an internal decision aid, not odds.
function chooseMixedFormation(prep,{fuel=1,fuelByShip,ammo=1,nodeId='',target=false,withFormation,reservedFormation}={}){
  if(prep.kind!=='battle'||prep.combined||prep.allies.length<4||prep.special||
    !prep.foes.some(e=>e.submarine)||!prep.foes.some(e=>!e.submarine))return prep;
  const candidates=['doubleLine','lineAbreast','lineAhead'].filter(f=>f!==reservedFormation).map(formation=>{
    const candidate=withFormation?withFormation(formation):{...prep,ownFormation:formation};
    const plan=battle.scenarioPlan(candidate),engagement=engagementSampler(candidate,nodeId);
    let score=0;
    for(let i=0;i<32;i++){
      // Keep formation selection stable across assessment seeds and reserve
      // those seeds for the subsequent, independent route scenarios.
      const seed=0x72a5;
      const result=battle.runScenario(candidate,battle.random(nodeScenarioSeed(seed,i,nodeId)),
        {plan,ammo,fuel,fuelByShip,engagement:engagement?.(seed,i),conditions:candidate.allies.map(ship=>ship.condition),landBaseState:{counts:{}}});
      if(result.status!=='estimated')return {candidate,score:Infinity};
      score+=target?(result.enemyHp[0]>0?1:0)+.5*(1-result.enemyLost)+.15*(result.severe?1:0):
        (result.severe?1:0)+.3*result.ownLost+.05*(1-result.enemyLost);
    }
    return {candidate,score};
  });
  candidates.sort((a,b)=>a.score-b.score);
  return Number.isFinite(candidates[0].score)?candidates[0].candidate:prep;
}
function laterBattleExists(path,pathStep,nodes){return path.slice(pathStep+1).some(id=>nodes.has(id));}
// https://wikiwiki.jp/kancolle/陣形 — four ships may use double line, five
// are required for circular. Smaller fleets receive automatic line ahead.
function airFormation(count){return count>=5?'diamond':count===4?'doubleLine':undefined;}
function formationReading(step){
  return step.prep.allies.length>=4?{ownFormation:step.prep.ownFormation,...(step.smoke?{smoke:step.smoke}:{})}:{};
}
// Only the fixed B/D -> N exits on 1-6 have this verified exception. Never
// infer it just because a simulated path happens to end after a battle.
function transportExit(map,path){
  if(map.area!=='1-6'||path.at(-1)!=='N'||map.nodes.N?.kind!=='resources')return null;
  const from=path.at(-2),rules=routeData.getRoute(map.area);
  return rules.terminalNodes.includes('N')&&rules.fixedEdges?.[from]==='N'?from:null;
}
// Compute both sets of conditional rolls once. The sampled formation, jet
// strike and land-base waves decide which set (if any) is used in battle.
function dayOptions(store,targets,losses,context,departure,warning){
  return targets.map((target,i)=>{
    const carrier=[7,11,18].includes(Number(target.master.api_stype));
    if(carrier&&!departure||!carrier&&!spotting.supportsShipType(target.master.api_stype))return null;
    const alive=(slot,item)=>{
      const count=losses[i]?.slots?.[slot];
      if(!departure)return Array.isArray(count)?(count[0]+count[1])/2>=1:(count??target.master.api_maxeq?.[slot])>0;
      if(Array.isArray(count))return Math.round((count[0]+count[1])/2)>0;
      if(Number.isInteger(count))return count>0;
      // A missing fighter or recon trace can still use the departure count.
      // Proportional loss alone cannot empty a positive fighter slot.
      if(![6,10,56].includes(item.type))return false;
      const planes=departure?.slots?.find(s=>s.shipId===target.id&&s.slot===slot)?.planes;
      if(planes)return planes[1]>0;
      const observed=target.before.slots[slot]===item.id?target.ship.api_onslot?.[slot]:null;
      return (observed??target.master.api_maxeq?.[slot])>0;
    };
    let reading;
    if(carrier)reading=carrierCI.liveReading(context,target,i===0,alive);
    else if(target.items.some(item=>{
      if(![10,11].includes(item.type))return false;
      const slot=target.after.slots.indexOf(item.id);return slot>=0&&alive(slot,item);
    }))reading=spotting.read(target,store,i===0,context);
    if(!reading?.attacks.length)return null;
    if(reading.ci.reason){warning?.(`${carrier?'战爆联合':'弹着'}未计入：${reading.ci.reason}`);return null;}
    const modes=state=>reading.attacks.map((mode,k)=>({...mode,chance:reading.ci.rates[state].rows[k].chance}))
      .filter(mode=>Number.isFinite(mode.chance));
    return {superiority:modes('superiority'),supremacy:modes('supremacy')};
  });
}
// Legacy single-state gun spotting for callers without a sampled formation.
function spottingAtNode(store,targets,losses,step,context){
  const power=step?.before&&Number.isFinite(step.before.min)&&Number.isFinite(step.before.max)?(step.before.min+step.before.max)/2:null;
  const state=power!==null&&step.required?(power>=step.required.supremacy?'supremacy':power>=step.required.superiority?'superiority':null):null;
  if(!state)return null;
  return dayOptions(store,targets,losses,context).map(row=>row?.[state]??null);
}
function friendlyNightContact(contact,step,{openingNight=false}={}){
  if(!contact?.candidates?.length)return null;
  if(openingNight)return {states:['openingNight'],own:contact,enemy:{candidates:[]}};
  const min=step?.before?.min,max=step?.before?.max,required=step?.required;
  if(!Number.isFinite(min)||!Number.isFinite(max)||min<0||max<min||
    !Number.isFinite(required?.superiority)||!Number.isFinite(required?.supremacy)||required.superiority<=0)return null;
  let state;
  if(min>=required.supremacy)state='supremacy';
  else if(min>=required.superiority)state='superiority';
  else{
    // Required supremacy is exactly three times enemy air power (except the
    // zero-enemy sentinel). Both ends must remain in the disadvantage band:
    // a range crossing parity or loss cannot establish night-contact eligibility.
    const high=step.enemyAirPowerRange?.max??(required.supremacy===1?0:required.supremacy/3);
    const low=step.enemyAirPowerRange?.min??high;
    if(!Number.isFinite(low)||!Number.isFinite(high)||low<=0||high<low||
      min*3<=high||max*3>2*low)return null;
    state='disadvantage';
  }
  return {states:[state],own:contact,enemy:{candidates:[]}};
}
// A reference scenario can use midpoint aircraft counts when attrition is
// unresolved, just as the opening-air model does. Keep known empty slots at
// zero and never invent a capacity. This does not assert a loss probability.
function groundReferenceSlots(store,entry,loss){
  const slots={...(loss?.status==='estimated'?loss.slots:{})};
  const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
  let assumed=false;
  for(let slot=0;slot<(entry.slots||[]).length;slot++){
    const item=store.info.equips?.[entry.slots[slot]],equip=store.const.$equips?.[item?.api_slotitem_id];
    const type=Number(equip?.api_type?.[2]);
    if(![6,7,8,9,10,11,25,26,41,45,56,57,58,59].includes(type)||
      ![7,8,11,45,57,58].includes(type)&&!groundFlags(equip).length)continue;
    // prepareFor retains confirmed empty departure slots even when the
    // node's interception estimate is unavailable. No other count is trusted.
    if(loss?.slots?.[slot]===0){slots[slot]=0;continue;}
    const capacity=master?.api_maxeq?.[slot],value=slots[slot];
    if(!Number.isInteger(capacity)||capacity<0)continue;
    if(value===undefined&&capacity>0){slots[slot]=Math.round(capacity/2);assumed=true;}
    else if(Array.isArray(value)&&value.length===2&&value.every(Number.isInteger)&&value[0]===0&&value[1]>0&&value[1]<=capacity){
      slots[slot]=Math.round(value[1]/2);assumed=true;
    }
  }
  return {slots,assumed};
}
// Check every documented alternative without simulating a cross-product. A
// weak static score cannot prove an alternative harmless when an attack is
// unknown. The caller supplies one preparation per actual formation and path.
function preflightAlternatives(nodes,prepare,checkTime=()=>false){
  for(const node of nodes)for(const formation of node.formations){
    if(checkTime())return {status:'unknown',reasonCode:'timeBudgetExceeded',reason:'战力计算超过时间预算'};
    const result=prepare(node,formation);
    if(result.reason)return {status:'unknown',reason:`${node.id} 点：${result.reason}`,
      ...(result.reasonCode?{reasonCode:result.reasonCode}:{})};
  }
  return {status:'known'};
}
function refineThreats(fleet,evidence,store,scheme,base,{now,start}){
  // Short per-node scenarios are restricted to a single selected journey;
  // otherwise retain the cross-branch reference rather than hide a branch.
  if(evidence.status!=='known'||evidence.paths.length!==1||evidence.nodes.length>8)return base;
  const readings=[];
  for(const node of evidence.nodes){
    if(now()-start>LIMITS.timeMs)return base;
    readings.push({target:node.target,...simulateNodeThreat(fleet,node,{store,scheme,samples:8,maxFormations:3})});
  }
  const select=(target,fallback)=>{
    const rows=readings.filter(row=>!!row.target===target);
    if(!rows.length)return fallback;
    if(rows.some(row=>row.unresolvedCritical))return {...fallback,status:'partial',
      warnings:[...new Set([...(fallback?.warnings||[]),'部分关键攻击资料待确认'])]};
    const ranked=rows.filter(row=>row.enemy&&Number.isFinite(row.score)).sort((a,b)=>b.score-a.score);
    if(!ranked.length)return fallback;
    const close=ranked.length>1&&ranked[0].score-ranked[1].score<.05;
    const candidates=uniqueThreatCandidates(ranked.flatMap(row=>row.candidates||[]),2);
    return {...(fallback?.mechanismEvidence?{mechanismEvidence:fallback.mechanismEvidence}:{}),status:'partial',enemies:candidates.length?candidates:[ranked[0].enemy],warnings:[...new Set([
      ...ranked[0].warnings,...(close?['参考场景中多个节点威胁接近']:[])])]};
  };
  return {...base,target:select(true,base.target),enroute:select(false,base.enroute)};
}
// A weighted assessment combines complete per-path scenario populations. The
// displayed node table and integer scenario counts remain an explicitly named
// conservative branch; weighted fractions are never presented as sample counts.
function combineBranches(readings){
  if(!readings.length||readings.some(row=>!Number.isFinite(row.probability)||row.probability<=0||
    row.result?.status!=='estimated'||!Number.isFinite(row.result.balance?.ratio)))return null;
  const total=readings.reduce((sum,row)=>sum+row.probability,0);
  if(total<=0||total>1+1e-8)return null;
  const weighted=readings.map(row=>({...row,weight:row.probability/total}));
  // Undo fromRatio's regularization before combining objective progress.
  const progress=weighted.reduce((sum,{weight,result})=>sum+weight*
    Math.max(0,Math.min(1,(1.05*result.balance.ratio-.05)/(1+result.balance.ratio))),0);
  const balance=fromRatio((progress+.05)/(1-progress+.05));
  const conservative=weighted.slice().sort((a,b)=>a.result.balance.ratio-b.result.balance.ratio)[0].result;
  const uncertain=weighted.some(row=>row.result.uncertain);
  const summary=weighted.map(({weight,probability,result})=>({path:result.path,weight,probability,
    balance:result.balance,journeys:result.diagnostics.journeys,target:result.diagnostics.target,
    nodes:(result.diagnostics.nodes||[]).map(({id,kind,visits,severe,sVictories,zeroSunk})=>({id,kind,visits,severe,
      ...(zeroSunk!=null?{sVictories,zeroSunk}:{})})),
    formations:(result.diagnostics.nodes||[]).filter(node=>node.ownFormation)
      .map(({id,ownFormation,smoke})=>({id,ownFormation,...(smoke?{smoke}:{})}))}));
  return {...conservative,balance,uncertain,...(weighted.some(row=>row.result.refinementTimedOut)?{refinementTimedOut:true}:{}),
    reasons:[...new Set([...weighted.flatMap(row=>row.result.reasons||[]),
    '总评价在所选分支内按参考概率加权；逐点明细为综合较不利分支的参考场景'])],
    diagnostics:{...conservative.diagnostics,representativePath:conservative.path,branches:summary}};
}
const progressBalance=p=>fromRatio((p+.05)/(1-p+.05));
function splitUncertain(batches,mean){
  const rank=progressBalance(mean).rank;
  return batches.some(batch=>progressBalance(batch.progress/batch.count).rank!==rank);
}
// A split can agree by chance near a tier boundary. Check a two-standard-error
// band around the model's mean progress as well as the split and boss coverage.
function needsMoreSamples(batches,sum,squares,count,target){
  const mean=sum/count,margin=2*Math.sqrt(Math.max(0,squares/count-mean*mean)/(count-1));
  return splitUncertain(batches,mean)||progressBalance(Math.max(0,mean-margin)).rank!==progressBalance(Math.min(1,mean+margin)).rank||
    !!(target&&target.visits>0&&target.visits<64);
}
// A seed series belongs to one immutable fleet, route and dispatch. Share only
// preparations, never observations or the state of an individual departure.
function evaluateRouteSeeds(store,scheme,profile,options,seeds,{includeThreats=true,prefix}={}){
  const series={runs:new Map(),includeThreats,prefix};
  return seeds.map(seed=>evaluateRoute(store,scheme,profile,{...options,seed,checkpoints:undefined},series));
}
function branchChances(profile,route){
  if(!route||!(profile.routePaths?.length>1)||profile.routePaths.length>LIMITS.paths)return null;
  const plans=require('../routes/route_plans');
  return profile.routePaths.map(path=>plans.planningPath(route,path.nodes,{allowTentative:false,includeLosRequirements:false}).chance?.probability);
}
// Native comparisons can supply a private token for one immutable report in
// one batch. Compare the actual encounter inputs (including preview omissions
// and cross-check flags), not just the destination or a joined path string.
// The optional node cache is narrower still: it never owns a departure,
// smoke choice, prefix, observation or scenario outcome.
const reportInputs=Symbol('routeReportInputs');
function sharedInputs(token,store,scheme,profile,route,airPower){
  const key=[profile.area,profile.phase,route?.phase,profile.encounterStage,profile.status,
    profile.incomplete,profile.truncated,profile.targetNodes?.slice(),
    profile.routePaths?.map(path=>[path.nodes?.slice(),path.uncertain]),
    profile.mapPreview?.nodes?.map(node=>[node.id,node.compositionUncertain])];
  // The native batch owns an immutable snapshot. Also guard against a reused
  // draft or edited departure (including HP, morale and observed plane counts).
  const incremental=token.incremental===true;
  if(incremental){
    const equipment=new Set();
    const hulls=scheme?.ships?.map(entry=>{
      const ship=store.info.ships[entry?.id];
      for(const id of [...(ship?.api_slot||[]),ship?.api_slot_ex,...(entry?.slots||[]),entry?.ex])if(id>0)equipment.add(id);
      return [ship,store.const.$ships?.[ship?.api_ship_id]];
    });
    key.push(scheme,hulls,Array.from(equipment,id=>{
      const item=store.info.equips?.[id];return [item,store.const.$equips?.[item?.api_slotitem_id]];
    }),store.info.basic?.api_level,store.info.maps?.[Number(profile.area?.replace('-',''))],jets.steelAvailable(store),airPower);
  }
  const prior=token[reportInputs];
  if(prior&&prior.store===store&&prior.scheme===scheme&&prior.route===route&&isDeepStrictEqual(prior.key,key))return prior;
  return token[reportInputs]={store,scheme,route,key:incremental?structuredClone(key):key,
    branches:new Map(),enemyAir:new Map(),formations:new WeakMap(),nodeCache:incremental?new WeakMap():null};
}
// A node object belongs to one checked branch (including predecessor, target,
// encounter pool and rank). Formation selection also uses the exact remaining
// supply, including fuel by ship, not merely an average across the fleet.
// Compare the actual local readings, not a target list, wave count, or scalar
// air power. Upstream waves can change either round, including jet attrition.
function stageNode(cache,node,reference,airEstimate,base,supply){
  const path=airEstimate.paths?.[0];
  const key=[base,supply,reference.status,reference.nodes.find(row=>row.id===node.id),
    airEstimate.status,airEstimate.reason,path?.status,path?.reason,path?.steps?.filter(row=>row.node===node.id)];
  const entries=cache.get(node)??[];
  const hit=entries.find(entry=>isDeepStrictEqual(entry.key,key));
  if(hit)return {entry:hit,base};
  return {entry:{key,assumptions:new Set(),warnings:new Set()},base};
}
// Never expose the cached wave payload. Every variant in this dispatch uses
// the same newly resolved base, just as in prepareFor; plans contain no waves.
function bindNode(step,base){
  const bind=row=>({...row,prep:{...row.prep,landBase:{...row.prep.landBase,...base}}});
  return {...bind(step),alternatives:step.alternatives.map(bind)};
}
function evaluateRoute(store,scheme,profile,options={},series){
  const forecast=plan=>{
    if(plan?.status==='unknown')return plan;
    const result=evaluateScenarios(store,scheme,profile,options,series,plan);
    return plan?.refinementTimedOut?{...result,refinementTimedOut:true}:result;
  };
  if(series?.planned!==undefined)return forecast(series.planned);
  if(series)series.planned=null;
  if(series?.shared&&series.includeThreats===false&&profile?.selectedPathsVerified&&!profile.referenceOnly)
    series[reportInputs]=sharedInputs(series.shared,store,scheme,profile,options.route,options.airPower);
  const equipped=id=>id>0&&smoke.isSmoke(store.const?.$equips?.[store.info?.equips?.[id]?.api_slotitem_id]);
  if(!profile?.selectedPathsVerified||profile.referenceOnly||!(scheme?.ships?.length>=4)||scheme.ships.length>6||
    !scheme.ships.some(entry=>entry?.slots?.some(equipped)||equipped(entry?.ex))||
    scheme.ships.some(entry=>!store.info.ships[entry?.id]||!Array.isArray(entry.slots)))
    return evaluateScenarios(store,scheme,profile,options,series);
  const {route,airPower,landBases,now,timeBudgetMs}=options;
  const shared=series?.[reportInputs];
  const projected=shared?.projected??scheme.ships.map(e=>require('../fleet/fleet_metrics').projectShip(store,e.id,{slots:e.slots,ex:e.ex}));
  const reading=shared?.smoke??smoke.profile(store,projected);
  if(shared){shared.projected=projected;shared.smoke=reading;}
  if(!reading?.rate)return evaluateScenarios(store,scheme,profile,options,series);
  // Choose once over the complete set of feasible paths, not separately for
  // each still-unknown exit. Allow only one designated node per departure.
  const chances=branchChances(profile,route);
  const key=JSON.stringify([profile.area,profile.phase,route?.phase,profile.encounterStage,profile.targetNodes,profile.routePaths,chances,scheme,airPower,landBases]);
  const pilots=snapshotMemo(store,'smokePilot',key,()=>({}));
  // Keep preparations local to one arm. The independent review can reuse its
  // own pilot's setup, never the observations, checkpoints or worker prefix.
  const arms=new Map();
  const plan=pilots.decision||smokePlanning.choose(profile.area,(node,samples,seed)=>{
    if(!arms.has(node))arms.set(node,{runs:new Map(),includeThreats:false,[reportInputs]:shared});
    return evaluateScenarios(store,scheme,profile,{route,airPower,landBases,now,timeBudgetMs,samples,seed},
      arms.get(node),{node,reading,chances,pilot:true});
  });
  if(plan.status!=='unknown'&&!plan.refinementTimedOut)pilots.decision=plan;
  const planned=plan.status==='unknown'?plan:{...plan,reading,chances};
  if(series)series.planned=planned;
  return forecast(planned);
}
function evaluateScenarios(store,scheme,profile,{route,airPower,landBases,now=()=>performance.now(),seed=0,samples=LIMITS.samples,adaptive=false,checkpoints,objectiveEnemyIds,objectiveEnemyGroups,recordNodeVictories=false,timeBudgetMs,_singleBranch=false}={},series,planned,branchIndex=-1){
  if(!scheme?.ships?.length||scheme.ships.length>6)return unknown('舰队资料不足');
  if(!profile||profile.referenceOnly||!profile.selectedPathsVerified)return unknown('所选路线尚未核对');
  if(!Number.isInteger(samples)||samples<LIMITS.samples||samples>EXTENDED||samples%2)return unknown('参考场景数量无效');
  if(!_singleBranch&&route&&profile.routePaths?.length>1&&profile.routePaths.length<=LIMITS.paths){
    const chances=planned?.chances??branchChances(profile,route);
    if(chances.every(value=>Number.isFinite(value)&&value>0)&&chances.reduce((a,b)=>a+b,0)<=1+1e-8){
      const rows=[];
      for(let i=0;i<profile.routePaths.length;i++){
        const result=evaluateScenarios(store,scheme,{...profile,routePaths:[profile.routePaths[i]]},
          {route,airPower,landBases,now,seed,samples,adaptive,checkpoints,objectiveEnemyIds,objectiveEnemyGroups,recordNodeVictories,timeBudgetMs,_singleBranch:true},series,planned,i);
        if(result.status!=='estimated')return result;
        rows.push({probability:chances[i],result});
      }
      const combined=combineBranches(rows);if(combined)return combined;
    }
  }
  const branch=_singleBranch?profile.routePaths[0]:profile;
  if(series?.runs.has(branch)){
    const context=series.runs.get(branch);
    return simulatePrepared(planned?.pilot?{...context,samples,reviewAsw:true,
      timeMs:context.timeMs*samples/context.samples}:context,seed,now());
  }
  const encounterStage=profile.encounterStage&&profile.encounterStage!=='unknown'?profile.encounterStage:
    require('./encounter_stage').encounterStage(store,profile.area,route?.phase);
  // The complete ordered path set was checked before recursion. Keep each
  // weighted branch separate from the whole-profile conservative reading.
  const start=now(),shared=series?.[reportInputs],prior=shared?.branches.get(branchIndex);
  const evidence=prior?.evidence??routeEncounters({...profile,encounterStage});
  if(evidence.status==='unknown')return unknown(evidence.reasons?.join('；')||'路线敌情待确认');
  const hasMixed=prior?.hasMixed??evidence.nodes.some(node=>node.formations.some(formation=>{
    const enemies=formation.ships.concat(formation.escort);
    return enemies.some(enemy=>enemy.kind==='submarine')&&enemies.some(enemy=>enemy.kind!=='submarine');
  }));
  // Mixed-node formation comparisons add bounded scenarios. Give their
  // background forecast the same budget already used for land-base waves.
  const defaultBudget=hasMixed||landBases?.some(base=>base.targets?.some(Boolean))?200:LIMITS.timeMs;
  const budget=Math.max(defaultBudget,Number.isFinite(timeBudgetMs)?timeBudgetMs:0);
  const timeMs=budget*Math.min(samples/LIMITS.samples,8);
  const fleet=shared?.fleet??scheme.ships.map(entry=>projectedHull(store,entry));
  if(fleet.some(ship=>ship.status!=='known'))return unknown('舰娘战斗资料不足');
  const ranked=prior?.ranked??new Map();
  let threats=prior?.threats??rankThreats(fleet,evidence,{equipmentMasters:store.const.$equips,rankedNodes:ranked});
  if(evidence.status!=='known')return unknown(evidence.reasons?.join('；')||'敌编成资料待确认',threats);
  if(evidence.paths.length>LIMITS.paths)return unknown('可达分支超过计算预算',threats);
  // Victory comparisons use the same ranked formations and preflight checks,
  // but don't need the extra short battles for the threat cards.
  if(series?.includeThreats!==false)threats=refineThreats(fleet,evidence,store,scheme,threats,{now,start});
  const nodes=prior?.nodes??new Map(evidence.nodes.map(node=>[node.id,node]));
  if(ranked.size<evidence.nodes.length){
    const lookup=equipmentLookup(store.const.$equips),cache=new Map();
    for(const node of evidence.nodes)if(!ranked.has(node.id))ranked.set(node.id,nodeThreat(node,fleet,lookup,cache));
  }
  const candidates=evidence.paths.map((path,index)=>({index,path,
    nodes:path.nodes.map(id=>nodes.get(id)).filter(Boolean)}));
  if(candidates.some(path=>path.nodes.length>LIMITS.battlesPerPath))return unknown('战斗节点超过计算预算',threats);
  if(!candidates.some(path=>path.nodes.length))return unknown('所选路线没有可比较的战斗',threats);
  // Pick one conservative branch using per-formation threat. This avoids a
  // cross-product of paths and enemy variants, without inventing frequencies.
  const pathScore=path=>path.nodes.reduce((sum,node)=>{
    const value=ranked.get(node.id)?.score;
    // An unranked branch is not evidence of a safer branch; inspect it first.
    return sum+(Number.isFinite(value)?value:1000000);
  },0);
  candidates.sort((a,b)=>pathScore(b)-pathScore(a)||a.index-b.index);
  const chosen=candidates[0],reference=withLandBases(store,routeAirReference(route||{},profile.area,{...profile,encounterStage}),landBases,profile.area);
  const metrics=require('../fleet/fleet_metrics');
  const projected=shared?.projected??scheme.ships.map(entry=>metrics.projectShip(store,entry.id,{slots:entry.slots,ex:entry.ex}));
  const hasJets=shared?.hasJets??projected.some(target=>target.items.some(item=>jets.isJet(item.type)));
  // Some direct forecast callers do not supply a fleet report. Derive the
  // same instance counts rather than inventing a full carrier load.
  const departure=airPower??shared?.derivedAir??(hasJets||fleet.some(ship=>ship.armedCarrier)?metrics.airPower(store,projected):null);
  if(shared&&airPower==null)shared.derivedAir=departure;
  const airEstimate=estimateRouteAir(departure,reference);
  const map=routeData.getEncounter(profile.area);
  const special=shared?.special??battle.deriveFleetSpecial(store,scheme.ships);
  const specialReady=special.status!=='unknown'&&special.available===true;
  // On the 5-5 Boss journey the first surface battle is not the objective.
  // Keep the once-per-sortie salvo for S, including on the two-night route.
  const reserveSalvo=profile.area==='5-5'&&chosen.path.nodes.at(-1)==='S'&&profile.targetNodes?.includes('S');
  const nightContact=shared?.nightContact??require('./practice_night_contact').friendly(store,scheme);
  let observation=shared?.observation;
  if(!observation){
    observation=carrierCI.createContext(store,projected,profile,{airReference:reference,airEstimate});
    // Keep only fleet terms. The closure over this plan's aircraft state
    // must not survive: each node below supplies its own air reading.
    observation.route=()=>null;
  }
  if(shared){
    if(!prior)shared.branches.set(branchIndex,{evidence,hasMixed,ranked,threats,nodes});
    if(!shared.fleet)Object.assign(shared,{fleet,projected,hasJets,special,nightContact,observation});
  }
  const enemyAirCache=shared?.enemyAir??new Map(),nodeInputs=new Map(),preparations=new Map(),assumptions=new Set();
  // Weighted branches have already been split. Ambiguous paths or repeated
  // visits cannot be keyed by node identity, so retain ordinary preparation.
  const cache=series?.shared?.incremental===true&&candidates.length===1&&
    new Set(chosen.nodes).size===chosen.nodes.length?shared?.nodeCache:null;
  const staged=cache?new Map():null;
  function baseFor(node){
    const enemyReference=reference.nodes.find(row=>row.id===node.id);
    return landBase.prepare(store,landBases,{area:profile.area,nodeId:node.id,nodeKind:node.kind,
      enemyAirPower:enemyReference?.enemyAirPower??enemyReference?.upperBound});
  }
  let landEnemyIndex=shared?.landEnemyIndex;
  // Enemy alternatives at the same node use the same friendly aircraft
  // estimates. Formation comparisons must still get their own AA defense.
  const defenses=new Map();
  function defenseFor(node,pathIndex,formation){
    const key=`${pathIndex}:${node.id}:${formation}`;
    if(!defenses.has(key)){
      const steps=[1,...(node.kind==='aerialCombat'?[2]:[])].map(round=>
        airEstimate?.paths?.[pathIndex]?.steps?.find(row=>row.node===node.id&&row.round===round));
      defenses.set(key,fleetDefense.prepare(store,projected,formation,steps));
    }
    return defenses.get(key);
  }
  // The same enemy aircraft data occurs in many formations and branches.
  // Reuse its pure reading while retaining per-path friendly plane losses.
  const enemyAirFor=(node,enemy)=>{
    const key=`${node.kind}:${enemy.apiId}`;
    if(!enemyAirCache.has(key))enemyAirCache.set(key,air.deriveEnemyAir(store,enemy,{nodeKind:node.kind}));
    return enemyAirCache.get(key);
  };
  // Key pristine enemy aircraft by the exact main/escort formation, not
  // by node or pattern number. Wave losses are computed on private copies.
  function initialSlots(formation){
    const cached=shared?.formations.get(formation);
    if(cached)return cached.slots;
    if(!landEnemyIndex){
      landEnemyIndex=enemyPlanes.equipmentIndex(store);
      if(shared)shared.landEnemyIndex=landEnemyIndex;
    }
    const slots=enemyPlanes.formationSlots({enemyShips:formation.ships,escortFleet:{enemyShips:formation.escort}},landEnemyIndex);
    shared?.formations.set(formation,{slots});
    return slots;
  }
  const prepareFor=(node,formation,pathIndex,preflightAssumptions=assumptions)=>{
    let byFormation=preparations.get(`${pathIndex}:${node.id}`);
    if(!byFormation){byFormation=new Map();preparations.set(`${pathIndex}:${node.id}`,byFormation);}
    if(byFormation.has(formation))return byFormation.get(formation);
    const fail=(reason,reasonCode)=>{const result={reason,reasonCode};byFormation.set(formation,result);return result;};
    const key=`${pathIndex}:${node.id}`;let inputs=nodeInputs.get(key);
    if(!inputs){
      const pathAir=airEstimate?.paths?.[pathIndex],step=pathAir?.steps?.find(row=>row.node===node.id&&row.round===1);
      const warn=reason=>preflightAssumptions.add(`${node.id} 点：${reason}`);
      const losses=scheme.ships.map(entry=>air.aircraftAfterNode(reference,airEstimate,
        {pathIndex,nodeId:node.id,shipId:entry.id}));
      // Missing interception data cannot restore a known empty departure slot.
      for(const slot of departure?.slots||[])if(slot.planes?.[1]===0){
        const i=projected.findIndex(t=>t.id===slot.shipId);
        if(i>=0)losses[i].slots[slot.slot]=0;
      }
      const jetStage=step?.jetAssault;
      const jetLossUnknown=jetStage?.attacks?.length&&reference.nodes.find(row=>row.id===node.id)?.antiAir?.status!=='known';
      if(hasJets&&(!step||jetLossUnknown)&&jets.applicable(node))warn(`${pathAir?.reason||airEstimate.reason||'喷式强袭资料不足'}，未计喷式强袭伤害`);
      const ownJet=jetLossUnknown?null:air.routeJetAttacks(projected,jetStage,warn);
      const ownAir=scheme.ships.map((entry,i)=>air.deriveFriendlyAir(store,entry,
        {slotRemaining:losses[i].slots,nodeKind:node.kind,jetStageKnown:!!jetStage,
          aviationAsw:fleet[i].asw?.mode==='air'}));
      const secondLosses=node.kind==='aerialCombat'?scheme.ships.map(entry=>air.aircraftAfterNode(reference,airEstimate,
        {pathIndex,nodeId:node.id,round:2,shipId:entry.id})):null;
      // With missing second-round attrition, reuse the first round explicitly;
      // do not treat a guessed zero-to-full range as a second observation.
      const ownAirSecond=secondLosses?.every(loss=>loss.status==='estimated')?scheme.ships.map((entry,i)=>
        air.deriveFriendlyAir(store,entry,{slotRemaining:secondLosses[i].slots,nodeKind:node.kind,jetStageKnown:!!jetStage})):undefined;
      const includeNight=node.kind==='battle'&&Array.isArray(map.bossNodes)&&map.bossNodes.includes(node.id);
      // Loss bounds are not a 50/50 draw. Resolve the night recipe from the
      // same reference aircraft counts as day combat, including empty slots.
      const ownNight=includeNight||node.kind==='nightBattle'?scheme.ships.map((entry,i)=>{
        const remaining={};
        if([7,11,18].includes(fleet[i].stype))for(const [k,range] of Object.entries(losses[i].slots))
          remaining[k]=Array.isArray(range)?Math.round((range[0]+range[1])/2):range;
        return battle.deriveOwnNight(store,entry,{flagship:i===0,slotRemaining:remaining});
      }):undefined;
      if(node.kind==='battle'&&fleet.some((ship,i)=>[7,11,18].includes(ship.stype)&&ship.armedCarrier&&losses[i].status!=='estimated'))
        warn('空母残机或制空资料不足，未计战爆联合');
      const ownDay=node.kind==='battle'&&step?dayOptions(store,projected,losses,observation,departure,warn):null;
      inputs={losses,ownAir,ownAirSecond,ownJet,includeNight,ownNight,ownDay,step,groundCache:new Map()};nodeInputs.set(key,inputs);
    }
    const {losses,ownAir,ownAirSecond,ownJet,includeNight,ownNight,ownDay,step,groundCache}=inputs;
    if(ownAir.some(reading=>reading.status==='unknown')||ownAirSecond?.some(reading=>reading.status==='unknown'))return fail('己方航空装备资料不足');
    if(ownNight?.some(reading=>reading.status==='unknown'))return fail('夜战攻击资料不足');
    const allEnemies=formation.ships.concat(formation.escort),enemyAir=allEnemies.map(enemy=>enemyAirFor(node,enemy));
    const launchingEnemyAir=formation.escort.length?enemyAir.slice(0,formation.ships.length):enemyAir;
    if(launchingEnemyAir.some(reading=>reading.unresolvedAttack))return fail('敌方攻击机资料不足');
    if(launchingEnemyAir.some((reading,i)=>reading.status==='unknown'&&(allEnemies[i].aircraft?.max||0)>0))
      return fail('敌方航空装备资料不足');
    const ground=node.kind!=='aerialRaid'&&allEnemies.some(enemy=>enemy.kind==='installation')?scheme.ships.map((entry,i)=>{
      // Use a labelled midpoint reference if a relevant aircraft might have
      // been depleted; otherwise preserve the actual known range or zero.
      const {slots,assumed}=groundReferenceSlots(store,entry,losses[i]);
      if(assumed)preflightAssumptions.add(`${node.id} 点：假设对地飞机按损耗范围中间架数参考，实际可能被打空`);
      return allEnemies.map(enemy=>{
        if(enemy.kind!=='installation')return null;
        const cacheKey=`${i}:${enemy.apiId}`;
        if(!groundCache.has(cacheKey))groundCache.set(cacheKey,buildGroundAttack(store,entry,enemy,
          {slotRemaining:slots,nightCarrier:ownNight?.[i]}));
        return groundCache.get(cacheKey);
      });
    }):undefined;
    const combined=formation.escort.length>0;
    const ownSpotting=combined?spottingAtNode(store,projected,losses,step,observation):null;
    const prep=battle.prepareBattle(fleet,formation.ships,{kind:node.kind,area:profile.area,nodeId:node.id,projected,
      escort:formation.escort,enemyFormation:enemyFormation(formation,fleet,node.kind),ownAir,ownAirSecond,enemyAir,ownNight,ownSpotting,hitModel:'route',includeNight,ground,
      ...(['aerialRaid','aerialCombat'].includes(node.kind)?{ownFormation:airFormation(fleet.length)}:
        specialReady&&(!reserveSalvo||node.id==='S')&&!ground&&['battle','nightBattle'].includes(node.kind)&&allEnemies.some(e=>e.kind==='surface')?
          {special,ownFormation:special.formation}:{})});
    if(!combined&&ownJet&&allEnemies.some(e=>e.kind!=='submarine'))prep.ownJet=ownJet;
    // Resolve a formation for either side's day attacks. The node's maximum
    // enemy FP is not the air power of the sampled fleet after base strikes.
    const friendlyDay=!combined&&ownDay?.some(Boolean)&&allEnemies.some(e=>e.kind==='surface');
    let formationSlots;
    if(node.kind==='battle'&&(friendlyDay||allEnemies.some(enemy=>enemyDay.enemyCapability(enemy.apiId)!==false))){
      formationSlots=initialSlots(formation);
      if(formationSlots&&Number.isFinite(step?.before?.min)&&Number.isFinite(step?.before?.max)){
        prep.enemyDay={slots:formationSlots,ownAir:(step.before.min+step.before.max)/2};
        if(friendlyDay)prep.ownDay=ownDay;
      }else if(friendlyDay)preflightAssumptions.add(`${node.id} 点：敌我制空资料不足，未计我方弹着及战爆联合`);
    }
    if(prep.status!=='unknown'&&node.kind!=='nightBattle'&&launchingEnemyAir.some(r=>r.attacks?.length)){
      prep.fleetAirDefense=defenseFor(node,pathIndex,prep.ownFormation);
      for(const reason of prep.fleetAirDefense.reasons)preflightAssumptions.add(`${node.id} 点：${reason}`);
    }
    if(includeNight||node.kind==='nightBattle'){
      const step=airEstimate?.paths?.[pathIndex]?.steps?.find(row=>row.node===node.id&&row.round===1);
      const contact=friendlyNightContact(nightContact,step,{openingNight:node.kind==='nightBattle'});
      if(contact){prep.practiceNightContact=contact;preflightAssumptions.add(`${node.id} 点：我方夜间接触按固定条件参考，命中加成未计`);}
      else if(nightContact.candidates.length||nightContact.incomplete)
        preflightAssumptions.add(`${node.id} 点：夜间接触条件或制空状态待确认，未计入`);
    }
    if(prep.status==='unknown')return fail('战斗资料不足');
    inputs.base??=staged?.get(node)?.base??baseFor(node);
    const base=inputs.base;
    if(base.status==='unknown')return fail(base.reasons.join('；')||'基地航空队资料不足');
    if(base.waves.length){
      const enemySlots=formationSlots??initialSlots(formation);
      if(!enemySlots)return fail('基地航空战敌机逐槽资料待确认');
      const cached=shared?.formations.get(formation);
      const antiAir=cached?.antiAir??routeAir.antiAirEnvelope([{enemyShips:formation.ships,
        escortFleet:{enemyShips:formation.escort},formation:formation.formation}]);
      if(cached)cached.antiAir=antiAir;
      prep.landBase={...base,enemySlots,antiAir};
      const special=allEnemies.map(enemy=>modifiers.forTarget(enemy.apiId,enemy.kind==='installation')).filter(Boolean);
      if(special.length&&base.waves.some(wave=>wave.slots.some(slot=>landBase.surfaceAttack.has(slot.type)))){
        preflightAssumptions.add(`${node.id} 点：基地航空敌舰特效按英文 Wiki 两档倍率抽样；未确认的概率按等概率参考`);
        if(special.some(rule=>rule.provisional))preflightAssumptions.add(`${node.id} 点：部分敌舰基地航空倍率仍待验证`);
        if(allEnemies.some(enemy=>enemy.apiId===1586))preflightAssumptions.add(`${node.id} 点：空母栖姬基地航空倍率与日文资料有差异`);
      }
      if(antiAir.status!=='known')preflightAssumptions.add(`${node.id} 点：${antiAir.reason||'敌方防空资料不足'}，陆航防空损耗待确认`);
    }
    for(const reason of base.reasons)preflightAssumptions.add(`${node.id} 点：${reason}`);
    if(prep.blockingReasonCodes?.length)
      return fail(prep.reasons.join('；'),prep.blockingReasonCodes[0]);
    // Unknown opening torpedoes on unusual enemies must not be hidden by an
    // alternative with a higher static score. Ordinary ship assumptions remain
    // unchanged; these three families have recorded special opening attacks.
    if(!['nightBattle','aerialRaid','aerialCombat'].includes(node.kind)&&prep.foes.some(enemy=>
      enemy.openingUncertain&&/潜水|棲姫|棲鬼|レ級/.test(enemy.master?.name||'')))
      return fail('敌舰先制雷击条件待确认');
    if(!prep.combined&&node.kind==='battle'&&prep.foes.some(e=>!e.submarine&&!e.installation)){
      const missingTarget=prep.foes.some(e=>!e.submarine&&!e.installation&&(!Number.isFinite(e.evasion)||!Number.isFinite(e.luck)));
      const missingAttack=fleet.some(s=>!s.carrier&&(!Number.isFinite(s.level)||!Number.isFinite(s.luck)||!Number.isFinite(s.condition)||
        !s.submarine&&!Number.isFinite(s.accuracy?.shelling)||(s.openingTorpedo||s.intrinsicTorpedo>0)&&!Number.isFinite(s.accuracy?.torpedo)));
      if(missingTarget||missingAttack)preflightAssumptions.add(`${node.id} 点：部分炮雷命中或敌舰回避资料不足，对应我方攻击按无烟 75% 基准估算`);
    }
    if(prep.foes.some(e=>e.id===1576))preflightAssumptions.add('驱逐ロ级后期型回避暂按52参考，另一来源为48');
    if(prep.foes.some(e=>e.submarine)&&fleet.some(s=>s.asw?.mode==='air'))
      preflightAssumptions.add('通常航空反潜仅估算熟练度暴击伤害加成；命中及暴击率加成未确认，先制反潜不加成');
    for(const reason of prep.reasons)if(reason.startsWith('假设'))preflightAssumptions.add(`${node.id} 点：${reason}`);
    const result={prep,allEnemies,includeNight};byFormation.set(formation,result);return result;
  };
  // Supply is deterministic (no sample's special attacks). Only incremental
  // preflight needs it early; otherwise advance in the original path loop.
  const supplyTracker=createSupplyTracker(store,scheme,{combat:true});
  let remainingAmmo=1,supply=supplyTracker.snapshot();
  function advance(id){
    const before=nodes.has(id)?{ammo:remainingAmmo,supplyBefore:supply,fuelByShip:supplyTracker.fuelByShip()}:null;
    const used=supplyTracker.advance(map.nodes[id],profile.area);
    supply=supplyTracker.snapshot();
    if(used.ammo!==null)remainingAmmo=Number.isFinite(supply.ammo)?supply.ammo:Math.max(0,remainingAmmo-used.ammo);
    return {before,unknownAmmo:used.ammo===null};
  }
  const supplies=staged?chosen.path.nodes.map(advance):null;
  for(const candidate of candidates){
    const checked=preflightAlternatives(candidate.nodes,(node,formation)=>{
      if(!staged)return prepareFor(node,formation,candidate.index);
      let draft=staged.get(node);
      if(!draft){
        const before=supplies[chosen.path.nodes.indexOf(node.id)].before;
        draft=stageNode(cache,node,reference,airEstimate,baseFor(node),[before.ammo,before.supplyBefore.fuel,...before.fuelByShip]);
        staged.set(node,draft);
      }
      // A completed step certifies every documented formation. Keep the
      // original per-formation clock checks even on a cache hit.
      return draft.entry.step??prepareFor(node,formation,candidate.index,draft.entry.assumptions);
    },()=>now()-start>timeMs);
    if(checked.status!=='known')return unknown(checked.reason,threats,checked.reasonCode);
  }
  const prepared=[],warnings=new Set(['按当前舰队及可达分支的较高威胁编成估计',
    '模型使用参考命中条件，不是实际通过率或大破率',
    '我方航空损耗和节点制空范围按中间值参考；敌机按制空与舰队防空逐槽估算，不代表实际事故率',
    '敌方航空、昼炮、雷击和夜战命中按我方回避、士气及燃料参考；雷击计入双方阵形、威力及已知敌舰命中修正',
    '通常舰队我方普通昼炮及雷击按等级、运、装备、士气、阵形和敌舰回避参考；弹着、齐射、空母炮击和对地另用参考命中',
    '敌方普通昼炮命中项以100为基准计阵形与相克；敌方雷击按参考等级、运、装备命中，资料不足按100，未收录的固有雷击修正按0参考',
    '暴击按参考命中和可确认熟练度估算；空母低熟练度暴击率、航空触接及部分修正未完整计入',
    '索敌等仍未完整计入；敌舰固有雷击命中修正来自推测资料，实际命中可能不同',
    '通常昼战弹着和战爆联合按敌编成及航空阶段后残机参考，我方残机取区间中值；装备回避蓝字及部分命中补正未计']);
  if(!_singleBranch&&candidates.length>1)warnings.add('分支参考概率不完整，暂按较危险分支估计');
  if(staged)for(const {entry} of staged.values())for(const reason of entry.assumptions)warnings.add(reason);
  for(const reason of assumptions)warnings.add(reason);
  for(const node of evidence.nodes)for(const warning of node.sourceWarnings||[])warnings.add(`${node.id} 点：${warning}`);
  if(special.status==='unknown')warnings.add('特殊攻击资格或发动率待确认');
  if(candidates.length>1&&candidates.some(path=>path.nodes.some(node=>ranked.get(node.id)?.scoreRange?.max>ranked.get(node.id)?.scoreRange?.min)))
    warnings.add('航空损耗可能改变较高威胁分支');
  function buildNode(node,pathStep,{fuelByShip,supplyBefore,ammo},warnings){
      const id=node.id;
      const rank=ranked.get(id),formation=node.formations.find(row=>rank?.enemy?.formationKey!=null&&row.key===rank.enemy.formationKey)||
        node.formations.find(row=>rank?.enemy?.formationKey==null&&row.pattern===rank?.enemy?.pattern&&row.phase===rank?.enemy?.phase)||
        node.formations.slice().sort((a,b)=>b.ships.reduce((n,s)=>n+(s.fire?.max||0)+(s.torpedo?.max||0),0)-
          a.ships.reduce((n,s)=>n+(s.fire?.max||0)+(s.torpedo?.max||0),0))[0];
      if(!formation)return unknown(`${id} 点敌编成资料不足`,threats);
      if(!rank?.enemy)warnings.add(`${id} 点按敌舰面板选取参考编成，刮伤威胁待确认`);
      if(rank?.warnings?.some(reason=>reason.includes('主要敌舰可能改变')))warnings.add(`${id} 点敌机损耗可能改变主要威胁`);
      let {prep,allEnemies,includeNight}=prepareFor(node,formation,chosen.index);
      if(!prep.special){
        const original=prep;
        prep=chooseMixedFormation(original,{fuel:supplyBefore.fuel??1,fuelByShip,ammo:Math.min(1,ammo*2),nodeId:node.id,target:node.target,
          reservedFormation:reserveSalvo&&specialReady&&!node.target?special.formation:undefined,
          withFormation:ownFormation=>{
            const candidate={...original,ownFormation,formationCompared:true,
              reasons:original.reasons.filter(r=>!r.startsWith('己方阵形尚未选择')),
              assumptions:original.assumptions.filter(r=>!r.startsWith('己方阵形尚未选择'))};
            if(original.fleetAirDefense)candidate.fleetAirDefense=defenseFor(node,chosen.index,ownFormation);
            return candidate;
          }});
      }
      for(const reason of prep.reasons)warnings.add(`${id} 点：${reason}`);
      if((formation.formation?.length||0)>1)warnings.add(`${id} 点有多种敌方阵形，按较高攻击修正参考`);
      if(includeNight)warnings.add('目标点敌舰仍在时按进入夜战参考');
      const distribution=observedFormations.distribution(store,profile.area,node,encounterStage,chosen.path.nodes[pathStep-1]);
      const alternatives=[];
      if(distribution){
        for(const row of distribution.rows){
          const value=prepareFor(node,row.formation,chosen.index);
          if(value.reason)return unknown(`${id} 点：${value.reason}`,threats);
          let alternative=value.prep;
          // Choose the player's formation once for the node, before the
          // unknown enemy fleet is drawn, and retain it for every variant.
          if(prep.formationCompared||alternative.ownFormation!==prep.ownFormation){
            alternative={...alternative,ownFormation:prep.ownFormation,formationCompared:prep.formationCompared,
              special:alternative.special?.formation===prep.ownFormation?alternative.special:null};
            if(alternative.fleetAirDefense)alternative.fleetAirDefense=defenseFor(node,chosen.index,prep.ownFormation);
          }
          alternatives.push({count:row.count,formation:row.formation,prep:alternative,enemies:value.allEnemies});
          for(const reason of alternative.reasons)warnings.add(`${id} 点：${reason}`);
        }
        const period={before:'削减期',beforeClear:'击破前',final:'斩杀期',after:'击破后'}[distribution.sampleStage??'after'];
        warnings.add(`${id} 点敌编成和阵形按 KCNav ${period}司令部 ${distribution.range} 级的 ${distribution.total} 条上报记录抽样；不代表官方概率`);
      }
      const enemies=distribution?[...new Map(allEnemies.concat(alternatives.flatMap(row=>row.enemies)).map(enemy=>[enemy.apiId,enemy])).values()]:allEnemies;
      for(const variant of alternatives){
        variant.damageIndices=variant.enemies.map(foe=>enemies.findIndex(enemy=>enemy.apiId===foe.apiId));
        variant.plan=battle.scenarioPlan(variant.prep);
        variant.engagement=engagementSampler(variant.prep,id);
      }
      const engagement=engagementSampler(prep,id);
      if(distribution?alternatives.some(row=>row.engagement):engagement)
        warnings.add('通常舰队昼战交战形态按同航 45%、反航 30%、T 字有利 15%、T 字不利 10% 参考抽样；有可用彩云时将 T 字不利改为反航');
      return {id,prep,plan:battle.scenarioPlan(prep),engagement,target:node.target,enemies,distribution,alternatives};
  }
  for(const [pathStep,id] of chosen.path.nodes.entries()){
    const node=nodes.get(id),{before,unknownAmmo}=supplies?.[pathStep]??advance(id);
    if(node){
      const draft=staged?.get(node),entry=draft?.entry,hit=!!entry?.step;
      let step=entry?.step??buildNode(node,pathStep,before,entry?.warnings??warnings);
      if(step.status==='unknown')return step;
      if(entry){
        if(!hit){
          entry.step=step;
          // Keep a bounded history for interleaved dispatches of one report.
          const entries=cache.get(node)??[];
          if(entries.length===8)entries.shift();
          entries.push(entry);cache.set(node,entries);
        }
        const stats=series.shared.stats,field=hit?'nodeHits':'nodeBuilds';
        if(stats)stats[field]=(stats[field]??0)+1;
        for(const reason of entry.warnings)warnings.add(reason);
        // The first build's base is also the comparison key; keep even its
        // first consumer from writing into a cached wave or its slots.
        if(draft.base.waves.length)step=bindNode(step,hit?draft.base:structuredClone(draft.base));
      }
      const preparedStep={...step,...before};
      // A capability private to this report. Record it only after every
      // formation, air reading and supply dependency has been checked.
      if(entry&&series.shared.nodeTokens)series.shared.nodeTokens.set(preparedStep,entry);
      prepared.push(preparedStep);
    }
    if(unknownAmmo&&laterBattleExists(chosen.path.nodes,pathStep,nodes))warnings.add(`${id} 点弹药消耗待确认`);
    if(now()-start>timeMs)return unknown('战力计算超过时间预算',threats,'timeBudgetExceeded');
  }
  if(!prepared.length)return unknown('所选路线没有可比较的战斗',threats);
  if(prepared.every(step=>step.distribution))warnings.delete('按当前舰队及可达分支的较高威胁编成估计');
  else if(prepared.some(step=>step.distribution)){
    warnings.delete('按当前舰队及可达分支的较高威胁编成估计');
    warnings.add('未收录出现频率的节点仍按较高威胁编成参考');
  }
  const hasSpecial=prepared.some(step=>step.prep.special),hasBase=prepared.some(step=>step.prep.landBase?.waves?.length);
  if(hasSpecial)warnings.add('按特殊炮击发动阵形参考，实际须选择该阵形');
  warnings.add(`未计支援${hasBase?'':'、基地航空队'}${hasSpecial?'':'、特殊炮击'}；敌方命中资料不足时按参考值估算`);
  // An air-raid node offers no opportunity to damage the enemy fleet. It
  // affects subsequent HP and retreat but is not a failed friendly attack.
  const attackableSteps=prepared.filter(step=>step.prep.kind!=='aerialRaid').length;
  if(!attackableSteps)return {...unknown('所选路线只有空袭，缺少可比较的交战节点',threats,'airRaidOnly'),
    path:chosen.path.nodes,samples,diagnostics:{nodes:prepared.map(step=>({id:step.id,kind:step.prep.kind,...formationReading(step)}))}};
  if(planned?.node){
    const attempt=prepared.find(step=>step.id===planned.node&&['battle','asw'].includes(step.prep.kind));
    if(attempt){
      attempt.smoke=planned.reading;
      warnings.add(`${attempt.id} 点按手动施放烟幕估算；昼战命中与固定击坠为参考，未计烟幕对比例击坠、喷进弹幕及航空命中的影响`);
    }
  }
  if(series?.prefix)shareOpeningSteps(series.prefix,chosen.path.nodes,fleet,prepared);
  const context={fleet,steps:prepared,path:chosen.path.nodes,terminalExit:transportExit(map,chosen.path.nodes),branchUncertain:!_singleBranch&&candidates.length>1,
    refineNodeThreats:evidence.paths.length===1&&series?.includeThreats!==false,supplyEstimates:supplyTracker.estimates,threats,warnings,
    samples,adaptive,checkpoints,objectiveEnemyIds,objectiveEnemyGroups,recordNodeVictories,now,timeMs};
  series?.runs.set(branch,context);
  return simulatePrepared(context,seed,start);
}
// Nodes use independent (seed, sample, node) streams. Up to the first
// different input, identical initial HP and preparations therefore yield
// identical HP and special-use histories. Never share a step that can mutate
// air-base counts. Keep observations and diagnostics private to each plan.
function shareOpeningSteps(prefix,path,fleet,steps){
  const key=path.join('>'),initial=fleet.map(s=>[s.id,s.hp,s.initialHp,s.condition]);
  if(!prefix.has(key))prefix.set(key,{initial,nodes:[]});
  const chain=prefix.get(key);
  if(!isDeepStrictEqual(initial,chain.initial))return;
  for(const [i,step] of steps.entries()){
    if(step.target||step.prep.landBase?.waves?.length||step.alternatives.some(v=>v.prep.landBase?.waves?.length))break;
    const inputs=[step.id,step.smoke,step.ammo,step.supplyBefore,step.fuelByShip,step.distribution,step.prep,
      step.alternatives.map(v=>[v.formation,v.prep])];
    const entry=chain.nodes[i]??={inputs,results:new Map()};
    if(entry.inputs!==inputs&&!isDeepStrictEqual(entry.inputs,inputs))break;
    step.shared=entry.results;
  }
}
function simulatePrepared({fleet,steps,path,terminalExit,branchUncertain,refineNodeThreats,supplyEstimates,threats,warnings:initialWarnings,
  samples,adaptive,checkpoints,objectiveEnemyIds,objectiveEnemyGroups,recordNodeVictories,reviewAsw,now,timeMs},seed,start){
  const warnings=new Set(initialWarnings);
  const prepared=steps.map(step=>({...step,observed:{visits:0,sVictories:0,severe:0,loss:0,enemyLoss:0,damage:step.enemies.map(()=>0)}}));
  if(reviewAsw)for(const step of prepared)if(step.prep.kind==='asw'&&!step.target)step.observed.zeroSunk=0;
  for(const step of prepared)if(step.shared){
    if(!step.shared.has(seed))step.shared.set(seed,[]);
    step.outcomes=step.shared.get(seed);
  }
  const destination=path.at(-1);
  const targetBattle=prepared.find(step=>step.target&&step.id===destination);
  const targetResults=targetBattle?{id:destination,visits:0,sVictories:0,flagshipSunk:0,severe:0,flagshipDamage:0,fleetDamage:0,includeNight:targetBattle.prep.includeNight||targetBattle.prep.kind==='nightBattle'}:null;
  // Standard enemy fleets of 1–6 ships require 1, 1, 2, 2, 3, 4 sinkings
  // respectively and no friendly sinking for at least an A victory.
  const requiredForA=[null,1,1,2,2,3,4][targetBattle?.prep.foes.length];
  if(requiredForA)targetResults.aOrBetter=0;
  // Only a sampled pool has an encounter mix. Keep unvisited variants too:
  // zero visits is not evidence that a difficult formation never appears.
  if(targetBattle?.distribution)targetResults.encounters=targetBattle.alternatives.map(({prep,count})=>({
    enemyIds:prep.foes.map(foe=>foe.id),enemyFormation:prep.enemyFormation,share:count/targetBattle.distribution.total,
    visits:0,sVictories:0,aOrBetter:0,flagshipSunk:0,residualSubmarine:0,threeOrMoreSevere:0
  }));
  const objectiveIds=Array.isArray(objectiveEnemyIds)&&objectiveEnemyIds.length?new Set(objectiveEnemyIds):null;
  if(targetResults&&objectiveIds)targetResults.objective={seen:0,sunk:0,allSunk:0};
  if(targetResults&&objectiveEnemyGroups)targetResults.objectiveGroups=Object.fromEntries(
    Object.keys(objectiveEnemyGroups).map(key=>[key,{seen:0,sunk:0}]));
  let objectiveProgress=0,squaredProgress=0,ran=0,completed=0,stoppedBeforeTarget=0;
  const enrouteSevere=fleet.map(ship=>({shipId:ship.id,count:0}));
  const batches=[{progress:0,count:0},{progress:0,count:0}];
  // The workbench owns the complete battle key. Only raw sums cross worker
  // boundaries, never a mutable fleet, an RNG or already averaged diagnostics.
  const attempt=prepared.find(step=>step.smoke);
  const pathKey=path.join('>')+(attempt?JSON.stringify([attempt.id,attempt.smoke]):'');
  const save=()=>JSON.parse(JSON.stringify({ran,completed,stoppedBeforeTarget,objectiveProgress,squaredProgress,
    batches,targetResults,enrouteSevere,nodes:prepared.map(step=>step.observed)}));
  const restore=state=>{
    ({ran,completed,stoppedBeforeTarget,objectiveProgress,squaredProgress}=state);
    if(targetResults)Object.assign(targetResults,state.targetResults);
    state.nodes.forEach((row,i)=>prepared[i].observed=row);
    batches.splice(0,batches.length,...state.batches);
    enrouteSevere.splice(0,enrouteSevere.length,...state.enrouteSevere);
  };
  const prior=checkpoints?.[pathKey];
  if(prior?.ran===COMPARISON&&samples===FINAL){
    // Never extend a pre-encounter checkpoint or assign its sums to a
    // different draw order. Restore uses a private copy, including counters.
    const pool=targetResults?.encounters,saved=prior.targetResults?.encounters;
    if(!pool&&!saved||pool&&pool.length===saved?.length&&pool.every((row,i)=>
      row.share===saved[i]?.share&&row.enemyFormation===saved[i].enemyFormation&&isDeepStrictEqual(row.enemyIds,saved[i].enemyIds)))
      restore(JSON.parse(JSON.stringify(prior)));
  }
  const initial=fleet.map(s=>s.initialHp);
  let limit=samples,backup=null,refinementTimedOut=false;
  for(let sample=ran;sample<limit;sample++){
    let conditions=fleet.map(ship=>ship.condition);
    let hp=initial,stopped=false,specialUsed=false,specialAmmoCost=null,reachedTarget=false,targetProgress=0,landBaseState={counts:{}};
    for(const step of prepared){
      const before=hp;
      const selected=step.distribution?observedFormations.choose(step.distribution,battle.random(nodeScenarioSeed(seed,sample,step.id+':enemy'))):null;
      const variant=selected?step.alternatives.find(row=>row.formation===selected):null;
      const active=variant||step,activePrep=active.prep;
      let result=step.outcomes?.[sample];
      if(!result){
        const rng=battle.random(nodeScenarioSeed(seed,sample,step.id));
        const ammoByShip=specialAmmoCost?.map(cost=>Math.min(1,Math.max(0,step.ammo-cost)*2));
        const smokeLevel=step.smoke?smoke.roll(step.smoke,battle.random(nodeScenarioSeed(seed,sample,step.id+':smoke'))):0;
        result=battle.runScenario(activePrep,rng,{plan:active.plan,engagement:active.engagement?.(seed,sample),initialHp:hp,ammo:Math.min(1,step.ammo*2),ammoByShip,
          fuel:step.supplyBefore.fuel,fuelByShip:step.fuelByShip,conditions,specialUsed,landBaseState,smokeLevel});
        if(step.outcomes)step.outcomes[sample]=result;
      }
      if(result.status==='unknown')return unknown(`${step.id} 点战斗状态待确认`,threats);
      if(result.status==='partial')return unknown(`${step.id} 点部分攻击能力待确认`,threats);
      hp=result.ownHp;specialUsed=result.specialUsed;
      if(result.specialAmmoCost)specialAmmoCost=result.specialAmmoCost;
      // A pre-battle stop never counts as a visit to the target battle.
      const countVictory=!result.stopped&&(step===targetBattle||step.observed.zeroSunk!=null||recordNodeVictories&&step.prep.kind!=='aerialRaid');
      let targetCleared=false;
      if(countVictory){
        if(!Array.isArray(result.enemyHp)||result.enemyHp.length!==activePrep.foes.length||
          result.enemyHp.some(value=>!Number.isFinite(value)||value<0))return unknown(`${step.id} 点最终战果资料不足`,threats);
        targetCleared=result.enemyHp.every(value=>value===0)&&hp.every(value=>value>0);
        step.observed.sVictories+=Number(targetCleared);
        if(step.observed.zeroSunk!=null&&!result.enemyHp.includes(0))step.observed.zeroSunk++;
      }
      if(step===targetBattle&&!result.stopped){
        reachedTarget=true;
        // A final-node S victory is determined after the complete battle,
        // including night combat. Heavy damage afterwards is repair cost,
        // not an en-route retreat or an automatic failure of this victory.
        // Use both flagship damage and fleet-wide damage. Destroying escorts
        // cannot conceal an untouched boss; near-clears still differ from a
        // fleet that cannot hurt the target. Exact S results are kept apart
        // rather than converting finite samples into a guarantee of victory.
        const flagship=1-result.enemyHp[0]/activePrep.foes[0].hp;
        targetProgress=hp.every(value=>value>0)?Math.max(0,Math.min(1,.7*flagship+.3*result.enemyLost)):0;
        targetResults.visits++;targetResults.sVictories+=Number(targetCleared);
        const needed=[null,1,1,2,2,3,4][activePrep.foes.length];
        const aOrBetter=needed&&hp.every(value=>value>0)&&result.enemyHp.filter(value=>value===0).length>=needed;
        if(aOrBetter)targetResults.aOrBetter++;
        targetResults.flagshipSunk+=Number(result.enemyHp[0]===0);
        if(variant&&targetResults.encounters){
          const encounter=targetResults.encounters[step.alternatives.indexOf(variant)];
          encounter.visits++;encounter.sVictories+=Number(targetCleared);
          if(aOrBetter)encounter.aOrBetter++;
          encounter.flagshipSunk+=Number(result.enemyHp[0]===0);
          // These outcomes can overlap victories; neither is a defeat rank.
          if(activePrep.foes.some((foe,i)=>foe.submarine&&result.enemyHp[i]>0))encounter.residualSubmarine++;
          if(result.severe&&hp.reduce((n,value,i)=>n+Number(value<=fleet[i].hp*.25),0)>=3)encounter.threeOrMoreSevere++;
        }
        targetResults.severe+=Number(result.severe);
        targetResults.flagshipDamage+=flagship;targetResults.fleetDamage+=result.enemyLost;
        if(targetResults.objective){
          const indices=activePrep.foes.flatMap((foe,index)=>objectiveIds.has(foe.id)?[index]:[]);
          const sunk=indices.filter(index=>result.enemyHp[index]===0).length;
          targetResults.objective.seen+=indices.length;targetResults.objective.sunk+=sunk;
          targetResults.objective.allSunk+=Number(indices.length>0&&sunk===indices.length);
        }
        if(targetResults.objectiveGroups)for(const [key,ids] of Object.entries(objectiveEnemyGroups)){
          const indices=activePrep.foes.flatMap((foe,index)=>ids.includes(foe.id)?[index]:[]);
          targetResults.objectiveGroups[key].seen+=indices.length;
          targetResults.objectiveGroups[key].sunk+=indices.filter(index=>result.enemyHp[index]===0).length;
        }
      }
      step.observed.visits++;
      step.observed.loss+=fleet.reduce((sum,ship,i)=>sum+Math.max(0,(before[i]-hp[i])/ship.hp),0)/fleet.length;
      step.observed.enemyLoss+=result.enemyLost;
      step.observed.severe+=Number(result.severe);
      result.damageByEnemy.forEach((damage,i)=>{const index=variant?variant.damageIndices[i]:i;
        if(index>=0&&Number.isFinite(damage))step.observed.damage[index]+=damage;});
      if(result.severe){
        if(step!==targetBattle||result.stopped)
          fleet.forEach((ship,i)=>{if(hp[i]<=ship.hp*.25)enrouteSevere[i].count++;});
        // Still record every taiha. Only a newly damaged escort on the
        // confirmed final leg can finish without another combat encounter.
        const escortOnly=step.id===terminalExit&&step===prepared.at(-1)&&!result.stopped&&
          hp[0]>fleet[0].hp*.25&&hp.every(value=>value>0)&&hp.some((value,i)=>value<=fleet[i].hp*.25);
        if(escortOnly)step.observed.escortArrivals=(step.observed.escortArrivals||0)+1;
        stopped=!escortOnly;break;
      }
      if(step!==prepared.at(-1)&&!result.stopped)conditions=advanceMorale(conditions,activePrep,before,result);
    }
    // A route assessment must not credit a failed journey as a successful
    // one merely because it damaged the enemy before retreating. Keep the
    // actual exchange in node diagnostics; credit its combat impact only
    // when the journey reaches its target. Do not invent zero-damage rows
    // for later unvisited battles.
    const finished=reachedTarget||!stopped;
    completed+=Number(finished);stoppedBeforeTarget+=Number(!finished);
    const progress=finished?(targetBattle?targetProgress:1):0;
    objectiveProgress+=progress;squaredProgress+=progress*progress;
    const batch=batches[sample%2];batch.progress+=progress;batch.count++;
    ran++;
    if(now()-start>timeMs){
      if(!backup)return unknown('战力计算超过时间预算',threats,'timeBudgetExceeded');
      restore(backup);refinementTimedOut=true;break;
    }
    if(adaptive&&samples===FINAL&&ran===FINAL&&needsMoreSamples(batches,objectiveProgress,squaredProgress,ran,targetResults)){
      backup=save();limit=EXTENDED;
    }
  }
  if(checkpoints&&ran===COMPARISON)checkpoints[pathKey]=save();
  // Compare getting through the route and the final target's actual result.
  // Easy en-route victories cannot conceal an ineffective boss battle, and
  // repair costs after a successful boss battle cannot masquerade as retreat.
  // These bounded sample frequencies remain model references, not real odds.
  // HP attrition already changes attacks, target selection and retreat in
  // these same scenarios. Do not penalize it a second time in the outcome
  // comparison. A combat target uses final flagship/fleet damage; a passive
  // target uses safe arrival. S victories and repair costs stay explicit in
  // diagnostics instead of being confused with en-route retreat.
  const ownImpact=objectiveProgress/ran;
  if(targetResults){
    targetResults.flagshipDamage=targetResults.visits?targetResults.flagshipDamage/targetResults.visits:null;
    targetResults.fleetDamage=targetResults.visits?targetResults.fleetDamage/targetResults.visits:null;
  }
  const balance=progressBalance(ownImpact);
  if(!balance)return unknown('战力资料不足',threats);
  const uncertain=splitUncertain(batches,ownImpact);
  if(uncertain)warnings.add('不同参考场景的档位接近边界，结果可能变化');
  if(refineNodeThreats){
    const select=(target,fallback)=>{
      const rows=prepared.filter(step=>!!step.target===target),ranked=rows.filter(step=>step.observed.visits>=8)
        .map(step=>({...step,score:(.45*step.observed.loss+.55*step.observed.severe)/step.observed.visits}))
        .sort((a,b)=>b.score-a.score);
      // Too few arrivals at any possible battle cannot establish which is
      // most dangerous; retain the conditional reference with a visible caveat.
      if(!rows.length)return fallback;
      if(ranked.length!==rows.length)return {...fallback,status:'partial',
        warnings:[...new Set([...(fallback?.warnings||[]),'部分节点的参考场景不足'])]};
      const candidates=uniqueThreatCandidates(ranked.flatMap(step=>step.enemies.map((foe,i)=>({
        score:step.observed.damage[i]/step.observed.visits,
        enemy:{apiId:foe.apiId,name:foe.name,node:step.id,nodes:[step.id],
          mechanisms:fallback?.mechanismEvidence?.find(item=>item.node===step.id&&item.apiId===foe.apiId)?.mechanisms||[]}})).filter(row=>row.score>0)),2);
      if(!candidates.length)return fallback;
      return {...(fallback?.mechanismEvidence?{mechanismEvidence:fallback.mechanismEvidence}:{}),status:'partial',enemies:candidates,
        warnings:['按当前编成的逐点参考场景排序，不是实测大破率',
          ...(ranked.length>1&&ranked[0].score-ranked[1].score<.05?['多个节点的参考威胁接近']:[])]};
    };
    threats={...threats,target:select(true,threats.target),enroute:select(false,threats.enroute)};
  }
  // These are the existing bounded scenario observations, not actual damage
  // forecasts or event probabilities. Unvisited nodes have no average.
  const terminal=terminalExit&&prepared.at(-1).id===terminalExit?prepared.at(-1):null;
  const diagnostics={journeys:{samples:ran,completed,stoppedBeforeTarget,
    ...(terminal?{terminalExit,escortArrivals:terminal.observed.escortArrivals||0}:{})},enrouteSevere,target:targetResults,
    ...(branchUncertain?{branchUncertain:true,representativePath:path}:{}),
    supplyEstimates:supplyEstimates.map(row=>({...row})),nodes:prepared.map(step=>({id:step.id,kind:step.prep.kind,...formationReading(step),
    ...(step.prep.formationCompared?{formation:step.prep.ownFormation}:{}),supplyBefore:{...step.supplyBefore},
    visits:step.observed.visits,severe:step.observed.severe,
    ...(step.observed.zeroSunk!=null?{sVictories:step.observed.sVictories,zeroSunk:step.observed.zeroSunk}:
      recordNodeVictories&&step.prep.kind!=='aerialRaid'?{sVictories:step.observed.sVictories}:{}),
    ownHpLoss:step.observed.visits?step.observed.loss/step.observed.visits:null,
    enemyHpLoss:step.prep.kind==='aerialRaid'||!step.observed.visits?null:
      step.observed.enemyLoss/step.observed.visits}))};
  return {status:'estimated',balance,threats,reasons:[...warnings],samples:ran,uncertain,diagnostics,...(refinementTimedOut?{refinementTimedOut}:{}),
    path,elapsedMs:now()-start};
}
module.exports={LIMITS,enemyFormation,chooseMixedFormation,groundReferenceSlots,laterBattleExists,preflightAlternatives,advanceSupply,spottingAtNode,friendlyNightContact,combineBranches,evaluateRoute,evaluateRouteSeeds};
