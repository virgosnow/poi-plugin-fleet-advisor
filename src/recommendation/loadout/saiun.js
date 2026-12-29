'use strict';
const {isSaiun}=require('../../domain/combat/combat_projection');
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');

// Screen on the actual replacement course. A difficult Boss under every
// course is not evidence that a recon plane is worth an attack slot.
function worthTrial(engagements){
  const bad=engagements?.disadvantage,reverse=engagements?.reverse;
  return bad?.visits>=16&&reverse?.visits>=16&&
    reverse.wins/reverse.visits-bad.wins/bad.visits>=.05-1e-9;
}

function* alternatives(store,scheme,inventory,heldSlots=[]){
  const used=new Set(scheme.ships.flatMap(s=>s.slots.concat(s.ex)));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  if([...used].some(id=>isSaiun(master(id))))return;
  const pool=inventory.filter(e=>!used.has(e.id)&&isSaiun(e.master))
    .sort((a,b)=>(b.master.api_saku||0)-(a.master.api_saku||0)||
      (b.master.api_houm||0)-(a.master.api_houm||0)||Number(!!a.sourceShipId)-Number(!!b.sourceShipId)||a.id-b.id);
  if(!pool.length)return;
  const choices=[];
  for(const ship of scheme.ships){
    const owned=store.info.ships[ship.id],hull=ownedShipMaster(store,owned);
    const keep=heldSlots.find(h=>h?.id===ship.id)?.keep;
    const types=ship.slots.map(id=>master(id)?.api_type?.[2]);
    const attack=type=>[7,8,57,58].includes(type);
    for(const [k,id] of ship.slots.entries()){
      const size=hull?.api_maxeq?.[k],type=types[k];
      if(keep?.[k]||!(size>0)||id>0&&![6,9,12,13].includes(type)&&!attack(type))continue;
      if(attack(type)&&!types.some((other,i)=>i!==k&&attack(other)&&hull.api_maxeq[i]>0))continue;
      const item=pool.find(e=>(owned.api_slot?.[k]!==e.id||owned.api_onslot?.[k]>0)&&
        canEquip(store,ship.id,e.id,k)&&(!e.sourceShipId||e.sourceShipId===ship.id||acceptsOtherSlot(store,ship.id,e.id,k)));
      if(item)choices.push({ship,k,size,item,priority:id<=0||type===9?0:attack(type)?2:1});
    }
  }
  for(const {ship,k,item} of choices.sort((a,b)=>a.priority-b.priority||a.size-b.size)){
    const slots=ship.slots.slice();slots[k]=item.id;
    yield {...scheme,ships:scheme.ships.map(s=>s===ship?{...s,slots}:s)};
  }
}
module.exports={worthTrial,alternatives};
