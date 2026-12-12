'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {airPower}=require('../../domain/fleet/fleet_metrics');

// Existing-equipment finalists can retain an incidental empty flight deck.
// Fill only unlocked, positive-capacity carrier slots with eligible fighters;
// never displace equipment or consume an instance already used by the fleet.
function fillCarrierEmptySlots(store,scheme,inventory,heldSlots=[]){
  const held=new Map((heldSlots||[]).filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const used=new Set(scheme.ships.flatMap(ship=>ship.slots.concat(ship.ex)).filter(id=>id>0));
  let changed=false;
  const ships=scheme.ships.map(entry=>{
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
    if(!ship||![7,11,18].includes(Number(master?.api_stype)))return entry;
    const keep=held.get(entry.id)||{},slots=entry.slots.slice();
    const empty=slots.map((id,k)=>({id,k,size:Number(master.api_maxeq?.[k])||0}))
      .filter(row=>row.id<=0&&!keep[row.k]&&row.size>0).sort((a,b)=>b.size-a.size||a.k-b.k);
    for(const {k} of empty){
      let best=null,bestScore=-Infinity;
      for(const item of inventory){
        if(used.has(item.id)||![6,56].includes(Number(item.master?.api_type?.[2]))||
          !canEquip(store,entry.id,item.id,k)||item.sourceShipId&&item.sourceShipId!==entry.id&&!acceptsOtherSlot(store,entry.id,item.id,k))continue;
        const after={slots:slots.map((_,i)=>i===k?item.id:-1)};
        const value=airPower(store,[{id:entry.id,ship,master,before:{slots:ship.api_slot},after}]);
        if(value.status!=='range'||value.min<=0)continue;
        if(value.min>bestScore||value.min===bestScore&&item.id<best?.id){best=item;bestScore=value.min;}
      }
      if(best){slots[k]=best.id;used.add(best.id);changed=true;}
    }
    return slots.some((id,k)=>id!==entry.slots[k])?{...entry,slots}:entry;
  });
  return changed?{...scheme,ships}:null;
}
module.exports={fillCarrierEmptySlots};
