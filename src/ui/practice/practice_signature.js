'use strict';
const {rosterSignature}=require('../workbench/ship_picker_cache');
const {fleetApplicationKey}=require('../workbench/state_signature');
const {REFERENCE_EQUIPMENT_IDS}=require('../../domain/combat/practice_enemy_loadout');
const {practiceForecastKey,practiceSteel}=require('../../application/practice_combat');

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
  // The quest panel also displays the live secretary, even when the draft
  // has a different flagship or targets another fleet.
  const secretary=info.ships?.[info.fleets?.[0]?.api_ship?.[0]]?.api_slot?.map(id=>[id,info.equips?.[id]?.api_slotitem_id,info.equips?.[id]?.api_locked]);
  return JSON.stringify([info.basic?.api_member_id,info.basic?.api_level,draft,fleetStates,secretary,permissions,practice.known,
    opponents,template,inventory,store.selectorTables,practiceSteel(store,slots)]);
}
// Reuse the forecast's opponent, permission and template dependencies without
// including our pre-application equipment or fitted panel totals a second time.
function practiceApplicationKey(store,submitted,draft,opponentId){
  const opponent=store.practiceState?.opponents?.find(row=>row.id===opponentId);
  if(!store.practiceState?.known||!opponent?.ships?.length||store.info?.fleets?.[submitted.fleet-1]?.api_mission?.[0]!==0||
    Array.isArray(store.sortie?.sortieStatus)&&store.sortie.sortieStatus.some(Boolean))return null;
  const key=fleetApplicationKey(store,submitted,draft);
  return key&&JSON.stringify([key,practiceForecastKey(store,[],opponent),opponent.state,opponent.rank]);
}
module.exports={practiceDataKey,practiceForecastKey,practiceApplicationKey};
