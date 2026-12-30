'use strict';
const crypto=require('node:crypto');
const plans=require('../domain/routes/route_plans');
const {encounterStage}=require('../domain/combat/encounter_stage');
const {steelAvailable}=require('../domain/combat/jet_aviation');
const {COMPARISON,FINAL}=require('../domain/combat/forecast_samples');

// Only the displayed fleet, its old and planned equipment, and the selected
// base planes affect this assessment. Master tables are included as values:
// enemy aircraft lookup and ship remodel/bonus rules can use the whole table.
// This is an in-memory cache, so plugin reload automatically changes version.
function keys({store,report,option,dirty=false,landBases,cacheVersion,bypassCache=false,samples,adaptive=false,seed=0,conditionalTarget=false}={}){
  if(bypassCache||dirty||!store?.info||!store.const||!report?.valid||!report.route?.area||
    !report.scheme?.ships?.length||!option||option.phase&&option.phase!==report.route.phase)return null;
  try{
    const items=new Set(),ships=report.scheme.ships.map(entry=>{
      const ship=store.info.ships?.[entry.id];
      for(const id of [...entry.slots||[],entry.ex,...ship?.api_slot||[],ship?.api_slot_ex])if(Number(id)>0)items.add(Number(id));
      if(!ship)return [entry.id,null];
      const {api_nowhp,...combat}=ship;
      return [entry.id,combat];
    });
    for(const base of landBases||[])for(const slot of base.slots||[])if(Number(slot?.itemId)>0)items.add(Number(slot.itemId));
    const activeBases=landBases?.some(base=>base.targets?.some(Boolean));
    const ownership=activeBases?Object.entries(store.info.ships||{}).flatMap(([id,ship])=>{
      const held=[...ship.api_slot||[],ship.api_slot_ex].filter(item=>items.has(Number(item)));
      return held.length?[[id,held]]:[];
    }):null;
    const basic=store.info.basic||{},area=report.route.area;
    const dependencies=[{member:basic.api_member_id??null,level:basic.api_level??null,server:store.info.server??null},
      report.scheme,report.route,report.metrics?.airPower??null,
      option.key??null,option.phase??null,option.arrivalMode,option.questRank,option.bossSupport,option.routeSupport,option.tpReference,option.resourceGoal?.kind,option.training,option.saury,!!option.fallback,plans.optionPaths(option),option.adaptivePlan?.playerChoices,
      landBases?.length?landBases:null,cacheVersion??null,seed,conditionalTarget,
      encounterStage(store,area,report.route.phase),
      require('../domain/routes/map_gauge').remainingTransport(store,area,report.route.phase),ships,
      [...items].sort((a,b)=>a-b).map(id=>[id,store.info.equips?.[id]??null]),
      activeBases?[store.info.airbase,store.info.airbaseRelocations,store.airbaseSync,ownership,steelAvailable(store)]:null,
      [store.const.$ships,store.const.$equips,store.const.$shipTypes,store.const.$equipShip,
        store.const.$exslotEquips,store.const.$exslotEquipShips,store.const.$exslotEquipLimits],store.selectorTables??null];
    const id=crypto.createHash('sha256').update(JSON.stringify(dependencies)).digest('hex');
    return {key:id+':'+samples+':'+adaptive,comparison:samples===FINAL?id+':'+COMPARISON+':false':null};
  }catch(_){return null;}
}
const key=input=>keys(input)?.key||null;
class WorkbenchCombatCache{
  constructor(limit=64){this.limit=limit;this.values=new Map();}
  get(input){const id=key(input);return id?this.getKey(id):null;}
  getKey(id){if(!this.values.has(id))return null;const result=this.values.get(id);
    this.values.delete(id);this.values.set(id,result);return JSON.parse(result.value);}
  getCheckpoints(id){return id&&this.values.get(id)?.checkpoints;}
  putKey(id,result,checkpoints){
    // Timeouts, partial inputs and other failures should be retried, not
    // turned into permanent predictions for an otherwise unchanged draft.
    if(!id||result?.status!=='estimated'||result.refinementTimedOut)return;
    this.store(id,result,checkpoints);
  }
  putSelection(id,selection){
    if(id&&!selection.incomplete&&!selection.assessment?.refinementTimedOut&&selection.assessment?.status==='estimated')this.store(id,selection);
  }
  store(id,result,checkpoints){
    this.values.delete(id);this.values.set(id,{value:JSON.stringify(result),checkpoints});
    while(this.values.size>this.limit)this.values.delete(this.values.keys().next().value);
  }
  clear(){this.values.clear();}
}
module.exports={key,keys,WorkbenchCombatCache};
