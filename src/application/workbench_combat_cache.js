'use strict';
const crypto=require('node:crypto');
const plans=require('../domain/routes/route_plans');
const {encounterStage}=require('../domain/combat/encounter_stage');

// Only the displayed fleet, its old and planned equipment, and the selected
// base planes affect this assessment. Master tables are included as values:
// enemy aircraft lookup and ship remodel/bonus rules can use the whole table.
// This is an in-memory cache, so plugin reload automatically changes version.
function key({store,report,option,dirty=false,landBases,cacheVersion,bypassCache=false,samples}={}){
  if(bypassCache||dirty||!store?.info||!store.const||!report?.valid||!report.route?.area||
    !report.scheme?.ships?.length||!option||option.phase&&option.phase!==report.route.phase)return null;
  try{
    const items=new Set(),ships=report.scheme.ships.map(entry=>{
      const ship=store.info.ships?.[entry.id];
      for(const id of [...entry.slots||[],entry.ex,...ship?.api_slot||[],ship?.api_slot_ex])if(Number(id)>0)items.add(Number(id));
      return [entry.id,ship||null];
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
      option.key??null,option.phase??null,!!option.fallback,plans.optionPaths(option),landBases??null,cacheVersion??null,samples??null,
      encounterStage(store,area,report.route.phase),ships,
      [...items].sort((a,b)=>a-b).map(id=>[id,store.info.equips?.[id]??null]),
      activeBases?[store.info.airbase,store.info.airbaseRelocations,store.airbaseSync,ownership]:null,
      [store.const.$ships,store.const.$equips,store.const.$shipTypes,store.const.$equipShip,
        store.const.$exslotEquips,store.const.$exslotEquipShips,store.const.$exslotEquipLimits],store.selectorTables??null];
    return crypto.createHash('sha256').update(JSON.stringify(dependencies)).digest('hex');
  }catch(_){return null;}
}
class WorkbenchCombatCache{
  constructor(limit=64){this.limit=limit;this.values=new Map();}
  get(input){const id=key(input);return id?this.getKey(id):null;}
  getKey(id){if(!this.values.has(id))return null;const result=this.values.get(id);
    this.values.delete(id);this.values.set(id,result);return JSON.parse(result);}
  putKey(id,result){
    // Timeouts, partial inputs and other failures should be retried, not
    // turned into permanent predictions for an otherwise unchanged draft.
    if(!id||result?.status!=='estimated')return;
    this.store(id,result);
  }
  putSelection(id,selection){
    if(id&&!selection.incomplete&&selection.assessment?.status==='estimated')this.store(id,selection);
  }
  store(id,result){
    this.values.delete(id);this.values.set(id,JSON.stringify(result));
    while(this.values.size>this.limit)this.values.delete(this.values.keys().next().value);
  }
  clear(){this.values.clear();}
}
module.exports={key,WorkbenchCombatCache};
