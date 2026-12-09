'use strict';
const {completeCombatLoadout,aswEscortLimit}=require('./loadout_policy');

// Existing-fleet candidates may inherit empty slots. Apply the ordinary combat
// fitting policy without replacing any equipment or changing expansion slots.
function fillFinalistEmptySlots(store,scheme,inventory,{area,profile,heldSlots=[],shipId}={}){
  const holds=new Map(heldSlots.filter(Boolean).map(entry=>[entry.id,entry.keep||{}]));
  const protectedSlots=scheme.ships.map(entry=>{
    const keep={...holds.get(entry.id),ex:true};
    entry.slots.forEach((id,k)=>{if(id>0||shipId!=null&&entry.id!==shipId)keep[k]=true;});
    return {...entry,keep};
  });
  if(!scheme.ships.some(entry=>entry.slots.some((id,k)=>id<=0&&!protectedSlots.find(s=>s.id===entry.id).keep[k])))return null;
  const fitted=completeCombatLoadout(store,scheme,inventory,{
    area,profile,asw:aswEscortLimit(profile,store)>0,heldSlots:protectedSlots
  });
  return fitted.ships.some((entry,i)=>entry.slots.some((id,k)=>id!==scheme.ships[i].slots[k]))?fitted:null;
}
module.exports={fillFinalistEmptySlots};
