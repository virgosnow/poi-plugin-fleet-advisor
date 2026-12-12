'use strict';
const {snapshotMemo}=require('./equipment_planner');

// 格納庫増設 is per owned hull and slot. api_onslot_max is the absolute
// capacity, while api_onslot can be depleted. Never edit the shared master
// or infer an upgrade from remaining aircraft (including simulated losses).
function ownedShipMaster(store,ship){
  const master=store?.const?.$ships?.[ship?.api_ship_id];
  if(!Array.isArray(ship?.api_onslot_max)||!Array.isArray(master?.api_maxeq))return master;
  // Reuse the per-hull view only inside an immutable search. Live poi can
  // change the capacity array in place between two reads.
  return snapshotMemo(store,'ownedShipMaster',ship,()=>withHangars(master,ship));
}

function withHangars(master,ship){
  const expanded=ship.api_onslot_max,stock=master.api_maxeq;
  const count=master.api_slot_num??ship.api_slotnum??ship.api_slot?.length??stock.length;
  let slots;
  for(let i=0;i<count&&i<stock.length;i++){
    const max=expanded[i];
    if(stock[i]>0&&Number.isSafeInteger(max)&&max>stock[i]){
      if(!slots)slots=stock.slice();
      slots[i]=max;
    }
  }
  return slots?{...master,api_maxeq:slots}:master;
}

module.exports={ownedShipMaster};
