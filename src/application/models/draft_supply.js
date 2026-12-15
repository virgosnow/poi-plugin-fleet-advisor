'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {aircraftCapacity}=require('../../domain/combat/ship_mechanisms');

const nonnegative=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const slotId=value=>Number.isSafeInteger(value)&&value>=-1?value:null;

// Return null for missing equipment data, false for an empty or non-aircraft
// slot, and true for aircraft. The capacity helper is the shared type authority.
function aircraft(store,id,master,slot){
  if(id===null)return null;
  if(id<=0)return false;
  const item=store?.info?.equips?.[id];
  const equipment=store?.const?.$equips?.[item?.api_slotitem_id];
  if(!Array.isArray(equipment?.api_type)||!Number.isInteger(equipment.api_type[2]))return null;
  return aircraftCapacity(master,equipment,slot)!==undefined;
}

// This is an observation of the selected owned hulls, not an estimate of
// supply after applying a draft. In particular, a changed aircraft slot has
// no observed plane count for the proposed loadout.
function draftSupply(store,slots){
  let low=false,unknown=false,found=false;
  if(!Array.isArray(slots))return {state:'unknown'};
  for(const entry of slots){
    if(!entry)continue;
    found=true;
    if(!Number.isSafeInteger(entry.id)||entry.id<=0){unknown=true;continue;}
    const ship=store?.info?.ships?.[entry.id],master=ownedShipMaster(store,ship);
    if(!ship||!master){unknown=true;continue;}
    for(const [current,max] of [[ship.api_fuel,master.api_fuel_max],[ship.api_bull,master.api_bull_max]]){
      if(!nonnegative(current)||!nonnegative(max))unknown=true;
      else if(current<max)low=true;
    }
    const count=master.api_slot_num;
    if(!Number.isSafeInteger(count)||count<0||!Array.isArray(entry.slots)||!Array.isArray(ship.api_slot)){
      unknown=true;continue;
    }
    for(let i=0;i<count;i++){
      const planned=slotId(entry.slots[i]),observed=slotId(ship.api_slot[i]);
      const plannedAircraft=aircraft(store,planned,master,i);
      const observedAircraft=planned===observed?plannedAircraft:aircraft(store,observed,master,i);
      if(plannedAircraft===null||observedAircraft===null){unknown=true;continue;}
      if(planned!==observed){
        if(plannedAircraft||observedAircraft)unknown=true;
        continue;
      }
      if(!plannedAircraft)continue;
      const item=store.info.equips[planned],equipment=store.const.$equips[item.api_slotitem_id];
      const capacity=aircraftCapacity(master,equipment,i),current=ship.api_onslot?.[i];
      // Supply treats type 41 aircraft as a single aircraft, independently of the
      // normal slot capacity; still require the capacity observation to exist.
      if(!nonnegative(capacity)||!nonnegative(current))unknown=true;
      else if(current<(equipment.api_type[2]===41?1:capacity))low=true;
    }
  }
  return {state:low?'low':unknown||!found?'unknown':'full'};
}

// Only collect data affecting the calculation, so polling doesn't serialize the
// complete live store. Include raw arrays because poi may mutate them in place.
function supplySignature(store,slots){
  if(!Array.isArray(slots))return JSON.stringify(null);
  return JSON.stringify(slots.map(entry=>{
    if(!entry)return null;
    const ship=store?.info?.ships?.[entry.id],master=store?.const?.$ships?.[ship?.api_ship_id];
    const gear=id=>{
      const item=store?.info?.equips?.[id],equipment=store?.const?.$equips?.[item?.api_slotitem_id];
      return [id,item?.api_slotitem_id,equipment?.api_type?.[2]];
    };
    return [entry.id,Array.isArray(entry.slots)?entry.slots.map(gear):null,ship&&[ship.api_ship_id,ship.api_fuel,ship.api_bull,
      Array.isArray(ship.api_slot)?ship.api_slot.map(gear):null,ship.api_onslot,ship.api_onslot_max],master&&[master.api_fuel_max,
      master.api_bull_max,master.api_slot_num,master.api_maxeq]];
  }));
}

module.exports={draftSupply,supplySignature};
