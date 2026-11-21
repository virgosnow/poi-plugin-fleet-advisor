'use strict';
const {rosterSignature}=require('../workbench/ship_picker_cache');
const {REFERENCE_EQUIPMENT_IDS}=require('../../domain/combat/practice_enemy_loadout');

// A live host may mutate ship/equipment/master records without replacing a
// table. Only the displayed draft, opponent and reference template are needed
// for forecast invalidation. Picker inventory is included while it is open.
function practiceDataKey(store,slots,fleet,{picker=false}={}){
  const constants=store.const||{},practice=store.practiceState||{},info=store.info||{};
  const opponents=(practice.opponents||[]).map(opponent=>({opponent:{id:opponent.id,index:opponent.index,name:opponent.name,
    level:opponent.level,admiralRank:opponent.admiralRank,comment:opponent.comment,flagship:opponent.flagship,
    state:opponent.state,rank:opponent.rank,ships:opponent.ships},
    masters:(opponent.ships||[]).map(ship=>{
      const master=constants.$ships?.[ship.masterId];
      return [master,constants.$equipShip?.[ship.masterId],constants.$shipTypes?.[master?.api_stype]];
    })}));
  const permissions=slots.filter(Boolean).map(entry=>{
    const ship=info.ships?.[entry.id],master=constants.$ships?.[ship?.api_ship_id];
    return [constants.$equipShip?.[ship?.api_ship_id],constants.$shipTypes?.[master?.api_stype]];
  });
  const template=REFERENCE_EQUIPMENT_IDS.map(id=>constants.$equips?.[id]);
  const inventory=picker?[rosterSignature(store,{}),Object.entries(info.equips||{}).map(([id,item])=>
    [id,item,constants.$equips?.[item.api_slotitem_id]]),Object.entries(info.ships||{}).map(([id,ship])=>
    [id,ship?.api_exp?.[0],constants.$ships?.[ship?.api_ship_id]?.api_afterlv])]:null;
  const draft=slots.map(entry=>{
    if(!entry)return null;
    const ship=info.ships?.[entry.id];
    return [entry,ship,constants.$ships?.[ship?.api_ship_id],
      [...entry.slots||[],entry.ex,...ship?.api_slot||[],ship?.api_slot_ex].filter(id=>id>0)
        .map(id=>{const item=info.equips?.[id];return [item,constants.$equips?.[item?.api_slotitem_id]];})];
  });
  const fleetStates=(info.fleets||[]).map((row,index)=>[row?.api_mission,index===fleet-1?row?.api_ship:null]);
  return JSON.stringify([info.basic?.api_member_id,draft,fleetStates,permissions,practice.known,opponents,template,inventory]);
}
// Only the selected opponent and the draft's ships/equipment affect a forecast.
function practiceForecastKey(store,slots,selected){
  const info=store.info||{},constants=store.const||{};
  return JSON.stringify([slots.map(entry=>{
    if(!entry)return null;
    const ship=info.ships?.[entry.id],master=constants.$ships?.[ship?.api_ship_id];
    const items=[...entry.slots||[],entry.ex,...ship?.api_slot||[],ship?.api_slot_ex].filter(id=>id>0)
      .map(id=>{const item=info.equips?.[id];return [item,constants.$equips?.[item?.api_slotitem_id]];});
    return [ship,master,items];
  }),selected?.ships?.map(ship=>[ship,constants.$ships?.[ship.masterId]])||null,
  REFERENCE_EQUIPMENT_IDS.map(id=>constants.$equips?.[id])]);
}
module.exports={practiceDataKey,practiceForecastKey};
