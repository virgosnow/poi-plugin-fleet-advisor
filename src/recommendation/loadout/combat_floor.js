'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
// Compare a joint land-base refit with its already route-valid fleet. These
// are recommendation safeguards, not restrictions on manual equipment.
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const {openingASW}=require('../../domain/combat/opening_asw');
const {hasSpottingGuns}=require('../../domain/combat/day_spotting');
const guns=new Set([1,2,3,38]),fighters=new Set([6,45,56]),spotters=new Set([10,11]);
const carriers=new Set([7,11,18]);

function createCombatFloor(store,baseline,profile,{allowAswReassignment=false,allowCarrierAttackTradeoff=false,allowScoutTradeoff=false}={}){
  const surface=profile?.counts?.surface?.maximum;
  const day=!Number.isFinite(surface)||surface>Number(profile?.counts?.night?.maximum||0);
  const asw=Number(profile?.counts?.asw?.maximum||0)>0||Number(profile?.counts?.mixedAsw?.maximum||0)>0;
  const type=id=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]);
  const outfit=(entry,ship,master)=>{
    const ex=entry.ex??ship.api_slot_ex;
    const types=entry.slots.map((id,k)=>{
      const value=type(id),capacity=Number(master.api_maxeq?.[k]??ship.api_onslot?.[k]??0);
      return (fighters.has(value)||spotters.has(value)||[7,8,57].includes(value))&&!(capacity>0)?null:value;
    });
    // A secondary can enable a spotting CI, but cannot replace a main for a double attack.
    const mains=types.filter(t=>guns.has(t)).length+Number(guns.has(type(ex)));
    return {types,mains,fighters:types.filter(t=>fighters.has(t)).length,scout:types.some(t=>spotters.has(t)),
      spottingGuns:hasSpottingGuns(store,{id:entry.id,slots:entry.slots,ex})};
  };
  const facts=new Map();
  for(const entry of baseline.ships){
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship),gear=outfit(entry,ship,master),{types}=gear;
    let opening=false;
    if(asw)try{opening=openingASW(store,projectShip(store,entry.id,entry)).eligible===true;}catch(_){/* no asserted capability */}
    facts.set(entry.id,{ship,master,carrier:carriers.has(Number(master.api_stype)),...gear,
      torpedo:types.includes(8),bomber:types.includes(7),strike:types.some(t=>[7,8,57].includes(t)),opening});
  }
  return candidate=>{
    let lostOpening=false;
    const preserved=candidate.ships.every(entry=>{
    const old=facts.get(entry.id);if(!old)return false;
    const next=outfit(entry,old.ship,old.master),{types}=next;
    const moreFighters=next.fighters>old.fighters;
    if(day&&moreFighters&&!old.carrier){
      if(next.mains<Math.min(2,old.mains))return false;
      if(old.spottingGuns&&old.scout&&(!next.spottingGuns||!allowScoutTradeoff&&!next.scout))return false;
    }
    if(day&&moreFighters&&old.carrier){
      if(old.strike&&!types.some(t=>[7,8,57].includes(t)))return false;
      if(!allowCarrierAttackTradeoff&&old.torpedo&&old.bomber&&(!types.includes(8)||!types.includes(7)))return false;
    }
    if(old.opening){
      try{if(openingASW(store,projectShip(store,entry.id,entry)).eligible!==true){
        if(!allowAswReassignment)return false;lostOpening=true;
      }}
      catch(_){return false;}
    }
    return true;
    });
    if(!preserved||!lostOpening)return preserved;
    const combat=require('../../domain/combat/asw_combat');
    const limit=require('./loadout_policy').aswEscortLimit(profile,store);
    const before=combat.assessAsw(store,baseline,profile,{limit}),after=combat.assessAsw(store,candidate,profile,{limit});
    if(before.status!=='known'||after.status!=='known'||after.readiness+1e-9<before.readiness)return false;
    const oldCount=baseline.ships.filter(entry=>facts.get(entry.id)?.opening).length;
    let newCount;
    try{newCount=candidate.ships.filter(entry=>openingASW(store,projectShip(store,entry.id,entry)).eligible===true).length;}
    catch(_){return false;}
    const requiredCount=Number.isFinite(limit)?Math.min(oldCount,limit):oldCount;
    return newCount>=requiredCount&&before.nodes.every(node=>{
      const next=after.nodes.find(row=>row.id===node.id);
      return Number.isFinite(node.readiness)&&Number.isFinite(next?.readiness)&&next.readiness+1e-9>=node.readiness;
    });
  };
}
module.exports={createCombatFloor};
