'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {airPower}=require('../../domain/fleet/fleet_metrics');
const {carrierModes}=require('../../domain/combat/jet_aviation');
const {nightAircraftKind}=require('../../domain/combat/ship_mechanisms');
const {carrierSlotSize,SMALL_CARRIER_SLOT,jetCutInAllowed}=require('./carrier_policy');
const {carrierStrike}=require('../scoring');

// The caller supplies fleet-scoped stock and checks the stage and route losses.
// Keep the fitted decks intact except for one or two conventional squadrons.
function clearedCarrierFits(store,scheme,inventory,heldSlots=[]){
  const holds=new Map(heldSlots.filter(Boolean).map(h=>[h.id,h]));
  const stock=new Map(inventory.map(item=>[item.id,item])),used=new Set();
  const gear=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const type=id=>Number(gear(id)?.api_type?.[2]);
  const legal=(entry,k,id)=>{
    const source=stock.get(id)?.sourceShipId;
    try{return canEquip(store,entry.id,id,k)&&(!source||source===entry.id||acceptsOtherSlot(store,entry.id,id,k));}
    catch(_){return false;}
  };
  for(const entry of scheme.ships){
    const hold=holds.get(entry.id),ex=entry.ex??store.info.ships[entry.id].api_slot_ex;
    for(const [k,id] of [...entry.slots.entries(),['ex',ex]]){
      const kept=hold?.keep?.[k],fixed=k==='ex'?hold?.ex:hold?.slots?.[k];
      if(kept&&fixed!=null&&fixed!==id)return [];
      if(!(id>0))continue;
      // Validated holds can be absent from the allocatable stock.
      if(used.has(id)||!kept&&!stock.has(id)||!legal(entry,k,id))return [];
      used.add(id);
    }
  }
  const pool=[...stock.keys()].filter(id=>!used.has(id)&&[6,7,8].includes(type(id))&&Number(gear(id).api_type[0])!==21);
  if(!pool.length)return [];
  const moves=[];
  for(const [index,entry] of scheme.ships.entries()){
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship),stype=Number(master.api_stype);
    if(![7,11,18].includes(stype))continue;
    const sizes=entry.slots.map((_,k)=>Math.min(master.api_maxeq?.[k]??Infinity,carrierSlotSize(ship,master,k)));
    const active=slots=>slots.map((id,k)=>sizes[k]>0&&Number(gear(id)?.api_type?.[0])!==21?type(id):0);
    const original=active(entry.slots),modes=carrierModes(original);
    const large=types=>types.some((t,k)=>[7,8,57].includes(t)&&sizes[k]>SMALL_CARRIER_SLOT);
    const deck={index,entry,active,modes,large,hadLarge:large(original)};
    for(const [k,old] of entry.slots.entries()){
      const t=original[k];
      if(holds.get(entry.id)?.keep?.[k]||![6,7,8].includes(t)||nightAircraftKind({type:t,master:gear(old)}))continue;
      function read(id){
        const after={id:entry.id,slots:entry.slots.map((_,i)=>i===k?id:-1)};
        const row={id:entry.id,ship,master,stype,before:{slots:ship.api_slot},after};
        const air=airPower(store,[row]).min;
        const strike=type(id)===6?0:carrierStrike(store,[row],{ships:[after]});
        return {air,strike};
      }
      const before=read(old),choices=[];
      for(const id of pool){
        if(t!==6&&type(id)!==6||!legal(entry,k,id))continue;
        const next=read(id),air=next.air-before.air;
        if(!Number.isFinite(air)||type(id)===6&&air<=0)continue;
        choices.push({deck,k,id,air,strike:next.strike-before.strike,delta:Number(t===6)-Number(type(id)===6)});
      }
      // Two destinations can compete for the same best copy. Keep a runner-up
      // per role, including high-AA bombers as well as the strongest strikes.
      const selected=new Set();
      for(const role of [6,7,8]){
        const group=choices.filter(c=>type(c.id)===role);
        for(const key of ['air','strike']){
          group.sort((a,b)=>b[key]-a[key]||b.air-a.air||b.strike-a.strike||a.id-b.id);
          for(const move of group.slice(0,2))selected.add(move);
        }
      }
      moves.push(...selected);
    }
  }
  const best=new Map();
  function consider(changes){
    const replacements=new Map();let air=0,strike=0,delta=0,restored=0;
    for(const {deck,k,id,air:a,strike:s,delta:d} of changes){
      if(!replacements.has(deck))replacements.set(deck,deck.entry.slots.slice());
      replacements.get(deck)[k]=id;air+=a;strike+=s;delta+=d;
    }
    const ships=scheme.ships.slice();
    for(const [deck,slots] of replacements){
      const types=deck.active(slots),modes=carrierModes(types);
      if(!types.some(t=>[7,8,57].includes(t))||deck.hadLarge&&!deck.large(types))return;
      // A spare second bomber can fund a fighter, but keep BA, FBA and jet CIs.
      if(deck.modes.some(m=>m!=='BBA'&&!modes.includes(m)))return;
      if(modes.includes('FBA')&&!deck.modes.includes('FBA'))restored++;
      ships[deck.index]={...deck.entry,slots};
    }
    const fit={...scheme,ships};
    if(!jetCutInAllowed(store,fit,heldSlots))return;
    // Up to three representatives per change in strike count (-2 through +2).
    for(const [mode,score] of [[strike,air],[air,strike],[restored,strike+air]].entries()){
      const key=delta*3+mode,old=best.get(key);
      if(!old||score[0]>old.score[0]||score[0]===old.score[0]&&score[1]>old.score[1])best.set(key,{score,fit});
    }
  }
  for(const [i,a] of moves.entries()){
    consider([a]);
    for(let j=i+1;j<moves.length;j++){
      const b=moves[j];
      if(a.id!==b.id&&(a.deck!==b.deck||a.k!==b.k)&&a.delta*b.delta>=0)consider([a,b]);
    }
  }
  return [...new Set([...best.values()].map(row=>row.fit))];
}
module.exports={clearedCarrierFits};
