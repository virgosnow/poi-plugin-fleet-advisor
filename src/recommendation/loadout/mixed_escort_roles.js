'use strict';
// Generate a complete alternative for a route with ASW and a surface objective. A destroyer
// with good AA can take the fleet defence role while another retains an
// independently verified opening-ASW/night-double outfit. This proposes a
// tradeoff; the caller checks route, inventory, air and ASW before choosing.
const {isAswWeapon}=require('../../domain/combat/asw_combat');
const {antiAirCutins}=require('../../domain/combat/anti_air_cutin');
const {targetFor}=require('./combat_value');
const {coastalHybrid,fitAswLoadouts}=require('./asw_fitting');
const {reading}=require('../../domain/combat/asw_combat');
const {doubleAttack}=require('./night_equipment');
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
    if(Number(master?.api_stype)!==2||entry.slots.length<4||hybridIds.has(entry.id))continue;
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
    // AA can displace an existing ASW escort. Try transferring that job to
    // another eligible hull while freezing both the AA and hybrid fits. The
    // caller still compares every node's ASW and all route/stock constraints.
    // The baseline may already have the desired hybrid equipment, in which
    // case hybridIds is empty even though the role still needs protection.
    const hybridShip=fitted.ships.find(row=>row.id!==entry.id&&
      Number(store.const.$ships[store.info.ships[row.id]?.api_ship_id]?.api_stype)===2&&
      doubleAttack(store,row)&&reading(store,row).opening===true);
    if(!hybridShip)continue;
    const protectedIds=new Set([entry.id,hybridShip.id]);
    const frozen=heldSlots.filter(row=>row&&!protectedIds.has(row.id)).concat(
      fitted.ships.filter(row=>protectedIds.has(row.id)).map(row=>({id:row.id,
        keep:{...(holds.get(row.id)||{}),...Object.fromEntries(row.slots.map((_,k)=>[k,true]))}})));
    const alternatives=fitted.ships.filter(row=>!protectedIds.has(row.id)&&[1,2,3,4,7,21,22].includes(Number(
      store.const.$ships[store.info.ships[row.id]?.api_ship_id]?.api_stype))).sort((a,b)=>{
        const stat=row=>{const v=store.info.ships[row.id]?.api_taisen;return Number(Array.isArray(v)?v[0]:v)||0;};
        return stat(b)-stat(a);
      }).slice(0,2);
    for(const escort of alternatives)for(const reassigned of fitAswLoadouts(store,fitted,inventory,
      {profile,escorts:new Set([escort.id,hybridShip.id]),heldSlots:frozen})){
      const aa=reassigned.ships.find(row=>row.id===entry.id),finisher=reassigned.ships.find(row=>row.id===hybridShip.id);
      if(!aa||!finisher||!antiAirCutins(targetFor(store,aa)).length||!doubleAttack(store,finisher)||reading(store,finisher).opening!==true)continue;
      if(!results.some(result=>JSON.stringify(result)===JSON.stringify(reassigned)))results.push(reassigned);
    }
    }
  }
  return results;
}
module.exports={mixedEscortVariants};
