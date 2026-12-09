'use strict';
const {stats,draftStats}=require('../../application/models/ship_stats');
const attributeMotion=require('./ship_attribute_motion');
// Subtract the same hull's unequipped panel, so the displayed delta includes
// raw equipment and known ship/equipment synergies for the selected draft.
function statsWithEquipment(store,entry){
  const total=draftStats(store,entry);
  if(!Array.isArray(entry?.slots))return total;
  const bare=draftStats(store,{...entry,slots:entry.slots.map(()=>-1),ex:-1});
  return total.map((row,index)=>{
    const base=bare[index]?.value;
    // Luck projection does not currently model equipment luck bonuses.
    if(row.label==='运'||!Number.isFinite(row.value)||!Number.isFinite(base))return row;
    return {...row,equipmentContribution:row.value-base};
  });
}
function value(h,row){
  const delta=row.equipmentContribution,hasDelta=Number.isFinite(delta)&&delta!==0;
  const signed=delta>0?`+${delta}`:String(delta);
  return h('dd',null,row.value??'—',hasDelta?h('span',{className:'paa-fleet-stat-contribution','data-tone':delta>0?'positive':'negative'},`（${signed}）`):null);
}
function toggle(setDetails,id,event){
  const card=event?.currentTarget?.closest?.('.paa-wb-ship');
  const expanding=event?.currentTarget?.getAttribute?.('aria-expanded')!=='true';
  if(card)attributeMotion.prepare(card,expanding);
  setDetails(previous=>({...previous,[id]:!previous[id]}));
}
function retainDetails(previous,slots){
  const active=new Set((slots||[]).filter(Boolean).map(slot=>String(slot.id)));
  const keys=Object.keys(previous);
  return keys.every(id=>active.has(id))?previous:Object.fromEntries(keys.filter(id=>active.has(id)).map(id=>[id,previous[id]]));
}
// Keep the last visible draft during the closing transition without recalculating
// hidden cards. An expanded card always refreshes from its current draft.
function displayStats(cache,store,entry,open){
  if(open){const values=statsWithEquipment(store,entry);cache.set(entry.id,values);return values;}
  return cache.get(entry.id)||stats(store?.info?.ships?.[entry.id]);
}
function displayCurrentStats(cache,store,id,open,observed){
  const ship=store?.info?.ships?.[id];
  if(open&&Array.isArray(ship?.api_slot)){
    const values=statsWithEquipment(store,{id,slots:ship.api_slot,ex:ship.api_slot_ex});cache.set(id,values);return values;
  }
  return cache.get(id)||observed||stats(ship);
}
function retainStats(cache,slots){
  const active=new Set(slots.filter(Boolean).map(slot=>slot.id));
  for(const id of cache.keys())if(!active.has(id))cache.delete(id);
}
module.exports={stats,draftStats,statsWithEquipment,value,toggle,retainDetails,displayStats,displayCurrentStats,retainStats};
