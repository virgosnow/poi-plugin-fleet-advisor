'use strict';
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const {combatBonuses}=require('../../domain/combat/equipment_bonuses');
const {bonus:aswBonus}=require('../../domain/combat/opening_asw');
const stats=[['firePower','火力'],['torpedo','雷装'],['bomber','爆装'],['antiAir','对空'],
  ['asw','对潜'],['scout','索敌'],['accuracy','命中'],['avoid','回避'],['armor','装甲']];

// Compare the complete prospective loadout with the same loadout without this
// slot. This captures both direct bonuses and synergy that depends on the
// item; synergy can therefore appear on more than one participating item.
function createEquipmentBlueBonusReader(store,entry,slot){
  if(!entry||!store?.info?.ships?.[entry.id]||!Array.isArray(entry.slots)||
    slot!=='ex'&&(!Number.isInteger(slot)||slot<0||slot>=entry.slots.length))return ()=>null;
  const removed={slots:entry.slots.slice(),ex:entry.ex??-1};
  if(slot==='ex')removed.ex=-1;else removed.slots[slot]=-1;
  const read=state=>{
    const target=projectShip(store,entry.id,state);
    const items=target.items.map(e=>({id:Number(e.instance?.api_slotitem_id),level:e.instance?.api_level??0,
      type:e.type,master:e.master,raw:e.master?Number(e.master.api_tais||0):null}));
    return {gear:combatBonuses(store,target),asw:aswBonus(store,target,items)};
  };
  let empty;
  return equipmentId=>{
    if(!store.info.equips?.[equipmentId])return null;
    const fitted={slots:removed.slots.slice(),ex:removed.ex};
    if(slot==='ex')fitted.ex=equipmentId;else fitted.slots[slot]=equipmentId;
    try{
      empty??=read(removed);
      const full=read(fitted);
      const values=stats.map(([key,label])=>({label,value:key==='asw'?full.asw.value-empty.asw.value:full.gear[key]-empty.gear[key],
        known:key==='asw'?full.asw.known&&empty.asw.known:full.gear.known&&empty.gear.known}));
      return {values:values.filter(row=>row.known&&Number.isFinite(row.value)&&row.value!==0),known:values.every(row=>row.known)};
    }catch(_){return null;}
  };
}
function equipmentBlueBonus(store,context){
  if(!context)return null;
  return createEquipmentBlueBonusReader(store,{id:context.shipId,slots:context.slots,ex:context.ex},context.slot)(context.equipmentId);
}
module.exports={equipmentBlueBonus,createEquipmentBlueBonusReader};
