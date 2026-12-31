'use strict';
const landBaseRecommendation=require('../recommendation/land_base');
const {forecastSummary,useRouteSupport,useBossSupport}=require('../domain/combat/sortie_summary');
const {scoringMode}=require('../domain/combat/sortie_goal');
const {rateForecast}=require('../domain/combat/sortie_score');
const {sparkledDeparture,sparkleCondition}=require('../domain/combat/route_morale');
const {calculationContext,calculationTable}=require('../shared/calculation_cache');
// The assessment follows the inspected draft and its selected, feasible paths;
// it never uses map-overview paths as proof of reachability. Cache only for an
// immutable inspection and the same store references, never across snapshots.
function createCombatAssessment({plans,profileForRoute,evaluate}){
  const inspections=new WeakMap();
  return function assess({store,report,option,dirty=false,landBases,cacheVersion,bypassCache=false,samples,adaptive=false,checkpoints,timeBudgetMs,conditionalTarget=false,recordBVictory=false,seed=0,bossSupport=option?.bossSupport??'auto',routeSupport=option?.routeSupport??(bossSupport==='auto'?'auto':false)}){
    if(!option)return {status:'unselected',reasons:['请选择路线']};
    if(!report?.scheme?.ships?.length)return {status:'empty',reasons:['请选择舰娘']};
    if(dirty)return {status:'pending',reasons:['正在核对当前编成与路线']};
    if(!report.valid)return {status:'unknown',reasons:[report.error||'当前编成尚未通过核对']};
    if(!report.route?.area||
      option.phase&&option.phase!==report.route.phase)
      return {status:'pending',reasons:['正在核对当前编成与路线']};
    let cache=inspections.get(report);
    if(!cache){cache=new Map();inspections.set(report,cache);}
    const key=bypassCache?null:JSON.stringify([option.key||null,option.phase||null,option.arrivalMode,option.questRank,option.tpReference,option.resourceGoal?.kind,option.training,option.saury,plans.optionPaths(option),option.adaptivePlan?.playerChoices,landBases||null,cacheVersion||null,samples||null,adaptive,conditionalTarget,recordBVictory,seed,bossSupport,routeSupport]);
    const prior=bypassCache||checkpoints?null:cache.get(key);
    if(prior&&prior.info===store.info&&prior.master===store.const)return prior.value;
    let value;
    try{
      const paths=plans.fleetPaths(report.route,option);
      if(!paths.length)value={status:'unreachable',reasons:['当前编成无法沿所选路线到达']};
      else{
        const profile=profileForRoute(report.route.area,report.route,paths);
        const expected=new Set(paths.map(nodes=>nodes.join('>')));
        const found=new Set((profile.routePaths||[]).map(path=>path.nodes.join('>')));
        if(profile.status==='unavailable'||!found.size||found.size!==expected.size||[...expected].some(path=>!found.has(path)))
          value={status:'unknown',reasons:[profile.reason||'所选路线资料不足']};
        else {
          // A full-graph walk can be incomplete because of another route. Only
          // clear its graph-wide flags when every selected, fleet-checked path
          // was explicitly found. Per-path uncertainty is retained unchanged.
          let selected={...profile,incomplete:false,truncated:false,selectedPathsVerified:true};
          // This separate reference assumes the current fleet reaches the
          // shared destination at full HP. It must never be
          // presented as a route arrival or real-world victory probability.
          if(conditionalTarget){
            const destinations=new Set(paths.map(path=>path.at(-1)));
            if(destinations.size!==1)return {status:'unknown',reasons:['目标点不一致']};
            selected={...selected,routePaths:[{...profile.routePaths[0],nodes:[paths[0].at(-1)]}]};
          }
          const baseCheck=landBases?.some(base=>base.targets?.some(Boolean))?
            landBaseRecommendation.validatePlan(store,{area:report.route.area,bases:landBases,scheme:report.scheme}):null;
          const destination=paths[0].at(-1);
          let objective;
          if(!conditionalTarget&&destination){
            const mode=scoringMode(report.route,option,destination);
            const probability=plans.optionPlanning?.(report.route,option)?.chance?.probability;
            objective={mode,endpoint:true,probability:Number.isFinite(probability)?Math.min(1,Math.max(0,probability)):probability};
          }
          value=baseCheck&&!baseCheck.valid?{status:'unknown',reasons:baseCheck.issues}:
            evaluate(store,report.scheme,selected,{route:report.route,objective,bossSupport,routeSupport,airPower:report.metrics?.airPower,landBases,seed,samples,adaptive,checkpoints,timeBudgetMs,recordBVictory,
              recordNodeVictories:!!option.saury});
          if(objective){
            const rate=r=>rateForecast(store,report,option,r,objective.probability);
            value=Array.isArray(value)?value.map(rate):rate(value);
          }
        }
      }
    }catch(error){value={status:'unknown',reasons:['战力资料暂无法计算']};}
    // A busy renderer can exhaust the time budget transiently; do not make
    // the same unchanged draft permanently retain that failed calculation.
    const timedOut=value?.status==='unknown'&&value.reasonCode==='timeBudgetExceeded';
    if(!bypassCache&&!timedOut&&!value?.refinementTimedOut){if(cache.size>=8)cache.delete(cache.keys().next().value);
      cache.set(key,{info:store.info,master:store.const,value});}
    return value;
  };
}
const sources={plans:require('../domain/routes/route_plans'),
  profileForRoute:require('../domain/routes/sortie_profile').profileForRoute};
