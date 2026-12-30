'use strict';
const {ownedShipMaster}=require('../fleet/owned_ship_master');
// Southern Area support expeditions. Equipment can further restrict which
// attacks an aviation support fleet can actually make.
function supportTarget(id){
  return Number(id)===33?'route':Number(id)===34?'boss':null;
}
const supportLabels={shelling:'炮击支援',aviation:'航空支援',asw:'对潜支援哨戒',torpedo:'雷击支援'};
const aviationHulls=[7,11,18,16,17,6,10,22],patrolHulls=[7,16,3,21,22,17];
const groups={
  '空母系':[7,11,18], '空母系／水母／登陆舰':[7,11,18,16,17], '航战／航巡／补给舰':[10,6,22],
  '战舰／高速战舰／重巡':[8,9,12,5], '战舰系（含航战）':[8,9,10,12], '重巡系（含航巡）':[5,6],
  '搭载对潜机的轻空母':[7], '其他搭载对潜机的哨戒舰':patrolHulls, '海防舰':[1],
};
// First matching formation wins. Zero is an exclusion, positive counts are minima.
const formations={
  aviation:[{'空母系／水母／登陆舰':2},{'空母系':1,'战舰／高速战舰／重巡':0},{'航战／航巡／补给舰':2,'战舰／高速战舰／重巡':0}],
  shelling:[{'战舰系（含航战）':2},{'战舰系（含航战）':1,'重巡系（含航巡）':3},{'重巡系（含航巡）':4}],
  torpedo:[{}],
};
const goals={
  shelling:{formation:'shelling'},
  aviation:{formation:'aviation',loadout:'攻击机搭载',description:'至少 1 个有搭载的攻击机机位。',armed:s=>s.strikeSlots>0},
  asw:{formation:'aviation',loadout:'对潜哨戒编成',crew:[{'搭载对潜机的轻空母':1,'其他搭载对潜机的哨戒舰':1},{'搭载对潜机的轻空母':1,'海防舰':2}],
    description:'哨戒舰可用轻空母、水母、轻巡、练巡、补给舰或登陆舰。',armed:s=>s.aswReady===true},
  torpedo:{formation:'torpedo'},
};
const strikePlane=master=>[7,8,11,57].includes(master?.api_type?.[2]);
const patrolPlane=master=>master?.api_tais>0&&[7,8,10,11,25,26,41,45].includes(master.api_type?.[2]);
function aircraftCount(ship,master,slot,id){
  const capacity=master?.api_maxeq?.[slot]||0,current=ship.api_onslot?.[slot];
  return ship.api_slot?.[slot]===id&&Number.isFinite(current)?Math.max(0,Math.min(current,capacity)):capacity;
}
function hullCombination(types,option){
  const available=types?.slice();
  const parts=Object.entries(option).map(([estype,need])=>{
    if(!available)return {estype,need,actual:null};
    // Exclusions count the entire fleet. Positive slots share each ship only once.
    const matching=(need===0?types:available).filter(type=>groups[estype].includes(type));
    for(const type of matching.slice(0,need))available.splice(available.indexOf(type),1);
    const actual=matching.length;
    return {estype,need,actual,sat:need===0?actual===0:actual>=need};
  });
  return {parts,sat:types?parts.every(part=>part.sat):undefined};
}
function supportType(types){
  if(types.filter(t=>t===2).length<2)return null;
  return Object.keys(formations).find(key=>formations[key].some(option=>hullCombination(types,option).sat));
}
function supportArrivalPercent(target,ships){
  // Wiki base estimate, without the communication equipment reroll.
  if(!ships.length||!ships.every(ship=>ship.moraleKnown))return null;
  const escorts=ships.slice(1).filter(ship=>ship.sparkled).length;
  return Math.min(100,(target==='route'?51:86)+(ships[0].sparkled?15:0)+5*escorts);
}
function supportAssessment(missionId,ships,store,draft){
  const target=supportTarget(missionId),hullTypes=ships.map(ship=>ship.stype),type=supportType(hullTypes);
  const arrivalPercent=type?supportArrivalPercent(target,ships):null;
  let strikeSlots=0,patrolSlots=0;
  const patrolCrew=[];
  for(const {instanceId,stype} of ships){
    const ship=store.info.ships[instanceId],master=ownedShipMaster(store,ship);
    const slots=draft?.ships.find(s=>s.id===instanceId)?.slots??ship.api_slot??[];
    let patrol=false;
    slots.forEach((id,slot)=>{
      if(id<=0||!aircraftCount(ship,master,slot,id))return;
      const item=store.const.$equips[store.info.equips[id]?.api_slotitem_id];
      if(strikePlane(item)&&aviationHulls.includes(stype))strikeSlots++;
      if(patrolPlane(item)){patrolSlots++;patrol=true;}
    });
    if(patrol||stype===1)patrolCrew.push(stype);
  }
  const assessment={world:5,target,type,arrivalPercent,hullTypes,patrolCrew};
  if(type!=='aviation')return assessment;
  const aswReady=goals.asw.crew.some(option=>hullCombination(patrolCrew,option).sat);
  return {...assessment,strikeSlots,patrolSlots,aswReady};
}
const supportGoalRule=goal=>goals[Object.hasOwn(goals,goal)?goal:'shelling'];
// Seed the search with the same minimum hull combinations shown in the planner.
// Fixed ships and higher-priority formations are checked again on the assembled fleet.
function minimumSupportHulls(goal){
  const {crew,formation}=supportGoalRule(goal);
  return (crew||formations[formation]).map(option=>
    Object.entries(option).flatMap(([group,count])=>Array(count).fill(groups[group])));
}
function supportGoalChecks(goal,support){
  if(!Object.hasOwn(goals,goal))goal='shelling';
  const {formation,loadout,crew,description,armed}=supportGoalRule(goal);
  const order=Object.keys(formations),excluded=order.slice(0,order.indexOf(formation)).map(k=>supportLabels[k]);
  const checks=[{type:'supportFormation',goal,label:supportLabels[formation],alternatives:formations[formation],excluded,
    detail:formations[formation].map(option=>hullCombination(support?.hullTypes,option)),
    sat:support?support.type===formation:undefined}];
  if(loadout)checks.push({type:'supportLoadout',goal,label:loadout,alternatives:crew,description,
    detail:crew?.map(option=>hullCombination(support?.patrolCrew,option)),
    sat:support?support.type===formation&&armed(support):undefined});
  return checks;
}
function withSupportGoal(evaluation,goal){
  if(!evaluation?.support)return evaluation;
  const checks=evaluation.checks.filter(check=>!check.goal).concat(supportGoalChecks(goal,evaluation.support));
  return {...evaluation,checks,eligible:checks.every(c=>c.sat)};
}
module.exports={supportLabels,supportTarget,supportType,supportArrivalPercent,supportAssessment,supportGoalRule,supportGoalChecks,withSupportGoal,minimumSupportHulls,aviationHulls,patrolHulls,strikePlane,patrolPlane,aircraftCount};
