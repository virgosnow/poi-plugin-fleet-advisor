'use strict';
const snapshots=require('../../application/snapshots');
const {forecastShip,forecastItem}=require('../../application/forecast_inputs');
const crypto=require('node:crypto');
const jets=require('../../domain/combat/jet_aviation');
const {encounterStage}=require('../../domain/combat/encounter_stage');
const {clearedGaugeCount}=require('../../domain/routes/map_gauge');

function jetSteel(store,items){
  for(const id of items){
    const item=store.info?.equips?.[id];
    if(jets.isJet(store.const?.$equips?.[item?.api_slotitem_id]?.api_type?.[2]))return jets.steelAvailable(store);
  }
  return null;
}
// Signatures detect relevant in-place host mutations without changing drafts.
function draftDataKey(store,slots,{area,fleet,missionId}){
  // Host snapshots can be mutated in place. Check only the six displayed hulls
  // and their equipment rather than serializing the entire player inventory.
  const mapId=Number(String(area).replace('-',''));
  return JSON.stringify([store.info?.basic,store.info?.resources,store.info?.useitems,store.info?.server,
    store.info?.fleets?.[fleet-1],store.info?.repairs,store.info?.maps?.[mapId],store.info?.maps?.[11],
    store.const?.$maps?.[mapId],store.const?.$missions?.[missionId],store.expeditionProgress,slots.map(slot=>{
    if(!slot)return null;
    const ship=store.info?.ships?.[slot.id],master=store.const?.$ships?.[ship?.api_ship_id];
    const graphs=store.const?.$shipgraph,graph=Array.isArray(graphs)?graphs.find(row=>row.api_id===ship?.api_ship_id):graphs?.[ship?.api_ship_id];
    const equipment=[...slot.slots||[],slot.ex,...ship?.api_slot||[],ship?.api_slot_ex].filter(id=>id>0)
      .map(id=>{const item=store.info?.equips?.[id];return [item,store.const?.$equips?.[item?.api_slotitem_id]];});
    return [slot,ship,master,store.const?.$shipTypes?.[master?.api_stype],graph,equipment];
  })]);
}
const landBaseAreas=new Set(require('../../../data/sortie/land_base/maps.json').maps.filter(row=>row.available).map(row=>row.id));
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
// Battle results mark mapinfo pending globally, including on maps without
// base support. Relocations still affect warehouse aircraft on every map.
function normalAirbaseSyncKey(store,area){
  return JSON.stringify(landBaseAreas.has(area)?store.airbaseSync:store.airbaseSync?.relocationsComplete);
}
function normalSnapshotKeys(store,area){
  const {info,airbaseSync,expeditionProgress,...tables}=snapshots.businessState(store);
  const {basic,maps,presets,airbase,...inventory}=info;
  // Hash the large inventory and master tables once. Cached recommendations
  // require the full snapshot, while a running search can survive an HQ XP
  // tick, an unrelated gauge refresh or a change in expedition progress.
  const shared=digest([inventory,tables]);
  const full=digest([shared,basic,maps,presets,airbase,airbaseSync,expeditionProgress]);
  const mapId=Number(area.replace('-',''));
  const planes=landBaseAreas.has(area)?airbase:airbase.flatMap(base=>(base.api_plane_info||[])
    .filter(slot=>slot.api_slotid>0).map(slot=>[base.api_area_id,base.api_rid,slot.api_squadron_id,slot.api_slotid,slot.api_state]));
  const inputs=digest([shared,basic?.api_member_id,basic?.api_level,maps[mapId],planes,normalAirbaseSyncKey(store,area),
    clearedGaugeCount(store,area)]);
  return {full,inputs};
}
// A draft depends on its own hulls and equipment, fleet assignments and the
// owners of equipment it intends to use; unrelated hull stats do not affect it.
// Capture values, not object identities, because poi can mutate in place.
function watchedEquipment(store,slots,landBases){
  const items=new Set();
  for(const slot of slots){
    if(!slot)continue;
    const ship=store.info?.ships?.[slot.id];
    for(const id of [...slot.slots||[],slot.ex,...ship?.api_slot||[],ship?.api_slot_ex])
      if(Number(id)>0)items.add(Number(id));
  }
  for(const base of landBases||[])for(const slot of base?.slots||[])
    if(Number(slot.itemId)>0)items.add(Number(slot.itemId));
  const equipment=[...items].map(id=>{const item=store.info?.equips?.[id];
    return [id,item,store.const?.$equips?.[item?.api_slotitem_id]];});
  const owners=[];
  // A published batch may check several routes together. Allocate owner
  // records only for the handful of items used by each draft.
  if(items.size)for(const shipId of Object.keys(store.info?.ships||{})){
    const ship=store.info.ships[shipId],slots=ship?.api_slot||[];
    for(let index=0;index<=slots.length;index++){
      const id=index===slots.length?ship?.api_slot_ex:slots[index];
      if(items.has(Number(id)))owners.push([shipId,index,id]);
    }
  }
  const bases=(store.info?.airbase||[]).map(base=>[base.api_area_id,base.api_rid,
    (base.api_plane_info||[]).map(plane=>[plane.api_squadron_id,plane.api_slotid]).filter(([,id])=>items.has(Number(id)))]).filter(row=>row[2].length);
  return {items,equipment,owners,bases};
}
function normalDraftWatchKey(store,slots,options){
  const {equipment,owners,bases}=watchedEquipment(store,slots,options.landBases);
  return JSON.stringify([draftDataKey(store,slots,options),store.info?.fleets,equipment,owners,bases]);
}
// A completed forecast is not an inventory search. Fleet names, unrelated
// repairs, expedition timers and resource refreshes cannot change its result.
function normalForecastKey(store,slots,{area,fleet,phase,landBases}){
  const {items,equipment,owners,bases}=watchedEquipment(store,slots,landBases);
  const {info}=store,related=new Set(owners.map(([id])=>Number(id)));
  const hulls=slots.filter(Boolean).map(({id,slots,ex})=>{
    related.add(id);
    const ship=info.ships?.[id],master=store.const?.$ships?.[ship?.api_ship_id];
    return [id,slots,ex,forecastShip(ship),master,store.const?.$shipTypes?.[master?.api_stype],store.const?.$equipShip?.[ship?.api_ship_id]];
  });
  const fleets=info.fleets?.map(row=>{
    const ids=row.api_ship?.filter(id=>id>0&&related.has(id));
    return ids?.length?[ids,row.api_mission?.[0]]:null;
  });
  const repairs=info.repairs?.map(row=>Number(row?.api_ship_id??row)).filter(id=>related.has(id));
  return JSON.stringify([info.server,info.basic?.api_member_id,info.basic?.api_level,area,phase,encounterStage(store,area,phase),
    fleet,hulls,fleets,repairs,equipment.map(([id,item,master])=>[id,forecastItem(item),master]),
    owners,bases,jetSteel(store,items),info.useitems?.[95]?.api_count,store.selectorTables]);
}
// Compare the submitted instances with the actual fleet after application.
// Equipment ownership, fitted panel totals, supply and transfer status change
// during a successful run; they must still be watched normally afterwards.
function fleetApplicationKey(store,scheme,draft,bases){
  if(!scheme?.ships?.length||scheme.ships.length!==draft?.ships?.length||
    scheme.ships.some((row,i)=>!row||row.id!==draft.ships[i]?.id||!Array.isArray(row.slots)||!Array.isArray(draft.ships[i].slots)))return null;
  const {info}=store,items=new Set();
  const hulls=scheme.ships.map(({id,slots,ex},index)=>{
    const ship=info.ships[id],original=draft.ships[index];
    for(const item of [...slots,ex,...original.slots,original.ex])if(item>0)items.add(item);
    return [ship?.api_ship_id,ship?.api_lv,ship?.api_cond,ship?.api_nowhp,ship?.api_maxhp,ship?.api_lucky,
      ship?.api_kyouka,ship?.api_onslot_max,ship?.api_sp_effect_items,store.const.$ships[ship?.api_ship_id]];
  });
  for(const base of bases||[])for(const slot of base?.slots||[])if(slot?.itemId>0)items.add(slot.itemId);
  const equipment=[...items].map(id=>{const item=info.equips?.[id];
    return [id,item?.api_slotitem_id,item?.api_level??0,item?.api_alv??0,store.const.$equips?.[item?.api_slotitem_id]];});
  return JSON.stringify([info.server,info.basic?.api_member_id,info.basic?.api_level,scheme,draft,hulls,equipment,jetSteel(store,items)]);
}
function normalApplicationKey(store,scheme,draft,bases,observed,planned=[]){
  const key=fleetApplicationKey(store,scheme,draft,bases);
  const layout=observed?.map(base=>{
    const target=planned.find(row=>row.areaId===base.areaId&&row.rid===base.rid);
    return [base.areaId,base.rid,target?.modePlanned?target.mode:base.mode,
      (target||base).slots?.map(slot=>[slot?.slotId,slot?.itemId])];
  });
  return key&&JSON.stringify([key,layout,store.info.useitems?.[95]?.api_count,store.selectorTables]);
}
module.exports={draftDataKey,normalSnapshotKeys,normalAirbaseSyncKey,normalDraftWatchKey,normalForecastKey,fleetApplicationKey,normalApplicationKey};
