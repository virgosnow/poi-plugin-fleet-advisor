'use strict';
const {rewardItemId,equipmentRewards}=require('../../domain/quests/reward_items');
const materialIndex={1:5,2:4,3:6,4:7,31:0,32:1,33:2,34:3};
function equipmentOwnedCount(store,masterId){
  const inventory=store?.info?.equips,id=Number(masterId);
  if(!Number.isSafeInteger(id)||id<1||!inventory||typeof inventory!=='object'||Array.isArray(inventory))return null;
  return Object.values(inventory).reduce((count,item)=>count+(Number(item?.api_slotitem_id)===id?1:0),0);
}
function rewardOwnedCount(store,id){
  if(!Number.isSafeInteger(id)||id<1)return null;
  if(equipmentRewards[id])return equipmentOwnedCount(store,equipmentRewards[id].equipmentMasterId);
  if(id===44){const value=store?.info?.basic?.api_fcoin;return Number.isSafeInteger(value)&&value>=0?value:null;}
  if(Object.hasOwn(materialIndex,id)){
    const resources=store?.info?.resources,value=Array.isArray(resources)?resources[materialIndex[id]]:undefined;
    return Number.isSafeInteger(value)&&value>=0?value:null;
  }
  const items=store?.info?.useitems;
  if(!items||typeof items!=='object'||Array.isArray(items))return null;
  const row=items[id];if(row==null)return 0;
  const value=row?.api_count;
  return Number.isSafeInteger(value)&&value>=0?value:null;
}
module.exports={rewardItemId,rewardOwnedCount,equipmentOwnedCount};
