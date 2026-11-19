'use strict';
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const {combatBonuses}=require('../../domain/combat/equipment_bonuses');
const {bonus:aswBonus}=require('../../domain/combat/opening_asw');
const stats=[['firePower','火力'],['torpedo','雷装'],['bomber','爆装'],['antiAir','对空'],
  ['asw','对潜'],['scout','索敌'],['accuracy','命中'],['avoid','回避'],['armor','装甲']];

// Compare the complete prospective loadout with the same loadout without this
// slot. This captures both direct bonuses and synergy that depends on the
// item; synergy can therefore appear on more than one participating item.
function equipmentBlueBonus(store,context){
  if(!context||!store?.info?.ships?.[context.shipId]||!store?.info?.equips?.[context.equipmentId]||!Array.isArray(context.slots))return null;
  const {slot,equipmentId}=context;
  if(slot!=='ex'&&(!Number.isInteger(slot)||slot<0||slot>=context.slots.length))return null;
  const fitted={slots:context.slots.slice(),ex:context.ex??-1};
  if(slot==='ex')fitted.ex=equipmentId;else fitted.slots[slot]=equipmentId;
  const removed={slots:fitted.slots.slice(),ex:fitted.ex};
  if(slot==='ex')removed.ex=-1;else removed.slots[slot]=-1;
  try{
    const full=projectShip(store,context.shipId,fitted),empty=projectShip(store,context.shipId,removed);
    const withGear=combatBonuses(store,full),without=combatBonuses(store,empty);
    const aswItems=target=>target.items.map(e=>({id:Number(e.instance?.api_slotitem_id),level:e.instance?.api_level??0,
      type:e.type,master:e.master,raw:e.master?Number(e.master.api_tais||0):null}));
    const withAsw=aswBonus(store,full,aswItems(full)),withoutAsw=aswBonus(store,empty,aswItems(empty));
    const values=stats.map(([key,label])=>({label,value:key==='asw'?withAsw.value-withoutAsw.value:withGear[key]-without[key],
      known:key==='asw'?withAsw.known&&withoutAsw.known:withGear.known&&without.known}));
    return {values:values.filter(row=>row.known&&Number.isFinite(row.value)&&row.value!==0),known:values.every(row=>row.known)};
  }catch(_){return null;}
}
module.exports={equipmentBlueBonus};
