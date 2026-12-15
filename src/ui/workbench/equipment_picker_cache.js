'use strict';
const W=require('./workbench_model');

// poi replaces wrappers and also mutates records in place. Compare the fields
// used by the picker against primitive values, without serializing the roster,
// equipment inventory or master tables on every keystroke or observation.
function createEquipmentPickerCache(popup){
  const values=[];
  let revision=0,prepared=null,optionsKey,lastSearch,rows;
  function observe(store,slots){
    const info=store.info,constants=store.const,ship=info.ships?.[slots[popup.index]?.id];
    const master=constants.$ships?.[ship?.api_ship_id];
    let cursor=0,changed=false;
    const track=value=>{
      if(values[cursor]!==value){values[cursor]=value;changed=true;}
      cursor++;
    };
    track(info.basic?.api_member_id);track(info.server?.ip);
    track(popup.index);track(popup.slot);track(JSON.stringify(slots));
    track(ship?.api_ship_id);track(ship?.api_lv);track(ship?.api_soku);
    // Keep unrelated host selector tables out of the per-render check.
    const rules=store.selectorTables;
    track(JSON.stringify([master,constants.$equipShip?.[ship?.api_ship_id],constants.$shipTypes?.[master?.api_stype]?.api_equip_type,
      popup.slot==='ex'?[constants.$exslotEquips,constants.$exslotEquipShips,constants.$exslotEquipLimits?.[ship?.api_ship_id]]:null,
      rules?.equipFilterCategories,rules?.filteringDetailCategories,rules?.equipTypeSpOverrides,
      rules?.filterTypeSplits,rules?.pickerTypeOverrides,rules?.slotExclusions,constants.$equipTypes]));
    for(const id in info.ships){
      const owner=info.ships[id];
      track(id);track(owner.api_situation);track(owner.api_slot_ex);track(owner.api_slot?.length);
      for(const item of owner.api_slot||[])track(item);
    }
    track(store.airbaseSync?.relocationsComplete);
    track(JSON.stringify([(info.fleets||[]).map(f=>[f.api_ship,f.api_mission?.[0]]),
      (info.repairs||[]).map(row=>typeof row==='object'?row.api_ship_id:row),
      (info.airbase||[]).map(base=>(base.api_plane_info||[]).map(plane=>plane.api_slotid)),
      (info.airbaseRelocations||[]).map(row=>row?.itemId)]));
    const masters=new Set();
    for(const id in info.equips){
      const item=info.equips[id];
      track(id);track(item?.api_slotitem_id);track(item?.api_level);track(item?.api_alv);
      masters.add(item?.api_slotitem_id);
    }
    for(const id of masters){
      const m=constants.$equips?.[id];
      track(m?.api_name);track(m?.api_sortno);track(m?.api_type?.[2]);track(m?.api_type?.[3]);
      track(m?.api_houg);track(m?.api_raig);track(m?.api_baku);track(m?.api_tyku);track(m?.api_tais);track(m?.api_saku);
      track(m?.api_houm);track(m?.api_houk);track(m?.api_souk);track(m?.api_leng);track(m?.api_distance);
    }
    if(changed||cursor!==values.length){values.length=cursor;revision++;prepared=null;rows=null;}
    return revision;
  }
  function get(store,slots,search,{kind,fleet,filters,reserved=[]}){
    observe(store,slots);
    // Borrowing preferences invalidate the view but do not impose automatic
    // recommendation filters on a manual replacement or change the draft.
    const key=JSON.stringify([reserved,kind,fleet,filters?.borrowIdleShips,filters?.borrowFleetShips,filters?.allowEquipmentBorrowing]);
    if(!prepared||key!==optionsKey){
      prepared=W.prepareEquipmentOptions(store,slots,popup.index,popup.slot,reserved);
      optionsKey=key;rows=null;
    }
    if(!rows||search!==lastSearch){rows=W.searchEquipmentOptions(prepared,search);lastSearch=search;}
    return {prepared,rows,store};
  }
  return {popup,observe,get};
}
function useEquipmentPickerCache(React,popup){
  const ref=React.useRef(null);
  if(popup?.slot===undefined)ref.current=null;
  else if(ref.current?.popup!==popup)ref.current=createEquipmentPickerCache(popup);
  return ref.current;
}
module.exports={createEquipmentPickerCache,useEquipmentPickerCache};
