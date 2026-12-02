'use strict';
const {canEquip}=require('../domain/fleet/equipment_rules');
const enemyLoadout=require('../domain/combat/practice_enemy_loadout');
const enemyAir=require('../domain/combat/practice_enemy_air');

// Automatic practice outfits avoid aircraft that attack (and can be wiped by
// anti-air fire). This does not alter aircraft explicitly held by the player.
function usableEquipment(inventory){
  return inventory.filter(({master})=>{
    const type=Number(master?.api_type?.[2]);
    return ![7,8,11,25,26,57,58,91].includes(type)&&!(type===41&&Number(master?.api_tais||0)>0);
  });
}

// Opponent equipment is hidden. This is conditional on the existing reference
// outfit, never a claim about the actual opponent. Only stop fitting for day
// spotting when even an intentionally optimistic fighter bound falls short.
function canConsiderDaySpotting(store,scheme,inventory,enemy){
  if(!enemy?.known)return true;
  try{
    const reference=enemyLoadout.generate(store,enemy);
    const air=enemyAir.estimate(store,scheme,reference);
    if(air.status!=='estimated'||!Number.isFinite(air.enemyAirPower?.min)||air.enemyAirPower.min<=0||!Number.isFinite(air.ownAirPower?.max))return true;
    const fighters=inventory.filter(item=>[6,45,56].includes(Number(item.master?.api_type?.[2])));
    let maxAA=0;
    for(const item of fighters){
      const aa=Number(item.master?.api_tyku),star=Number(store.info.equips[item.id]?.api_level||0);
      if(!Number.isFinite(aa)||!Number.isFinite(star)||star<0)return true;
      maxAA=Math.max(maxAA,aa+0.2*star);
    }
    let upper=air.ownAirPower.max;
    for(const entry of scheme.ships){
      const ship=store.info.ships[entry.id],master=store.const.$ships[ship?.api_ship_id];
      if(!master||!Array.isArray(master.api_maxeq))return true;
      for(let slot=0;slot<entry.slots.length;slot++){
        const count=Number(master.api_maxeq[slot]);
        if(!Number.isFinite(count)||count<0)return true;
        if(count===0||!fighters.length)continue;
        if(fighters.some(item=>canEquip(store,entry.id,item.id,slot)))
          // Assume the best fighter can be duplicated in every legal slot at
          // maximum proficiency, even on top of held aircraft. This is an
          // overestimate; it must not rule out a reachable air advantage.
          upper+=Math.floor(maxAA*Math.sqrt(count)+22+Math.sqrt(12));
      }
    }
    return upper>=1.5*air.enemyAirPower.min;
  }catch(_){return true;}
}
module.exports={usableEquipment,canConsiderDaySpotting};
