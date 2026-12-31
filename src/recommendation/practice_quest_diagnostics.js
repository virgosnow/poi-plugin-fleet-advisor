'use strict';
const {createFleetRequirementEvaluator}=require('../domain/quests/fleet_requirements');
const filters=require('../config/recommendation_filters');
const {shipFamilyKey}=require('./context');

// Only inspect mandatory named-ship rules. An anyOf branch is not mandatory,
// so treating one of its alternatives as missing would mislead the player.
function namedRules(node){
  if(!node||typeof node!=='object'||node.anyOf)return [];
  if(Array.isArray(node.allOf))return node.allOf.flatMap(namedRules);
  return node.kind==='count'&&node.selector?.kind==='ship'&&node.selector.name&&Number(node.min)>0?[node]:[];
}
function excludedFleetShips(store,quests,ctx,roster,settings,{restrictedPool=false,selected=new Set(),required=[]}={}){
  if(!settings.excludeFleetShips)return [];
  const evaluate=createFleetRequirementEvaluator(store),reasons=filters.structuredEvaluator(store,'practice',settings,ctx.fleet);
  const eligible=new Set(roster.map(row=>row.id)),results=[],seen=new Set();
  for(const rule of quests.flatMap(quest=>namedRules(quest.fleet))){
    // Check the selector without positions: the question here is whether a
    // suitable hull exists at all, not whether it fits the current slot.
    const match=row=>evaluate({allOf:[{kind:'count',selector:rule.selector,min:1}]},[{id:row.id}],ctx.fleet).status;
    const rows=[...ctx.byId.values()].map(row=>({row,status:match(row)}));
    const matching=rows.filter(item=>item.status!=='unmet');
    const available=new Set(matching.filter(item=>eligible.has(item.row.id)).map(item=>shipFamilyKey(item.row)));
    if(available.size>=Number(rule.min))continue;
    const blocked=matching.filter(({row,status})=>{
      if(status!=='met'||eligible.has(row.id)||ctx.excluded.includes(row.id)||restrictedPool&&!selected.has(row.id))return false;
      if(Number(row.ship.api_lv)===99&&!required.includes(row.id)&&!selected.has(row.id))return false;
      const why=reasons(row.id);
      return why.length===1&&why[0].code==='fleetShips';
    });
    const possible=new Set([...available,...blocked.map(item=>shipFamilyKey(item.row))]);
    if(possible.size<Number(rule.min))continue;
    for(const {row} of blocked){
      const fleet=(store.info.fleets||[]).findIndex((team,index)=>index+1!==ctx.fleet&&
        Array.isArray(team.api_mission)&&Number(team.api_mission[0])===0&&(team.api_ship||[]).includes(row.id));
      if(fleet<0||seen.has(row.id))continue;
      seen.add(row.id);results.push({id:row.id,masterId:Number(row.ship.api_ship_id),name:row.name,level:row.level,fleet:fleet+1,
        requirementKey:JSON.stringify([rule.selector,rule.min,rule.positions||null,...Number(rule.min)>1?[row.id]:[]]),
        ...Array.isArray(rule.positions)?{positions:rule.positions}: {}});
    }
  }
  return results;
}
module.exports={excludedFleetShips};
