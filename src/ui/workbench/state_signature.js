'use strict';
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
function normalSnapshotKey(store,area){
  const id=Number(String(area).replace('-',''));
  return JSON.stringify([require('../../application/snapshots').fingerprint(store),store.info?.maps?.[id],store.const?.$maps?.[id]]);
}
module.exports={draftDataKey,normalSnapshotKey};
