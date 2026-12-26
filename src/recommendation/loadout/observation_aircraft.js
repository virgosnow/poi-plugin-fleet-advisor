'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');

// Compare one fragile observation bomber at a time on the same fleet. The
// caller checks route, inventory, air control and the complete battle result.
function observationAircraftGroups(store,scheme,inventory,heldSlots=[],tryBomber=false,visited){
  const holds=new Map(heldSlots.filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const used=new Set(scheme.ships.flatMap(ship=>ship.slots.concat(ship.ex)).filter(id=>id>0));
  let itemById;
  const type=id=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]);
  const groups=[];
  for(const entry of scheme.ships){
    if(visited?.has(entry.id))continue;
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
    if(!ship||![3,4,5,6,8,9,10].includes(Number(master?.api_stype)))continue;
    const keep=holds.get(entry.id)||{},capacity=k=>Number(master.api_maxeq?.[k]??ship.api_onslot?.[k]??0);
    const bomber=entry.slots.map((id,k)=>({id,k,size:capacity(k)}))
      .filter(p=>type(p.id)===11&&p.size>0&&!keep[p.k]).sort((a,b)=>a.size-b.size||a.k-b.k)[0];
    const legal=(item,k)=>{try{return !!item&&canEquip(store,entry.id,item.id,k)&&
      (!item.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,item.id,k));}catch(_){return false;}};
    const candidates=[],make=(name,slots)=>({name,scheme:{...scheme,ships:scheme.ships.map(s=>s===entry?{...entry,slots}:s)}});
    // A spare seaplane bomber can cover an air deficit even without any
    // fighters in stock. Only challenge a radar on an aviation hull.
    if(tryBomber&&[6,10].includes(Number(master.api_stype))){
      const radar=entry.slots.map((id,k)=>({id,k,size:capacity(k)}))
        .filter(p=>[12,13].includes(type(p.id))&&p.size>0&&!keep[p.k]).sort((a,b)=>b.size-a.size)[0];
      if(radar){
        const spare=inventory.filter(i=>type(i.id)===11&&!used.has(i.id)&&legal(i,radar.k))
          .sort((a,b)=>Number(b.master.api_tyku||0)-Number(a.master.api_tyku||0)||
            Number(store.info.equips[b.id]?.api_alv||0)-Number(store.info.equips[a.id]?.api_alv||0))[0];
        if(spare){
          const slots=entry.slots.slice();slots[radar.k]=spare.id;
          candidates.push(make('observation-extra-bomber',slots));
        }
      }
    }
    if(!bomber){
      if(candidates.length)groups.push({shipId:entry.id,candidates});
      continue;
    }
    for(const fighter of entry.slots.map((id,k)=>({id,k,size:capacity(k)}))
      .filter(p=>type(p.id)===45&&p.size>bomber.size&&!keep[p.k]).sort((a,b)=>b.size-a.size||a.k-b.k)){
      itemById??=new Map(inventory.map(item=>[item.id,item]));
      if(!legal(itemById.get(bomber.id),fighter.k)||!legal(itemById.get(fighter.id),bomber.k))continue;
      const slots=entry.slots.slice();slots[bomber.k]=fighter.id;slots[fighter.k]=bomber.id;
      candidates.push(make('observation-bomber-large',slots));
    }
    const recon=inventory.filter(item=>Number(item.master?.api_type?.[2])===10&&
      Number(item.master?.api_type?.[3])!==50&&!used.has(item.id)&&legal(item,bomber.k))
      .sort((a,b)=>Number(b.master.api_saku||0)-Number(a.master.api_saku||0)||a.id-b.id)[0];
    if(recon){const slots=entry.slots.slice();slots[bomber.k]=recon.id;candidates.push(make('observation-recon',slots));}
    if(candidates.length)groups.push({shipId:entry.id,candidates});
  }
  return groups;
}
module.exports={observationAircraftGroups};
