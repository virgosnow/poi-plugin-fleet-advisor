'use strict';
// Narrow exception for an explicitly generated gun/torpedo/water-fighter
// fit. These are matched bounded scenarios, not estimated probabilities.
const comparison=require('./joint_fitting_comparison');
const plans=require('../domain/routes/route_plans');
const {profileForRoute}=require('../domain/routes/sortie_profile');
const air=require('../domain/routes/route_air');

function hybridGain(store,before,after){
  const entries=new Map((before?.ships||[]).map(entry=>[entry.id,entry]));
  const hybrid=entry=>{
    const ship=store.info.ships[entry.id],master=store.const.$ships[ship?.api_ship_id];
    if(![3,4,5,6,16,21].includes(Number(master?.api_stype)))return false;
    const items=entry.slots.map(id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id]);
    return items.filter(item=>[1,2,3,38].includes(Number(item?.api_type?.[2]))).length>=2&&
      items.some(item=>Number(item?.api_type?.[2])===22&&/甲標的/.test(item.api_name||''))&&
      items.filter((item,i)=>Number(item?.api_type?.[2])===45&&Number(master.api_maxeq?.[i]||0)>0).length===1;
  };
  return (after?.ships||[]).some(entry=>entries.has(entry.id)&&hybrid(entry)&&!hybrid(entries.get(entry.id)));
}

function maintainsParity(old,next,target=[]){
  return old.steps.every(step=>{
    if(target.includes(step.node))return true;
    const prior=old.reference.nodes.find(node=>node.id===step.node),future=next.reference.nodes.find(node=>node.id===step.node);
    const candidate=next.steps.find(row=>row.node===step.node&&row.round===step.round);
    const enemy=node=>node?.enemyAirPowerRange?.max??node?.enemyAirPower??node?.upperBound;
    const x=enemy(prior),y=enemy(future),a=step.before?.min,b=candidate?.before?.min;
    if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(a)||!Number.isFinite(b))return false;
    return !(x>0&&a>x*2/3&&y>0&&b<=y*2/3);
  });
}
function preservesEnrouteParity(store,before,after,option,bases){
  if(!bases?.some(base=>base.targets?.some(Boolean)))return false;
  const read=report=>{
    const route=report?.route,area=route?.area,paths=route&&plans.fleetPaths(route,option);
    if(!area||!paths?.length)return null;
    const profile=profileForRoute(area,route,paths),raw=air.routeAirReference(route,area,profile);
    const reference=air.withLandBases(store,raw,bases,area),value=air.estimateRouteAir(report.metrics?.airPower||route.airControl?.fleetAirPower,reference);
    if(reference.status!=='known'||value.status!=='estimated'||value.paths?.length!==1)return null;
    return {reference,steps:value.paths[0].steps};
  };
  const old=read(before),next=read(after);if(!old||!next)return false;
  return maintainsParity(old,next,before.route?.targetNodes||[]);
}

function balancedHybridImprovement({store,beforeReport,afterReport,option,landBases,before,after,parity=preservesEnrouteParity}){
  if(!hybridGain(store,beforeReport?.scheme,afterReport?.scheme)||!comparison.valid(before)||!comparison.valid(after))return false;
  const a=before.diagnostics,b=after.diagnostics,n=a.journeys.samples;
  if(n!==b.journeys.samples||a.target.id!==b.target.id||a.target.visits<8||b.target.visits<8||
    (a.branches?.length||0)>1||(b.branches?.length||0)>1)return false;
  const x=comparison.outcomes(before),y=comparison.outcomes(after),epsilon=1e-9;
  if(!x||!y||x.key!==y.key||!Number.isFinite(x.flagshipSunk)||!Number.isFinite(y.flagshipSunk))return false;
  const s=(y.sVictory-x.sVictory)*n,flag=(y.flagshipSunk-x.flagshipSunk)*n;
  if((y.arrivals-x.arrivals)*n < -1-epsilon||s<1-epsilon||flag<1-epsilon||s+flag<3-epsilon)return false;
  return parity(store,beforeReport,afterReport,option,landBases);
}
module.exports={hybridGain,maintainsParity,preservesEnrouteParity,balancedHybridImprovement};
