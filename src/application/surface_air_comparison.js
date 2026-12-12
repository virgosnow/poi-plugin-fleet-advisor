'use strict';
const {ownedShipMaster}=require('../domain/fleet/owned_ship_master');
// Narrow exception for an explicitly generated gun/torpedo/water-fighter
// fit. These are matched bounded scenarios, not estimated probabilities.
const comparison=require('./joint_fitting_comparison');
const plans=require('../domain/routes/route_plans');
const {profileForRoute}=require('../domain/routes/sortie_profile');
const air=require('../domain/routes/route_air');

function hybridGain(store,before,after){
  const entries=new Map((before?.ships||[]).map(entry=>[entry.id,entry]));
  const hybrid=entry=>{
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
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
  const read=report=>{
    const route=report?.route,area=route?.area,paths=route&&plans.fleetPaths(route,option);
    if(!area||!paths?.length)return null;
    const profile=profileForRoute(area,route,paths),raw=air.routeAirReference(route,area,profile);
    const reference=air.withLandBases(store,raw,bases,area),value=air.estimateRouteAir(report.metrics?.airPower||route.airControl?.fleetAirPower,reference);
    if(reference.status!=='known'||value.status!=='estimated'||value.paths?.length!==paths.length)return null;
    const keys=paths.map(path=>path.join('>'));
    if(new Set(keys).size!==keys.length)return null;
    return new Map(keys.map((key,i)=>[key,{reference,steps:value.paths[i].steps}]));
  };
  const old=read(before),next=read(after);if(!old||!next)return false;
  return old.size===next.size&&[...old].every(([key,path])=>next.has(key)&&
    maintainsParity(path,next.get(key),before.route?.targetNodes||[]));
}

// Branch rows are accepted only with matching explicit probabilities, paths,
// sample counts and enough Boss visits. Never substitute the representative
// worst-branch table for an unknown or unweighted merged route.
function matchingBranches(before,after){
  const a=before?.diagnostics,b=after?.diagnostics;
  if(a?.branchUncertain||b?.branchUncertain)return null;
  const x=a?.branches,y=b?.branches;
  if(!Array.isArray(x)||!Array.isArray(y)||x.length<2||x.length!==y.length)return null;
  const key=row=>Array.isArray(row.path)?row.path.join('>'):'';
  const next=new Map(y.map(row=>[key(row),row]));
  if(next.size!==y.length||new Set(x.map(key)).size!==x.length)return null;
  const matched=[];
  for(const old of x){
    const current=next.get(key(old)),n=old.journeys?.samples;
    if(!key(old)||!current||!Number.isFinite(old.weight)||old.weight<=0||!Number.isFinite(current.weight)||
      Math.abs(old.weight-current.weight)>1e-9||!Number.isInteger(n)||n<16||n!==a.journeys?.samples||
      n!==current.journeys?.samples||old.target?.id!==current.target?.id||
      ![old,current].every(row=>Number.isInteger(row.journeys?.completed)&&row.journeys.completed>=0&&row.journeys.completed<=n&&
        Number.isInteger(row.target?.visits)&&row.target.visits>=8&&row.target.visits<=n&&
        Number.isInteger(row.target.sVictories)&&row.target.sVictories>=0&&row.target.sVictories<=row.target.visits&&
        Number.isInteger(row.target.flagshipSunk)&&row.target.flagshipSunk>=0&&row.target.flagshipSunk<=row.target.visits))return null;
    matched.push({old,current,n});
  }
  if(Math.abs(x.reduce((sum,row)=>sum+row.weight,0)-1)>1e-8)return null;
  return matched;
}
function preservesBranchOutcomes(before,after){
  const multi=(before?.diagnostics?.branches?.length||0)>1||(after?.diagnostics?.branches?.length||0)>1;
  if(!multi)return !before?.diagnostics?.branchUncertain&&!after?.diagnostics?.branchUncertain;
  const rows=matchingBranches(before,after);if(!rows)return false;
  return rows.every(({old,current})=>current.journeys.completed>=old.journeys.completed-1&&
    current.target.sVictories>=old.target.sVictories-1&&current.target.flagshipSunk>=old.target.flagshipSunk-1);
}

function balancedHybridImprovement({store,beforeReport,afterReport,option,landBases,before,after,parity=preservesEnrouteParity}){
  if(!hybridGain(store,beforeReport?.scheme,afterReport?.scheme)||!comparison.valid(before)||!comparison.valid(after))return false;
  const a=before.diagnostics,b=after.diagnostics,n=a.journeys.samples;
  if(n!==b.journeys.samples||a.target.id!==b.target.id||a.target.visits<8||b.target.visits<8||
    !preservesBranchOutcomes(before,after))return false;
  const x=comparison.outcomes(before),y=comparison.outcomes(after),epsilon=1e-9;
  if(!x||!y||x.key!==y.key||!Number.isFinite(x.flagshipSunk)||!Number.isFinite(y.flagshipSunk))return false;
  const s=(y.sVictory-x.sVictory)*n,flag=(y.flagshipSunk-x.flagshipSunk)*n;
  if((y.arrivals-x.arrivals)*n < -1-epsilon||s<1-epsilon||flag<1-epsilon||s+flag<3-epsilon)return false;
  return parity(store,beforeReport,afterReport,option,landBases);
}
module.exports={hybridGain,maintainsParity,preservesEnrouteParity,matchingBranches,preservesBranchOutcomes,balancedHybridImprovement};
