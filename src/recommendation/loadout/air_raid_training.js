'use strict';

// 5-2 C is an air raid, followed by a manual retreat. Submarines are immune
// to this attack; rocket barrage protects only the equipped ship itself.
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const {rocketBarrage}=require('../../domain/combat/anti_air_cutin');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {evaluatePoint}=require('../../domain/routes/normal_routes');
const {radarShipCount}=require('../../domain/combat/route_supply');
const startRules=require('../../../data/normal_routes/5-2.json').machineRules.start;
const SUBMARINES=new Set([13,14]),BARRAGE_SHIPS=new Set([6,7,10,11,16,18]);
// These are actual surface radars; type 51 submarine equipment has no
// whirlpool mitigation even when its name contains 電探.
const RADARS=new Set([12,13,93]);
const launcher=item=>String(item?.master?.api_name||'').replace(/\s/g,'')==='12cm30連装噴進砲改二';
const antiAirItem=item=>{
  const type=Number(item?.master?.api_type?.[2]),icon=Number(item?.master?.api_type?.[3]);
  return Number(item?.master?.api_tyku)>0&&([12,13,21,36,93].includes(type)||icon===16);
};
const rate=(store,entry)=>rocketBarrage(projectShip(store,entry.id,entry),store)?.rate;
const validRate=value=>Number.isFinite(value)&&value>=1;
const stype=(store,id)=>Number(store.const.$ships[store.info.ships[id]?.api_ship_id]?.api_stype);
function whirlpoolChance(store,scheme){
  const ships=scheme.ships.map(entry=>({stype:stype(store,entry.id)}));
  const result=evaluatePoint(startRules,ships,{});
  if(result.status==='fixed')return result.destinations.includes('A')?1:0;
  if(result.status==='random')return result.probabilities?.find(row=>row.to==='A')?.probability??0;
  return 0; // Do not trade a slot for an unconfirmed route.
}
function trainingFuelEstimate(store,scheme){
  const chance=whirlpoolChance(store,scheme),count=Math.min(6,radarShipCount(store,scheme.ships));
  const reduction=[0,.25,.4,.5,.55,.58,.6][count];
  // 5-2 A loses 30% of starting fuel, capped at 70 per ship; C's
  // air raid uses 6% of maximum fuel. This is a full-supply reference.
  return scheme.ships.reduce((sum,entry)=>{
    const master=store.const.$ships[store.info.ships[entry.id]?.api_ship_id],fuel=Number(master?.api_fuel_max||0);
    return sum+fuel*.06+chance*Math.min(70,Math.floor(fuel*.3*(1-reduction)+1e-9));
  },0);
}
const pinnedFlagship=(scheme,args)=>args.fixedShipIds?.includes(scheme.ships[0]?.id)||
  args.heldSlots?.some(entry=>entry?.id===scheme.ships[0]?.id&&entry.pin);
