'use strict';
const {prepareReplacementCandidates}=require('./workbench_model');

// poi may replace store tables or mutate them in place. Only include fields
// that affect the displayed roster, portrait, availability and filter reasons.
function rosterSignature(store,selection){
  const info=store.info||{},constants=store.const||{};
  // Only equipped gear contributes to the observed panel. Ignore warehouse changes.
  const worn=id=>{
    if(!(id>0))return null;
    const item=info.equips?.[id],master=constants.$equips?.[item?.api_slotitem_id];
    return [id,item?.api_slotitem_id,item?.api_level,master?.api_type,master?.api_houg,master?.api_raig,
      master?.api_tyku,master?.api_souk,master?.api_tais,master?.api_saku,master?.api_houk];
  };
  const ships=Object.entries(info.ships||{}).map(([id,s])=>[id,s.api_ship_id,s.api_lv,s.api_cond,s.api_locked,
    s.api_situation,s.api_nowhp,s.api_maxhp,s.api_karyoku,s.api_raisou,s.api_taiku,s.api_soukou,
    s.api_taisen,s.api_sakuteki,s.api_kaihi,s.api_lucky,s.api_kyouka,s.api_sp_effect_items,s.api_slotnum,s.api_slot?.map(worn),worn(s.api_slot_ex)]);
  const masters=Object.entries(constants.$ships||{}).map(([id,m])=>[id,m.api_name,m.api_yomi,m.api_stype,m.api_ctype,m.api_sort_id,
    m.api_slot_num,m.api_aftershipid,m.api_houg,m.api_raig,m.api_tyku,m.api_souk]);
  const graphs=Object.entries(constants.$shipgraph||{}).map(([id,g])=>[id,g?.api_id,g?.api_version?.[0]]);
  const types=Object.entries(constants.$shipTypes||{}).map(([id,t])=>[id,t.api_name]);
  const fleets=(info.fleets||[]).map(f=>[f?.api_ship,f?.api_mission?.[0]]);
  const repairs=(info.repairs||[]).map(row=>typeof row==='object'?row.api_ship_id:row);
  return JSON.stringify([selection,ships,masters,graphs,types,fleets,repairs,info.server?.ip]);
}
function createShipPickerCache(){
  let cached=null;
  return {
    get(store,selection){
      const signature=rosterSignature(store,selection);
      if(!cached||cached.signature!==signature)cached={signature,rows:prepareReplacementCandidates(store,selection,{deferPortraits:true})};
      return cached.rows;
    },
    clear(){cached=null;}
  };
}
module.exports={rosterSignature,createShipPickerCache};
