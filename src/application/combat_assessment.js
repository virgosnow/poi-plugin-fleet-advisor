'use strict';
const landBaseRecommendation=require('../recommendation/land_base');
// The assessment follows the inspected draft and its selected, feasible paths;
// it never uses map-overview paths as proof of reachability. Cache only for an
// immutable inspection and the same store references, never across snapshots.
function createCombatAssessment({plans,profileForRoute,evaluate}){
  const inspections=new WeakMap();
  return function assess({store,report,option,dirty=false,landBases,cacheVersion,bypassCache=false,samples,adaptive=false,checkpoints,timeBudgetMs,conditionalTarget=false,seed=0}){
    if(!option)return {status:'unselected',reasons:['请选择路线']};
    if(!report?.scheme?.ships?.length)return {status:'empty',reasons:['请选择舰娘']};
    if(dirty)return {status:'pending',reasons:['正在核对当前编成与路线']};
    if(!report.valid)return {status:'unknown',reasons:[report.error||'当前编成尚未通过核对']};
    if(!report.route?.area||
      option.phase&&option.phase!==report.route.phase)
      return {status:'pending',reasons:['正在核对当前编成与路线']};
    let cache=inspections.get(report);
    if(!cache){cache=new Map();inspections.set(report,cache);}
    const key=JSON.stringify([option.key||null,option.phase||null,plans.optionPaths(option),landBases||null,cacheVersion||null,samples||null,adaptive,conditionalTarget,seed]);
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
          // shared destination in its present condition. It must never be
          // presented as a route arrival or real-world victory probability.
          if(conditionalTarget){
            const destinations=new Set(paths.map(path=>path.at(-1)));
            if(destinations.size!==1)return {status:'unknown',reasons:['目标点不一致']};
            selected={...selected,routePaths:[{...profile.routePaths[0],nodes:[paths[0].at(-1)]}]};
          }
          const baseCheck=landBases?.some(base=>base.targets?.some(Boolean))?
            landBaseRecommendation.validatePlan(store,{area:report.route.area,bases:landBases,scheme:report.scheme}):null;
          value=baseCheck&&!baseCheck.valid?{status:'unknown',reasons:baseCheck.issues}:
            evaluate(store,report.scheme,selected,{route:report.route,airPower:report.metrics?.airPower,landBases,seed,samples,adaptive,checkpoints,timeBudgetMs});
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
const {evaluateRoute,evaluateRouteSeeds}=require('../domain/combat/route_estimate');
const assessCombat=createCombatAssessment({...sources,evaluate:evaluateRoute});
// One validation and route profile for the whole seed series. The ordinary
// preview cache is keyed by a single seed and must never store a series.
function assessVictorySeeds(input,seeds){
  const assess=createCombatAssessment({...sources,evaluate:(store,scheme,profile,options)=>
    evaluateRouteSeeds(store,scheme,profile,options,seeds,{includeThreats:false})});
  const results=assess({...input,bypassCache:true});
  return Array.isArray(results)?results:seeds.map(()=>results);
}
module.exports={createCombatAssessment,assessCombat,assessVictorySeeds};
