'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {snapshotMemo}=require('../../domain/fleet/equipment_planner');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {combatBonuses}=require('../../domain/combat/equipment_bonuses');
const {airPower}=require('../../domain/fleet/fleet_metrics');
const combat=require('../../../data/combat_bonuses.json'),asw=require('../../../data/asw_bonuses.json');

// Include prerequisites: swapping a fighter can change another item's bonus.
const referenced=data=>new Set(data.rules.flatMap(rule=>Object.entries(rule)
  .flatMap(([key,value])=>/^(ids|requiresId\d*)$/.test(key)&&Array.isArray(value)?value:[])));
const combatIds=referenced(combat),aswIds=referenced(asw);
const known=id=>Number.isInteger(id)&&id>0&&id<=combat.maxEquipmentId&&id<=asw.maxEquipmentId;
const stats=['api_tyku','api_saku','api_houg','api_raig','api_baku','api_tais','api_houm','api_houk','api_souk','api_leng'];
const bonusStats=['firePower','torpedo','bomber','scout','antiAir','avoid','accuracy','armor','nightAviation'];
function betterFighter(a,b){
  const x=a.master,y=b.master;
  // The fifth api_type field varies even between ordinary day fighters.
  // Preserve category and icon, in particular the distinct night fighter role.
  return known(x.api_id)&&known(y.api_id)&&!aswIds.has(x.api_id)&&!aswIds.has(y.api_id)&&
    x.api_type?.[2]===6&&x.api_type[3]===6&&[0,1,2,3].every(i=>x.api_type[i]===y.api_type?.[i])&&
    stats.every(k=>[x[k],y[k]].every(v=>v===undefined||Number.isFinite(v))&&(x[k]??0)>=(y[k]??0))&&
    stats.some(k=>(x[k]??0)>(y[k]??0));
}
// A tie breaker without a hull cannot establish ship-specific bonuses.
function fighterDominates(a,b){
  return !!a?.master&&!!b?.master&&!combatIds.has(a.master.api_id)&&!combatIds.has(b.master.api_id)&&betterFighter(a,b);
}
function bonuses(store,entry){
  const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
  const items=[...entry.slots,entry.ex??ship.api_slot_ex].filter(id=>id>0).map(id=>{
    const instance=store.info.equips[id],master=store.const.$equips[instance?.api_slotitem_id];
    return {id,instance,master,type:master?.api_type?.[2]};
  });
  return combatBonuses(store,{ship,master,items});
}
function choices(store,stock,old){
  if(!stock.choices.has(old.id)){
    const original=store.info.equips[old.id];
    const list=stock.planes.filter(item=>{
      const next=store.info.equips[item.id];
      if(![original.api_level,next.api_level,original.api_alv,next.api_alv].every(Number.isFinite)||
        next.api_level<original.api_level||next.api_alv<original.api_alv)return false;
      if(next.api_slotitem_id===original.api_slotitem_id)
        return next.api_level>original.api_level||next.api_alv>original.api_alv;
      return next.api_level===original.api_level&&betterFighter(item,old);
    });
    stock.choices.set(old.id,list);
  }
  return stock.choices.get(old.id);
}

// Use the caller's scoped inventory. Only static choices are memoized. Occupancy,
// locks and blue bonuses belong to this exact fit, including the expansion slot.
function upgradeAircraft(store,scheme,inventory,heldSlots=[]){
  const stock=snapshotMemo(store,'aircraftUpgrades',inventory,()=>{
    const planes=inventory.filter(i=>[6,7,8,45,56,57].includes(i.master.api_type[2]));
    return {planes,byId:new Map(planes.map(i=>[i.id,i])),choices:new Map()};
  });
  const ships=scheme.ships.slice(),used=new Set(),positions=[];
  for(const [index,entry] of ships.entries()){
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
    const keep=heldSlots.find(h=>h?.id===entry.id)?.keep;
    used.add(entry.ex??ship.api_slot_ex);
    for(const [slot,id] of entry.slots.entries()){
      used.add(id);
      const old=stock.byId.get(id);
      if(!old||keep?.[slot]||!(Number(master?.api_maxeq?.[slot]??ship.api_onslot?.[slot])>0))continue;
      const options=choices(store,stock,old);
      if(options.length)positions.push({index,slot,old,options,ship,master});
    }
  }
  // Compare gains on the actual decks, then release the displaced instance
  // for other ships. Each destination is settled once, bounding the search.
  let changed=false;
  while(positions.length){
    let best;
    for(const p of positions){
      const {index,slot,old,ship,master}=p,entry=ships[index];
      const power=id=>airPower(store,[{id:entry.id,ship,master,before:{slots:ship.api_slot},
        after:{slots:entry.slots.map((_,k)=>k===slot?id:-1)}}]);
      let before,blue;
      for(const item of p.options){
        if(used.has(item.id))continue;
        try{
          if(!canEquip(store,entry.id,item.id,slot)||
            item.sourceShipId&&item.sourceShipId!==entry.id&&!acceptsOtherSlot(store,entry.id,item.id,slot))continue;
        }catch(_){continue;} // Missing eligibility data cannot justify a replacement.
        before??=power(old.id);
        const after=power(item.id);
        if(before.status!=='range'||after.status!=='range'||after.min<before.min||after.max<before.max)continue;
        const gain=after.min-before.min,upper=after.max-before.max;
        if(!gain&&!upper&&old.master.api_id===item.master.api_id)continue;
        if(best&&(gain<best.gain||gain===best.gain&&(upper<best.upper||
          upper===best.upper&&!fighterDominates(item,best.item))))continue;
        const fitted={...entry,slots:entry.slots.with(slot,item.id)};
        if(combatIds.has(old.master.api_id)||combatIds.has(item.master.api_id)){
          blue??=bonuses(store,entry);
          const next=bonuses(store,fitted);
          if(!blue.known||!next.known||bonusStats.some(k=>next[k]<blue[k]))continue;
        }
        best={p,item,fitted,gain,upper};
      }
    }
    if(!best)break;
    ships[best.p.index]=best.fitted;
    used.delete(best.p.old.id);used.add(best.item.id);
    positions.splice(positions.indexOf(best.p),1);
    changed=true;
  }
  return changed?{...scheme,ships}:null;
}
module.exports={fighterDominates,upgradeAircraft};
