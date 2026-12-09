'use strict';
const {baseInventory}=require('../domain/fleet/land_base_inventory');
const unsafe=message=>Object.assign(new Error(message),{code:'LAND_BASE_RECOVERY_STATE'});

// Only a verified base operation can advance this checkpoint. A retry must
// not adopt unrelated inventory, fleet, action-mode or relocation changes.
function createLandBaseRecoveryGuard(getStore){
  const fleetState=()=>{
    const info=getStore().info;
    if(!info?.ships||!info?.equips)throw unsafe('舰队或装备资料不完整');
    return JSON.stringify([info.fleets,Object.entries(info.ships).map(([id,ship])=>[id,ship.api_ship_id,ship.api_slot,ship.api_slot_ex]),
      Object.entries(info.equips).map(([id,item])=>[id,item.api_slotitem_id,item.api_level||0,item.api_alv||0])]);
  };
  const fleet=fleetState(),validateFleet=()=>{if(fleetState()!==fleet)throw unsafe('舰队或装备状态已变化，停止恢复');};
  const state=()=>{
    const store=getStore(),inventory=baseInventory(store.info),rows=store.info.airbase;
    if(store.airbaseSync?.relocationsComplete!==true)throw unsafe('基地转场状态尚未完整同步');
    if(!inventory||!Array.isArray(rows)||!Array.isArray(store.info.airbaseRelocations))throw unsafe('基地库存资料不完整');
    const ids=store.info.airbaseRelocations.map(row=>row?.itemId);
    if(ids.some(id=>!Number.isSafeInteger(id)||id<=0)||new Set(ids).size!==ids.length)throw unsafe('基地转场状态不明');
    const modes=rows.map(row=>({area:row.api_area_id,base:row.api_rid,mode:row.api_action_kind,name:row.api_name??null}))
      .sort((a,b)=>a.area-b.area||a.base-b.base);
    if(modes.some(row=>!Number.isInteger(row.mode)))throw unsafe('基地行动状态不明');
    return {inventory,modes,relocations:structuredClone(store.info.airbaseRelocations)};
  };
  let expected=state();const pendingRelocations=new Set();
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function acceptRelocations(actual){
    const before=expected.relocations.map(row=>JSON.stringify(row)),after=actual.relocations.map(row=>JSON.stringify(row));
    for(const value of before){const at=after.indexOf(value);if(at<0)throw unsafe('基地转场状态意外变化');after.splice(at,1);}
    const added=after.map(value=>JSON.parse(value).itemId);
    if(new Set(added).size!==added.length||added.some(id=>!pendingRelocations.has(id)))throw unsafe('基地转场状态意外变化');
    for(const row of actual.relocations)pendingRelocations.delete(row.itemId);
  }
  function validate(){
    validateFleet();const actual=state();
    if(!same(actual.inventory,expected.inventory)||!same(actual.modes,expected.modes))throw unsafe('基地航空队状态已变化，停止恢复');
    acceptRelocations(actual);expected=actual;
  }
  function checkpoint({inventory,operation,area,base}){
    validateFleet();const actual=state();
    if(!same(actual.inventory,inventory))throw unsafe('基地库存与已确认结果不一致');
    if(!operation||!['set','swap','crossSwap','mode'].includes(operation.kind))throw unsafe('基地操作检查点无效');
    if(operation.kind==='crossSwap'){
      const expectedInventory=structuredClone(expected.inventory),destination=expectedInventory.find(row=>row.area===area&&row.base===base),
        source=expectedInventory.find(row=>row.area===area&&row.base===operation.sourceBase);
      const left=destination?.slots.find(row=>row.slot===operation.slotId),right=source?.slots.find(row=>row.slot===operation.sourceSlotId);
      if(!left||!right||base===operation.sourceBase||left.item!==operation.previousId||right.item!==operation.itemId||left.state!==1||right.state!==1)
        throw unsafe('跨队飞机交换检查点无效');
      [left.item,right.item]=[right.item,left.item];
      if(!same(actual.inventory,expectedInventory))throw unsafe('跨队飞机交换结果不一致');
    }
    const modes=structuredClone(expected.modes);
    if(operation.kind==='mode'){
      const row=modes.find(item=>item.area===area&&item.base===base);if(!row)throw unsafe('基地行动状态不明');row.mode=operation.mode;
    }
    if(!same(actual.modes,modes))throw unsafe('基地行动状态或名称意外变化');
    if(operation.kind==='set'){
      if(!Number.isInteger(operation.slotId)||operation.slotId<1||operation.slotId>4||!Number.isSafeInteger(operation.itemId)||operation.itemId<=0||
        !Number.isSafeInteger(operation.previousId)||operation.previousId<0)throw unsafe('基地飞机检查点无效');
      if(operation.previousId>0)pendingRelocations.add(operation.previousId);
      const placed=actual.inventory.find(row=>row.area===area&&row.base===base)?.slots.find(row=>row.slot===operation.slotId);
      if(!placed||placed.item!==operation.itemId||![1,2].includes(placed.state))throw unsafe('基地飞机检查点与目标不一致');
      if(placed&&placed.item===operation.itemId&&placed.state===2)pendingRelocations.add(operation.itemId);
    }
    acceptRelocations(actual);
    expected=actual;
  }
  return {validate,checkpoint,inventory:()=>structuredClone(expected.inventory)};
}
module.exports={createLandBaseRecoveryGuard};
