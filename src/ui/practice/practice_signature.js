'use strict';
const {draftDataKey}=require('../workbench/state_signature');
const {rosterSignature}=require('../workbench/ship_picker_cache');
const {REFERENCE_EQUIPMENT_IDS}=require('../../domain/combat/practice_enemy_loadout');

// A live host may mutate ship/equipment/master records without replacing a
// table. Only the displayed draft, opponent and reference template are needed
// for forecast invalidation. Picker inventory is included while it is open.
function practiceDataKey(store,slots,fleet,{picker=false}={}){
  const constants=store.const||{},practice=store.practiceState||{},info=store.info||{};
  const opponents=(practice.opponents||[]).map(opponent=>({opponent,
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
  return JSON.stringify([draftDataKey(store,slots,{area:'',fleet,missionId:0}),info.fleets,info.airbase,info.airbaseRelocations,
    permissions,practice.known,practice.revision,opponents,template,store.selectorTables,inventory]);
}
module.exports={practiceDataKey};
