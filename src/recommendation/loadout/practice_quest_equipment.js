'use strict';
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {factoryPlacement}=require('../../domain/quests/factory_equipment');

// Only reserve gear for selected quests. These locks belong to this fit,
// never to the user's draft or the game's equipment lock state.
function fitPracticeQuestEquipment(store,scheme,inventory,held,goals){
  const fail=message=>{throw Object.assign(Error(message),{code:'PRACTICE_QUEST_EQUIPMENT'});};
  if(scheme.fleet!==1){
    if(goals.some(goal=>!factoryPlacement(goal,store,scheme)?.complete))
      fail('请切换到第一舰队补全，或先在第一舰队旗舰装好任务装备并保留该舰和装备');
    return;
  }
  const flag=scheme.ships[0],lock=held.find(row=>row.id===flag.id);
  const keep={...lock?.keep},used=new Set(scheme.ships.flatMap(row=>[...row.slots,row.ex]).filter(id=>id>0));
  const current=store.info.ships[flag.id].api_slot;
  for(const goal of goals)for(const slot of goal.slots){
    const k=slot-1;
    if(k>=flag.slots.length)fail('旗舰普通装备槽不足，请换用符合演习任务要求的旗舰');
    const fits=row=>{
      const item=store.info.equips[row.id];
      return item.api_slotitem_id===goal.masterId&&item.api_locked===0&&
        (goal.level==null||item.api_level===goal.level)&&(goal.levelMin==null||item.api_level>=goal.levelMin)&&
        canEquip(store,flag.id,row.id,k)&&(!row.sourceShipId||row.sourceShipId===flag.id||acceptsOtherSlot(store,flag.id,row.id,k));
    };
    if(keep[k]){
      if(!inventory.some(row=>row.id===flag.slots[k]&&fits(row)))
        fail('旗舰保留的装备与演习任务冲突，请检查指定槽位和上锁状态');
      continue;
    }
    const choices=inventory.filter(row=>!used.has(row.id)&&fits(row));
    const selected=choices.find(row=>row.id===current[k])||choices.find(row=>!row.sourceShipId)||
      choices.find(row=>row.sourceShipId===flag.id)||choices[0];
    if(!selected)fail('无法为旗舰配齐演习任务装备，请检查未上锁的装备数量、借用设置和旗舰可用槽位');
    flag.slots[k]=selected.id;used.add(selected.id);keep[k]=true;
  }
  if(lock)lock.keep=keep;
  else held.push({id:flag.id,keep});
}
module.exports={fitPracticeQuestEquipment};
