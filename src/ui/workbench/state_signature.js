'use strict';
const snapshots=require('../../application/snapshots');
const crypto=require('node:crypto');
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
function normalSnapshotKey(store){
  // Manual completion can reuse a whole recommendation; match the worker's
  // complete input, including resources, map stages and item counts.
  return crypto.createHash('sha256').update(JSON.stringify(snapshots.businessState(store))).digest('hex');
}
// A draft depends on its own hulls and equipment, fleet assignments and the
// owners of equipment it intends to use; unrelated hull stats do not affect it.
// Capture values, not object identities, because poi can mutate in place.
function normalDraftWatchKey(store,slots,{area,fleet,missionId,landBases=[]}){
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
  if(items.size)for(const [shipId,ship] of Object.entries(store.info?.ships||{})){
    const held=[...ship?.api_slot||[],ship?.api_slot_ex].map((id,index)=>[index,id]).filter(([,id])=>items.has(Number(id)));
    if(held.length)owners.push([shipId,held]);
  }
  const bases=(store.info?.airbase||[]).map(base=>[base.api_area_id,base.api_rid,
    (base.api_plane_info||[]).map(plane=>[plane.api_squadron_id,plane.api_slotid]).filter(([,id])=>items.has(Number(id)))]).filter(row=>row[2].length);
  return JSON.stringify([draftDataKey(store,slots,{area,fleet,missionId}),store.info?.fleets,equipment,owners,bases]);
}
// Compare the submitted instances with the actual fleet after application.
// Equipment ownership, fitted panel totals, supply and transfer status change
// during a successful run; they must still be watched normally afterwards.
function normalApplicationKey(store,scheme,draft,bases,observed,planned=[]){
  if(!scheme?.ships?.length||scheme.ships.length!==draft?.ships?.length||
    scheme.ships.some((row,i)=>!row||row.id!==draft.ships[i]?.id||!Array.isArray(row.slots)||!Array.isArray(draft.ships[i].slots)))return null;
  const {info}=store,items=new Set();
  const hulls=scheme.ships.map(({id,slots,ex},index)=>{
    const ship=info.ships[id],original=draft.ships[index];
    for(const item of [...slots,ex,...original.slots,original.ex])if(item>0)items.add(item);
    return [ship?.api_ship_id,ship?.api_lv,ship?.api_cond,ship?.api_nowhp,ship?.api_maxhp,ship?.api_lucky,
      ship?.api_kyouka,ship?.api_onslot_max,store.const.$ships[ship?.api_ship_id]];
  });
  for(const base of bases||[])for(const slot of base?.slots||[])if(slot?.itemId>0)items.add(slot.itemId);
  const equipment=[...items].map(id=>{const item=info.equips?.[id];
    return [id,item?.api_slotitem_id,item?.api_level??0,item?.api_alv??0,store.const.$equips?.[item?.api_slotitem_id]];});
  const layout=observed?.map(base=>{
    const target=planned.find(row=>row.areaId===base.areaId&&row.rid===base.rid);
    return [base.areaId,base.rid,target?.modePlanned?target.mode:base.mode,
      (target||base).slots?.map(slot=>[slot?.slotId,slot?.itemId])];
  });
  return JSON.stringify([info.server,info.basic?.api_member_id,info.basic?.api_level,scheme,draft,hulls,equipment,layout]);
}
module.exports={draftDataKey,normalSnapshotKey,normalDraftWatchKey,normalApplicationKey};
