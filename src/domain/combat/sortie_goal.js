'use strict';
const {unlockGoal}=require('../routes/target_nodes');
const {getEncounter}=require('../../shared/route_data');

// Resolve the selected destination, never inherit the active gauge's rule
// for an unrelated node. A confirmed clear goes back to ordinary S runs.
function gaugeGoal(route,destination){
  if(!route?.area||!destination)return 'balanced';
  let map;
  try{map=getEncounter(route.area);}
  catch(e){if(e.code==='MODULE_NOT_FOUND')return 'balanced';throw e;}
  const {gauges}=map;
  const gauge=gauges?.find(g=>g.bossNode===destination);
  if(gauge?.mechanism==='arrival')return 'arrival';
  if(!gauge||['after','priorCleared'].includes(route.encounterStage))return 'balanced';
  if(gauge.mechanism==='transport')return require('./transport_points').isTransportGauge(map,destination,route.encounterStage,route)?'transport':'balanced';
  if(gauge.mechanism==='bossSunk'&&!route.priorGaugeCleared&&(['before','notCleared','final'].includes(route.encounterStage)||
    gauges.some(g=>g.mechanism==='transport')))return 'kill';
  return 'balanced';
}
// Classify each actual endpoint, including the fight after a pickup.
const battleKinds=new Set(['battle','nightBattle','asw','aerialRaid','aerialCombat']);
function endpointMode(area,destination){
  if(!area||!destination)return null;
  try{
    const kind=getEncounter(area).nodes?.[destination]?.kind;
    return kind?(battleKinds.has(kind)?'balanced':'arrival'):null;
  }catch(e){if(e.code==='MODULE_NOT_FOUND')return null;throw e;}
}
function scoringMode(route,option={},destination=option.nodes?.at(-1)){
  if(option.saury)return 'saury';
  if(option.resourceGoal||option.resource)return endpointMode(route?.area,destination)||'balanced';
  if((option.phase||route?.phase)==='gimmick')return unlockGoal(route?.area,destination||route?.target)?.rank==='S'?'balanced':'arrival';
  if(option.questRank==='arrival')return 'arrival';
  if(option.training||option.questRank)return 'balanced';
  const gauge=gaugeGoal(route,destination);
  if(gauge!=='balanced')return gauge;
  return endpointMode(route?.area,destination)||'balanced';
}
const isCombatMode=mode=>mode==='balanced'||mode==='kill';
function forGoal(option,goal){
  return goal?.code||goal?.rank==='arrival'?{...option,questRank:goal.rank}:option;
}
module.exports={forGoal,gaugeGoal,scoringMode,isCombatMode};