const {evaluateRoute,evaluateRouteSeeds,routeSupportEligible}=require('../domain/combat/route_estimate');
// Only final forecasts need both populations. Worker probes already have a
// fleet-only reference and evaluate just their requested arm.
function evaluateSupport(store,scheme,profile,options){
  const {routeSupport,bossSupport,objective}=options;
  if(!routeSupport||!routeSupportEligible(profile,objective))return evaluateRoute(store,scheme,profile,{...options,routeSupport:false});
  const base=evaluateRoute(store,scheme,profile,{...options,routeSupport:false,bossSupport:routeSupport===true?false:bossSupport});
  if(base.status!=='estimated'||base.refinementTimedOut)return base;
  const summary=forecastSummary(base.diagnostics,objective.probability);
  if(summary?.arrival==null||routeSupport!==true&&!useRouteSupport(summary.arrival))return base;
  // A changed journey invalidates both its checkpoints and saved Boss entries.
  const result=evaluateRoute(store,scheme,profile,{...options,routeSupport:true,
    bossSupport:bossSupport==='auto'?useBossSupport(summary.bossS):bossSupport});
  if(result.status!=='estimated'||result.refinementTimedOut)return {...base,refinementTimedOut:true};
  return {...result,elapsedMs:base.elapsedMs+result.elapsedMs,unsupportedArrival:summary.arrival,
    fleetOnly:{samples:base.samples,path:base.path,uncertain:base.uncertain,diagnostics:base.diagnostics}};
}
// A forecast comparison only. Never substitute a hypothetical morale state
// into the shortlist, the current fleet's score or its calibration samples.
function evaluateForecast(store,scheme,profile,options){
  const result=evaluateSupport(store,scheme,profile,options);
  const {objective}=options;
  if(objective?.mode!=='kill'||result.status!=='estimated'||result.refinementTimedOut||
    options.bossSupport===false||!routeSupportEligible(profile,objective))return result;
  const before=forecastSummary(result.diagnostics,objective.probability);
  if(!Number.isFinite(before?.supportedFlagshipSunk)||before.supportedFlagshipSunk>=.5||!(before.arrival>0))return result;
  const sparkled=sparkledDeparture(store,scheme);
  if(sparkled===store)return result;
  // Keep the original support decisions and random seed. Morale changes the
  // first fight already, so neither checkpoints nor Boss entries are shared.
  const comparison=evaluateRoute(sparkled,scheme,profile,{...options,
    routeSupport:result.unsupportedArrival!=null,bossSupport:true,checkpoints:undefined});
  if(comparison.status!=='estimated'||comparison.refinementTimedOut)
    return comparison.refinementTimedOut||comparison.reasonCode==='timeBudgetExceeded'?{...result,refinementTimedOut:true}:result;
  const after=forecastSummary(comparison.diagnostics,objective.probability);
  if(after?.arrival==null||after.reached&&after.supportedFlagshipSunk==null)return result;
  return {...result,elapsedMs:result.elapsedMs+comparison.elapsedMs,
    sparkle:{condition:sparkleCondition,samples:after.samples,arrival:after.arrival,
      supportedFlagshipSunk:after.supportedFlagshipSunk??null}};
}
const assessCombat=createCombatAssessment({...sources,evaluate:evaluateForecast});
const digest=value=>require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex');
// Reuse only the numerical model inputs. Changing an unused hull or spare
// item can change the shortlist, but not a particular validated battle.
function simulationCache(store,namespace,limit){
  return calculationContext(namespace,store,()=>{
    const {info,airbaseSync,selectorTables}=store;
    const table=calculationTable(namespace,[store.const,selectorTables],limit);
    const snapshots=new Map();
    function snapshot(area){
      if(snapshots.has(area))return snapshots.get(area);
      // Map 11 is the gauge reset sentinel. Preserve the full fallback for
      // unrecognized maps. Allocation and relocation checks precede lookup.
      const id=/^[1-7]-[1-9]$/.test(area)?Number(area.replace('-','')):null;
      const maps=id?[info.maps?.[11],info.maps?.[id]]:info.maps;
      const baseId=id&&landBaseRecommendation.mapFor(area)?.baseAreaId;
      const airbase=baseId&&Array.isArray(info.airbase)?
        info.airbase.filter(row=>Number(row?.api_area_id)===baseId):info.airbase;
      const key=digest([area,info.server,info.basic?.api_member_id,info.basic?.api_level,maps,
        airbase,info.airbaseRelocations,airbaseSync,info.useitems?.[95],require('../domain/combat/jet_aviation').steelAvailable(store)]);
      snapshots.set(area,key);return key;
    }
    return {table,key(scheme,bases,parameters,area){
      const items=new Set(),include=id=>{if(id>0)items.add(Number(id));};
      const ships=scheme.ships.map(entry=>{
        const ship=info.ships[entry.id];
        // Projected stats subtract the currently worn items, including ex.
        for(const id of [...ship?.api_slot||[],ship?.api_slot_ex,...entry.slots||[],entry.ex])include(id);
        // Only validated combat inputs are cached here. Eligibility still
        // uses the actual port HP in the full recommendation snapshot.
        if(!ship)return ship;
        const {api_exp,api_nowhp,...combat}=ship;
        return combat;
      });
      for(const base of bases||[])for(const slot of base?.slots||base?.api_plane_info||[])include(slot?.itemId??slot?.api_slotid);
      return digest([snapshot(area),scheme,bases,parameters,ships,[...items].map(id=>[id,info.equips[id]])]);
    }};
  });
}
// One validation and route profile for the whole seed series. The ordinary
// preview cache is keyed by a single seed and must never store a series.
function assessVictorySeeds(input,seeds,{comparison=false,prefix,shared,collectHitSources=true,cacheOnly=false,pairedSupport=false,routeSupport=false,capture,reuse}={}){
  const assess=createCombatAssessment({...sources,evaluate:(store,scheme,profile,options)=>{
    // Only the internal fitting/dispatch comparisons consume these numbers.
    // The callback runs AFTER checking the current route and base allocation.
    // Final forecasts, checkpoint state and the victory worker's own prefix
    // cache are separate. Never save a partial series or a timeout.
    const cache=comparison&&!options.adaptive&&!options.checkpoints&&simulationCache(store,'combatComparison',512);
    let key;
    if(cache){
      const {landBases,...settings}=options;
      key=cache.key(scheme,landBases,[profile,settings,seeds,collectHitSources,pairedSupport],options.route.area);
      const saved=cache.table.lookup(key);
      if(saved)return saved;
    }
    if(cacheOnly)return [];
    // Batch-local only. Revalidate every dispatch above, even with the same
    // immutable inspection; a different route option can select another path.
    let inputs;
    if(shared&&!input.conditionalTarget&&profile.routePaths.length===1){
      if(shared.store!==store||shared.report!==input.report||shared.option!==input.option)
        Object.assign(shared,{store,report:input.report,option:input.option,inputs:{}});
      inputs=shared.inputs;
    }
    const results=evaluateRouteSeeds(store,scheme,profile,options,seeds,{includeThreats:false,prefix,inputs,collectHitSources,pairedSupport,capture,reuse});
    if(comparison&&results.every(r=>r.status==='estimated'&&!r.refinementTimedOut)){
      const readings=results.map(({status,path,samples,balance,diagnostics})=>({status,path,samples,balance,diagnostics}));
      return cache?cache.table.put(key,readings):readings;
    }
    return results;
  }});
  // Both support flags stay off until the final shortlist has been scored.
  const results=assess({...input,bypassCache:true,bossSupport:pairedSupport,routeSupport});
  return Array.isArray(results)?results:seeds.map(()=>results);
}
function assessComparison(input){
  // Background dispatch screening shares the same per-reading budget as
  // fleet screening. Cold worker startup can otherwise discard the first
  // reading on busy machines. The selector still enforces its total budget.
  return assessVictorySeeds({timeBudgetMs:1200,...input},[input.seed??0],{comparison:true,collectHitSources:false})[0];
}
module.exports={createCombatAssessment,assessCombat,assessVictorySeeds,assessComparison,simulationCache};
