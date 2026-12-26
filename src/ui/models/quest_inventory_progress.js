'use strict';
const {inventory}=require('../../domain/routes/saury');

// Current inventory is not accumulated quest progress and can decrease.
function sauryProgress(goal,state){
  if(goal?.kind!=='sauryInventory'||!Number.isSafeInteger(goal.quantity)||goal.quantity<=0)return null;
  const count=inventory(state),total=goal.quantity;
  return {count,total,known:count!==null,complete:count!==null&&count>=total};
}
const {factoryEquipmentProgress,factoryPlacement}=require('../../domain/quests/factory_equipment');
const {rewardOwnedCount}=require('./reward_inventory');
const {goalLabel}=require('../../domain/quests/quest_requirements');
const materials={dev:3,build:2,saury:68,newArmament:94,airArmament:77,arsenal:104};
function factoryGoalRows(goal,state){
  const unknown=total=>({count:0,total,known:false,complete:false});
  if(goal.kind==='factoryEquip')return [{...goal,inventory:factoryPlacement(goal,state)??unknown(goal.slots.length)}];
  if(goal.kind!=='factoryPrepare')return [goal];
  return goal.items.map(item=>{
    const single={...goal,items:[item]},total=item.quantity;
    let inventory;
    if(item.masterId){
      inventory=factoryEquipmentProgress({selector:{masterIds:[item.masterId]},quantity:total,
        state:{locked:false,improvement:item.levelMin!=null?{min:item.levelMin}:null}},state);
    }else{
      const count=rewardOwnedCount(state,item.useItemId??materials[item.key]);
      if(count!==null)inventory={count,total,known:true,complete:count>=total};
    }
    return {...single,label:goalLabel(single),inventory:inventory??unknown(total)};
  });
}
module.exports={sauryProgress,factoryEquipmentProgress,factoryGoalRows};
