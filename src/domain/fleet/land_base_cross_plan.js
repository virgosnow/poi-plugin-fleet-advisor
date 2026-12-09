'use strict';

const {baseInventory}=require('./land_base_inventory');
const {maps}=require('../../../data/sortie/land_base/maps.json');

// Plan only reciprocal, occupied-slot exchanges. This function does not
// authorize input and does not modify the store; each operation must still be
// observed and confirmed before the following operation is attempted.
function planCrossBaseSwaps(store,{area,bases}={}){
  const map=maps.find(row=>row.id===area&&row.available);
  if(!map||!Array.isArray(bases)||store?.airbaseSync?.complete!==true||store.airbaseSync.relocationsComplete!==true)
    throw Error('基地航空队资料尚未完整同步');
  const inventory=baseInventory(store.info);
  if(!inventory)throw Error('基地库存资料不完整');
  const groups=new Map(),owners=new Map(),claims=new Set(),busy=new Set((store.info.airbaseRelocations||[]).map(row=>row.itemId));
  for(const row of inventory)for(const slot of row.slots)if(slot.item>0){
    if(owners.has(slot.item))throw Error('基地飞机实例归属重复');
    owners.set(slot.item,{area:row.area,base:row.base,slot:slot.slot});
  }
  for(const base of bases){
    if(base?.areaId!==map.baseAreaId||!Number.isSafeInteger(base.rid)||base.rid<1||groups.has(base.rid)||!Array.isArray(base.slots)||base.slots.length!==4)
      throw Error('基地航空队目标资料不完整');
    const current=inventory.find(row=>row.area===map.baseAreaId&&row.base===base.rid);
    if(!current)throw Error('基地航空队库存资料不完整');
    const desired=Array.from({length:4},(_,i)=>{
      const slots=base.slots.filter(row=>row?.slotId===i+1);
      if(slots.length!==1||!Number.isSafeInteger(slots[0].itemId)||slots[0].itemId<0)throw Error('基地航空队目标槽位无效');
      const item=slots[0].itemId;if(item>0&&claims.has(item))throw Error('基地方案重复使用同一架飞机');
      if(item>0)claims.add(item);
      return item;
    });
    groups.set(base.rid,{current,desired});
  }
  const operations=[];
  for(const [rid,group] of groups){
    for(const wanted of group.desired){
      const source=owners.get(wanted);
      if(!source||source.area!==map.baseAreaId||source.base===rid)continue;
      const donor=groups.get(source.base);
      if(!donor)throw Error('跨队交换必须包含双方航空队');
      if(!Array.isArray(store.info.airbaseRelocations))throw Error('基地转场资料不完整');
      const incoming=donor.current.slots.find(slot=>slot.item===wanted);
      const outgoing=group.current.slots.find(slot=>slot.item>0&&donor.desired.includes(slot.item)&&
        !group.desired.includes(slot.item));
      if(!incoming||!outgoing||incoming.state!==1||outgoing.state!==1||busy.has(incoming.item)||busy.has(outgoing.item))
        throw Error('跨队交换需要双方已就绪的飞机');
      operations.push({kind:'crossSwap',areaId:map.baseAreaId,base:rid,slotId:outgoing.slot,
        itemId:incoming.item,previousId:outgoing.item,sourceBase:source.base,sourceSlotId:incoming.slot});
      const old=outgoing.item;outgoing.item=incoming.item;incoming.item=old;
      owners.set(wanted,{area:map.baseAreaId,base:rid,slot:outgoing.slot});
      owners.set(old,{area:map.baseAreaId,base:source.base,slot:incoming.slot});
    }
  }
  for(const [rid,group] of groups)for(const wanted of group.desired){
    const owner=owners.get(wanted);
    if(owner&&owner.area===map.baseAreaId&&owner.base!==rid)throw Error('跨队交换无法安全配对');
  }
  return {operations,inventory};
}
module.exports={planCrossBaseSwaps};