function flagshipNeedsCover(store,scheme){
  const flagship=scheme.ships[0];
  return !!flagship&&!SUBMARINES.has(stype(store,flagship.id))&&!validRate(rate(store,flagship));
}
function orderTrainingSubmarines(store,scheme,locked){
  const positions=scheme.ships.map((_,index)=>index).filter(index=>index>0&&!locked.has(index));
  const entries=positions.map(index=>scheme.ships[index]);
  const ordered=entries.filter(entry=>!SUBMARINES.has(stype(store,entry.id)))
    .concat(entries.filter(entry=>SUBMARINES.has(stype(store,entry.id))));
  if(entries.every((entry,index)=>entry===ordered[index]))return scheme;
  const ships=scheme.ships.slice();positions.forEach((index,i)=>{ships[index]=ordered[i];});
  return {...scheme,ships};
}
function assessTraining(store,scheme,args={}){
  if(!scheme?.ships?.length)return false;
  return scheme.ships.every((entry,index)=>{
    const type=stype(store,entry.id);
    if(SUBMARINES.has(type))return true;
    if(BARRAGE_SHIPS.has(type)&&validRate(rate(store,entry)))return true;
    // A manually selected training flagship may sail with any number of
    // protected escorts. Cover is probabilistic even with a full fleet.
    return index===0&&pinnedFlagship(scheme,args)&&
      scheme.ships.slice(1).some(escort=>BARRAGE_SHIPS.has(stype(store,escort.id))&&validRate(rate(store,escort)));
  });
}
const gapFree=entry=>{let gap=false;for(const id of entry.slots){if(!(id>0))gap=true;else if(gap)return false;}return true;};
function fitTraining(store,scheme,inventory,args={}){
  const holds=new Map((args.heldSlots||[]).filter(Boolean).map(entry=>[entry.id,entry.keep||{}]));
  const next={...scheme,ships:scheme.ships.map(entry=>({...entry,slots:entry.slots.slice()}))};
  const used=new Set(next.ships.flatMap(entry=>entry.slots.concat(entry.ex)).filter(id=>id>0));
  const allowed=(entry,item,slot)=>{try{return !used.has(item.id)&&canEquip(store,entry.id,item.id,slot)&&
    (!item.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,item.id,slot));}catch(_){return false;}};
  const guns=inventory.filter(antiAirItem);
  // Instances with the same master and improvement have the same effects and
  // slot eligibility. Keep one currently available instance per variant.
  const distinct=items=>[...new Map(items.map(item=>[`${store.info.equips[item.id]?.api_slotitem_id}:${Number(store.info.equips[item.id]?.api_level||0)}`,item])).values()];
  const ships=next.ships.map((entry,index)=>({entry,index,type:stype(store,entry.id)}));
  const escortFlagship=pinnedFlagship(next,args)&&ships.slice(1).some(row=>BARRAGE_SHIPS.has(row.type));
  // Reserve the strongest equipment for the ships with the fewest free slots.
  const protectedShips=ships.filter(row=>BARRAGE_SHIPS.has(row.type)&&!(row.index===0&&escortFlagship)).sort((a,b)=>a.entry.slots.length-b.entry.slots.length||a.index-b.index);
  function fitProtection(entry){
    if(validRate(rate(store,entry))&&gapFree(entry))return true;
    const keep=holds.get(entry.id)||{},slots=entry.slots.map((_,index)=>index).filter(index=>!keep[index]&&entry.slots[index]<=0);
    if(!keep.ex&&entry.ex<=0&&store.info.ships[entry.id].api_slot_ex!==0)slots.unshift('ex');
    const candidates=[];
    const hasLauncher=entry.slots.concat(entry.ex).some(id=>launcher({master:store.const.$equips[store.info.equips[id]?.api_slotitem_id]}));
    for(const position of hasLauncher?[null]:slots)for(const rocket of hasLauncher?[null]:distinct(inventory.filter(launcher).filter(item=>allowed(entry,item,position))))for(const allowExtraLauncher of [false,true]){
      if(allowExtraLauncher&&candidates.some(choice=>choice.picked.filter(id=>launcher({master:store.const.$equips[store.info.equips[id]?.api_slotitem_id]})).length<=(hasLauncher?0:1)))continue;
      const trial={...entry,slots:entry.slots.slice()},picked=[];
      const assign=(item,slot)=>{if(slot==='ex')trial.ex=item.id;else trial.slots[slot]=item.id;picked.push(item.id);};
      if(rocket)assign(rocket,position);
      for(const slot of slots){
        if(slot===position)continue;
        if(validRate(rate(store,trial))&&gapFree(trial))break;
        const weight=item=>{const type=Number(item.master.api_type[2]),aa=Number(item.master.api_tyku||0),star=Number(store.info.equips[item.id]?.api_level||0),high=Number(item.master.api_type[3])===16;
          return (type===21?6:high||type===36?4:3)*aa+(type===21?(aa>=8?6:4):high?(aa>=8?3:2):type===36?2:0)*Math.sqrt(star)+(launcher(item)?42:0);};
        const shortlist=distinct(guns.filter(item=>(allowExtraLauncher||!launcher(item))&&!picked.includes(item.id)&&allowed(entry,item,slot)))
          .sort((a,b)=>weight(b)-weight(a)||a.id-b.id).slice(0,12);
        const item=shortlist.map(item=>{
          const candidate={...trial,slots:trial.slots.slice()};
          if(slot==='ex')candidate.ex=item.id;else candidate.slots[slot]=item.id;
          return {item,rate:rate(store,candidate)};
        }).filter(row=>Number.isFinite(row.rate)).sort((a,b)=>b.rate-a.rate||
          Number(a.item.master.api_tyku||0)-Number(b.item.master.api_tyku||0)||a.item.id-b.item.id)[0]?.item;
        if(item)assign(item,slot);
      }
      if(validRate(rate(store,trial))&&gapFree(trial))candidates.push({trial,picked});
    }
    const launchers=choice=>choice.picked.filter(id=>launcher({master:store.const.$equips[store.info.equips[id]?.api_slotitem_id]})).length;
    candidates.sort((a,b)=>launchers(a)-launchers(b)||a.picked.length-b.picked.length||a.picked.reduce((n,id)=>n+Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_tyku||0),0)-
      b.picked.reduce((n,id)=>n+Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_tyku||0),0));
    if(!candidates.length)return false;
    const best=candidates[0];entry.slots=best.trial.slots;entry.ex=best.trial.ex;best.picked.forEach(id=>used.add(id));
    return true;
  }
  for(const {entry} of protectedShips)if(!fitProtection(entry))return null;
  // After protecting all escorts, use spare equipment on a capable flagship
  // when possible. A shortage leaves its original held equipment untouched.
  if(escortFlagship&&BARRAGE_SHIPS.has(ships[0].type))fitProtection(ships[0].entry);
  // A radar on a different ship reduces the whole fleet's A-point loss.
  // Only fill free, unlocked slots after barrage is secured. Avoid extra
  // equipment when the reviewed start rules show that A is unreachable.
  if(whirlpoolChance(store,next)>0){
    const needed=Math.max(0,3-radarShipCount(store,next.ships));
    const radars=inventory.filter(item=>RADARS.has(Number(item.master.api_type?.[2]))&&!used.has(item.id));
    const carriesRadar=entry=>radarShipCount(store,[entry])>0;
    const candidates=ships.filter(({entry})=>!carriesRadar(entry)).map(({entry,index})=>{
      const keep=holds.get(entry.id)||{},positions=[];
      if(!keep.ex&&entry.ex<=0&&store.info.ships[entry.id].api_slot_ex!==0)positions.push('ex');
      // Equipment layouts must remain gap-free, including manually held slots.
      const slot=entry.slots.findIndex(id=>id<=0);
      if(slot>=0&&!keep[slot])positions.push(slot);
      const options=radars.flatMap(item=>{const position=positions.find(pos=>allowed(entry,item,pos));return position===undefined?[]:[{item,position}];})
        .sort((a,b)=>Number(b.item.sourceShipId===entry.id)-Number(a.item.sourceShipId===entry.id)||
          Number(b.item.master.api_tyku||0)-Number(a.item.master.api_tyku||0)||a.item.id-b.item.id);
      return {entry,index,options};
    }).filter(row=>row.options.length).sort((a,b)=>a.options.length-b.options.length||a.index-b.index);
    // Augmenting matches avoid wasting the only compatible radar of another
    // ship. Equipment instances remain unique and respect borrowing rules.
    const assigned=new Map(),choices=new Map();
    function match(row,seen){
      for(const option of row.options){
        const id=option.item.id;if(seen.has(id))continue;seen.add(id);
        const previous=assigned.get(id);
        if(!previous||match(previous,seen)){assigned.set(id,row);choices.set(row,option);return true;}
      }
      return false;
    }
    let count=0;for(const row of candidates){if(count>=needed)break;if(match(row,new Set()))count++;}
    for(const [row,option] of choices){
      if(option.position==='ex')row.entry.ex=option.item.id;else row.entry.slots[option.position]=option.item.id;
      used.add(option.item.id);
    }
  }
  // A non-barrage flagship remains vulnerable even with escorts. Give it
  // compatible surplus anti-air guns without claiming guaranteed cover.
  const flagship=ships[0];
  if(flagship&&!SUBMARINES.has(flagship.type)&&(!BARRAGE_SHIPS.has(flagship.type)||escortFlagship)){
    const entry=flagship.entry,keep=holds.get(entry.id)||{};
    for(const slot of entry.slots.map((_,index)=>index)){
      if(keep[slot]&&entry.slots[slot]<=0)break;
      if(keep[slot]||entry.slots[slot]>0)continue;
      const item=guns.filter(candidate=>!launcher(candidate)&&allowed(entry,candidate,slot))
        .sort((a,b)=>Number(b.master.api_tyku||0)-Number(a.master.api_tyku||0)||a.id-b.id)[0];
      if(item){entry.slots[slot]=item.id;used.add(item.id);}
    }
  }
  return next.ships.every(gapFree)&&assessTraining(store,next,args)?next:null;
}
module.exports={assessTraining,fitTraining,whirlpoolChance,trainingFuelEstimate,flagshipNeedsCover,orderTrainingSubmarines,launcher,rate};
