'use strict';
const {ownedShipMaster}=require('../domain/fleet/owned_ship_master');
const {canEquip,acceptsOtherSlot}=require('../domain/fleet/equipment_rules');
const {hasDuplicateShipFamily}=require('./context');
const {combatHullRanker}=require('./scoring');
const {availableEquipment,emptyLoadout}=require('./loadout/loadout_policy');
const {equipmentForFleet}=require('./loadout/equipment_borrowing');
const {SMALL_CARRIER_SLOT}=require('./loadout/carrier_policy');

const armoredCount=row=>row?.route?.ships?.filter(ship=>ship.stype===18).length||0;

// Transfer instances, not the old hull's slot count. Leave a compact prefix
// and empty slots for ordinary fitting when a plane cannot follow the hull.
function transfer(store,old,row,stock){
  const {id,master,ship}=row,entry=emptyLoadout(store,{ships:[{id}]}).ships[0];
  const type=item=>Number(store.const.$equips[store.info.equips[item]?.api_slotitem_id]?.api_type?.[2]);
  const size=k=>Number(master.api_maxeq?.[k]??ship.api_onslot?.[k]??0);
  const fighter=item=>[6,56].includes(type(item)),strike=item=>[7,8,57].includes(type(item));
  function legal(item,k){
    const gear=stock.get(item);
    if(!gear||[6,7,8,9,11,45,56,57,58].includes(type(item))&&!(size(k)>0))return false;
    try{return canEquip(store,id,item,k)&&(!gear.sourceShipId||gear.sourceShipId===id||acceptsOtherSlot(store,id,item,k));}
    catch(_){return false;}
  }
  const items=(old.slots||[]).filter(item=>stock.has(item));
  // On a five-to-four slot change drop a redundant role before losing F/B/A.
  while(items.length>entry.slots.length){
    const extra=items.findLastIndex((item,k)=>items.some((other,j)=>j<k&&type(other)===type(item)));
    items.splice(extra<0?-1:extra,1);
  }
  for(const k of entry.slots.keys()){
    const index=items.findIndex(item=>legal(item,k));
    if(index<0)break;
    entry.slots[k]=items.splice(index,1)[0];
  }
  if(legal(old.ex,'ex'))entry.ex=old.ex;

  // Keep the direct transfer and try a second fit for cover or strike size.
  // Protect the first-slot strike and don't strand a bomber in a tiny slot.
  let swap=null,gain=0;
  for(const [f,plane] of entry.slots.entries())if(fighter(plane)){
    for(const [s,other] of entry.slots.entries()){
      if(strike(other)){
        if(!s||size(f)<=SMALL_CARRIER_SLOT&&size(s)>SMALL_CARRIER_SLOT)continue;
      }else if(type(other)!==9||size(s)<=size(f))continue;
      const delta=Math.abs(size(s)-size(f));
      if(delta<=gain||!legal(plane,s)||!legal(other,f))continue;
      const slots=entry.slots.slice();slots[f]=other;slots[s]=plane;
      swap={...entry,slots};gain=delta;
    }
  }
  return {entry,swap};
}

// The caller selects the boss and validates route, air, scouting and quests.
// Never reorder the fleet: a pinned flagship or escort retains its position.
function armoredAlternatives(store,scheme,roster,{lockedIds=new Set(),heldSlots=[],inventory,automaticFilters}={}){
  const locked=new Set(lockedIds);
  for(const h of heldSlots)if(h?.pin||Object.keys(h?.keep||{}).length)locked.add(h.id);
  function hull({id}){
    const ship=store.info.ships[id],master=ownedShipMaster(store,ship);
    return {id,ship,master,stype:Number(master.api_stype),level:Number(ship.api_lv||0)};
  }
  const rows=scheme.ships.map(hull);
  const positions=rows.flatMap((r,i)=>r.stype===11&&!locked.has(r.id)?[i]:[]);
  if(!positions.length)return [];
  const score=combatHullRanker(store);
  const pool=roster.filter(r=>r.stype===18&&r.available!==false&&!r.sortieRestricted&&
    !locked.has(r.id)&&!rows.some(s=>s.id===r.id)).map(hull).sort((a,b)=>score(b)-score(a)||a.id-b.id);
  if(!pool.length)return [];
  positions.sort((a,b)=>score(rows[a])-score(rows[b])||a-b);
  const choices=positions.map(index=>({index,options:pool.filter(r=>!hasDuplicateShipFamily(rows.with(index,r)))}))
    .filter(c=>c.options.length);
  if(!choices.length)return [];
  inventory??=availableEquipment(store);
  const results=[],swaps=[];
  let previous,stock;
  function propose(changes){
    const fleet=rows.slice();
    for(const [index,row] of changes)fleet[index]=row;
    const allowed=equipmentForFleet(inventory,fleet,automaticFilters);
    if(allowed!==previous){stock=new Map(allowed.map(item=>[item.id,item]));previous=allowed;}
    const ships=scheme.ships.slice();
    // An unchanged escort may itself be borrowing from the outgoing carrier.
    if(ships.some((e,i)=>fleet[i].id===e.id&&[...(e.slots||[]),e.ex].some(id=>id>0&&!stock.has(id))))return;
    for(const [index,row] of changes){
      const {entry,swap}=transfer(store,ships[index],row,stock);
      ships[index]=entry;
      if(swap&&changes.length===1)swaps.push({...scheme,ships:ships.with(index,swap)});
    }
    results.push({...scheme,ships});
  }
  // Give each editable position a single-hull trial before combining two.
  for(const {index,options} of choices.slice(0,3))propose([[index,options[0]]]);
  if(choices.length>=2){
    const [a,b]=choices,first=a.options[0];
    const second=b.options.find(r=>!hasDuplicateShipFamily(rows.with(a.index,first).with(b.index,r)));
    if(second)propose([[a.index,first],[b.index,second]]);
  }
  for(const {index,options} of choices){
    if(results.length+swaps.length>=4)break;
    if(options[1])propose([[index,options[1]]]);
  }
  return results.concat(swaps).slice(0,4);
}
module.exports={armoredAlternatives,armoredCount,transfer};
