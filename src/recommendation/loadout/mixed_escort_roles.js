'use strict';
// Generate a complete alternative for the mixed 7-4 Boss route. A destroyer
// with good AA can take the fleet defence role while another retains an
// independently verified opening-ASW/night-double outfit. This proposes a
// tradeoff; the caller checks route, inventory, air and ASW before choosing.
const {isAswWeapon}=require('../../domain/combat/asw_combat');
const {antiAirCutins}=require('../../domain/combat/anti_air_cutin');
const {targetFor}=require('./combat_value');
const {coastalHybrid}=require('./asw_fitting');
const {completeCombatLoadout}=require('./loadout_policy');
function mixedEscortVariants(store,scheme,inventory,{profile,heldSlots=[]}={}){
  const hybrid=coastalHybrid(store,scheme,inventory,heldSlots,profile);
  if(!hybrid)return [];
  const holds=new Map(heldSlots.filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const results=[];
  const hybridIds=new Set(hybrid.ships.filter(row=>{
    const before=scheme.ships.find(old=>old.id===row.id);
    return before&&JSON.stringify(before.slots)!==JSON.stringify(row.slots);
  }).map(row=>row.id));
  if(hybrid.ships.some(row=>!hybridIds.has(row.id)&&antiAirCutins(targetFor(store,row)).length))results.push(hybrid);
  for(const entry of hybrid.ships){
    const ship=store.info.ships[entry.id],master=store.const.$ships[ship?.api_ship_id];
    if(Number(master?.api_stype)!==2||entry.slots.length<4)continue;
    const keep=holds.get(entry.id)||{},aswSlots=entry.slots.flatMap((id,k)=>!keep[k]&&
      isAswWeapon(store.const.$equips[store.info.equips[id]?.api_slotitem_id])?[k]:[]);
    if(!aswSlots.length)continue;
    // A fourth slot can retain one ASW item alongside two guns and radar.
    // Try every already-equipped item as well as the pure AA configuration.
    for(const retained of [null,...aswSlots]){
    const seed={...hybrid,ships:hybrid.ships.map(row=>({...row,slots:row.slots.map((id,k)=>{
      const item=store.const.$equips[store.info.equips[id]?.api_slotitem_id];
      return row.id===entry.id&&k!==retained&&!keep[k]&&isAswWeapon(item)?-1:id;
    })}))};
    const fitted=completeCombatLoadout(store,seed,inventory,{area:profile.area,asw:false,profile,heldSlots});
    const target=fitted.ships.find(row=>row.id===entry.id);
    if(!target||!antiAirCutins(targetFor(store,target)).length)continue;
    if(!results.some(result=>JSON.stringify(result)===JSON.stringify(fitted)))results.push(fitted);
    }
  }
  return results;
}
module.exports={mixedEscortVariants};
