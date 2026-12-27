'use strict';
// Prepared equipment must be available outside ships and airbases when the
// reward is claimed. Never infer readiness from an incomplete ownership view.
function factoryEquipmentProgress(cost,state,secretarySlots){
  const info=state?.info,items=info?.equips,ships=info?.ships,bases=info?.airbase;
  if(cost?.selector?.names?.length&&!cost.selector.masterIds?.length){
    const masters=state?.const?.$equips;if(!masters||typeof masters!=='object')return null;
    const ids=Object.entries(masters).filter(([,master])=>cost.selector.names.includes(master?.api_name)).map(([id])=>Number(id)).filter(Number.isSafeInteger);
    if(ids.length!==cost.selector.names.length)return null;
    return factoryEquipmentProgress({...cost,selector:{masterIds:ids}},state,secretarySlots);
  }
  if(!items||typeof items!=='object'||!cost?.selector?.masterIds?.length||cost.selector.type2Ids?.length)return null;
  const valid=item=>!item||!cost.selector.masterIds.includes(Number(item.api_slotitem_id))||
    (cost.state?.locked!==false||Number.isSafeInteger(item.api_locked))&&
    (!cost.state?.improvement||Number.isSafeInteger(item.api_level))&&(!cost.state?.proficiency||Number.isSafeInteger(item.api_alv));
  const matches=item=>item&&cost.selector.masterIds.includes(Number(item.api_slotitem_id))&&
    (cost.state?.locked!==false||item.api_locked===0)&&
    ['improvement','proficiency'].every(key=>{
      const requirement=cost.state?.[key];if(!requirement)return true;
      const value=key==='improvement'?item.api_level:item.api_alv;
      return Number.isSafeInteger(value)&&(requirement.exact==null||value===requirement.exact)&&
        (requirement.min==null||value>=requirement.min)&&(requirement.max==null||value<=requirement.max);
    });
  if(cost.placement?.role==='secretary'){
    const shipId=info?.fleets?.[0]?.api_ship?.[0],ship=ships?.[shipId],slots=secretarySlots??ship?.api_slot,index=cost.placement.slotIndex;
    if(!Array.isArray(slots)||index!=null&&!Number.isSafeInteger(index))return null;
    const ids=cost.placement.slotIndices?.map(i=>slots[i])??(index==null?slots.slice(cost.placement.startSlotIndex||0):[slots[index]]);
    if(ids.some(id=>id>0&&(!items[id]||!valid(items[id]))))return null;
    const count=cost.placement.only&&slots.some((id,i)=>i!==index&&id>0)?0:[...new Set(ids)].filter(id=>id>0&&matches(items[id])).length;
    return {count,total:cost.quantity,known:true,complete:count>=cost.quantity,placement:true};
  }
  if(cost.placement&&cost.placement.location!=='not-airbase'||!ships||typeof ships!=='object'||!Array.isArray(bases)||
    Object.values(ships).some(ship=>!Array.isArray(ship.api_slot))||bases.some(base=>!Array.isArray(base.api_plane_info))||
    Object.values(items).some(item=>!valid(item))||info.airbaseRelocations!=null&&!Array.isArray(info.airbaseRelocations))return null;
  const occupied=new Set();
  for(const ship of Object.values(ships)){for(const id of ship.api_slot||[])if(id>0)occupied.add(Number(id));if(ship.api_slot_ex>0)occupied.add(Number(ship.api_slot_ex));}
  for(const base of bases)for(const plane of base.api_plane_info||[])if(plane.api_slotid>0)occupied.add(Number(plane.api_slotid));
  for(const row of info.airbaseRelocations||[])if(row.itemId>0)occupied.add(Number(row.itemId));
  const count=Object.entries(items).filter(([id,item])=>!occupied.has(Number(id))&&matches(item)).length;
  return {count,total:cost.quantity,known:true,complete:count>=cost.quantity};
}

// Slot numbers in the quest catalog are one-based. Use the same readiness
// check when observing the request and when rendering the current flagship.
function factoryPlacement(goal,state,scheme){
  let slots;
  if(scheme){
    if(scheme.fleet===1)slots=scheme.ships[0]?.slots||[];
    else{
      // Another fleet cannot supply the secretary. Do not count equipment
      // or a flagship that would leave the first fleet in this plan.
      const id=state.info?.fleets?.[0]?.api_ship?.[0];
      if(scheme.ships.some(ship=>ship?.id===id))slots=[];
      else{
        const used=new Set(scheme.ships.flatMap(ship=>[...ship?.slots||[],ship?.ex]));
        slots=state.info?.ships?.[id]?.api_slot?.map(item=>used.has(item)?-1:item);
      }
    }
  }
  const improvement=goal.level!=null?{exact:goal.level}:goal.levelMin!=null?{min:goal.levelMin}:null;
  return factoryEquipmentProgress({selector:{masterIds:[goal.masterId]},quantity:goal.slots.length,
    state:{locked:false,improvement},placement:{role:'secretary',slotIndices:goal.slots.map(n=>n-1)}},state,slots);
}
module.exports={factoryEquipmentProgress,factoryPlacement};
