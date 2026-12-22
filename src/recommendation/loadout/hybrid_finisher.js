'use strict';
const {hasDuplicateShipFamily,usableSlots}=require('../context');
const {equipmentForFleet}=require('./equipment_borrowing');
const {rankGuns}=require('./combat_value');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const {surfaceModes,surfacePower}=require('../../domain/combat/night_cutin');
const {reading,isAswWeapon}=require('../../domain/combat/asw_combat');

// A three-slot torpedo cruiser cannot keep two guns, a midget and a sonar
// pair. Try the same assignment on an eligible larger escort, including an
// expansion secondary if permitted. Never require a particular ship name.
function hybridFinishers(store,scheme,inventory,{roster,lockedIds=new Set(),heldSlots=[],automaticFilters}={}){
  const results=[],used=new Set(scheme.ships.flatMap(e=>e.slots.concat(e.ex)));
  const locked=new Set(lockedIds);
  for(const h of heldSlots)if(h?.pin||Object.keys(h?.keep||{}).length)locked.add(h.id);
  const rows=scheme.ships.map(({id})=>{
    const ship=store.info.ships[id],master=store.const.$ships[ship.api_ship_id];
    return {id,ship,master,stype:Number(master.api_stype)};
  });
  for(const [index,entry] of scheme.ships.entries()){
    if(index===0||![3,4].includes(rows[index].stype))continue;
    const source=projectShip(store,entry.id,entry);
    const kit=source.items.filter(i=>isAswWeapon(i.master)||i.type===22);
    if(kit.length!==3||!kit.some(i=>i.type===22)||!reading(store,entry).opening||
      surfaceModes(source).some(m=>m.id==='doubleAttack'))continue;
    const keep=heldSlots.find(h=>h?.id===entry.id)?.keep||{};
    const alternatives=roster&&!locked.has(entry.id)?roster.filter(r=>r.stype===3&&r.available&&r.master.api_slot_num>=4&&
      !rows.some(h=>h.id===r.id)&&!hasDuplicateShipFamily(rows.with(index,r)))
      .sort((a,b)=>b.level-a.level||a.id-b.id).slice(0,6):[];
    const options=[rows[index],...alternatives];
    for(const row of options){
      const same=row.id===entry.id,slots=usableSlots(store,row.id),expanded=row.ship.api_slot_ex!==0&&row.ship.api_slot_ex!=null;
      if(slots.length<4||slots.length===4&&!expanded)continue;
      if(!same&&(entry.slots.length!==3||entry.ex>0))continue;
      const stock=equipmentForFleet(inventory,rows.with(index,row),automaticFilters);
      const available=new Map(stock.map(i=>[i.id,i]));
      if(!same&&[...used].some(id=>id>0&&!available.has(id)))continue;
      const base={id:row.id,slots:slots.map((_,k)=>entry.slots[k]??-1),ex:same?entry.ex:-1};
      try{
        if(!same&&!base.slots.every((id,k)=>id<=0||canEquip(store,row.id,id,k)&&
          (!available.get(id)?.sourceShipId||available.get(id).sourceShipId===row.id||acceptsOtherSlot(store,row.id,id,k))))continue;
      }catch(_){continue;}
      const positions=[];
      for(const [k,id] of [...base.slots.entries(),...expanded?[['ex',base.ex]]:[]]){
        if(same&&keep[k]||kit.some(i=>i.id===id))continue;
        const type=Number(available.get(id)?.master.api_type?.[2]);
        if(id<=0||[1,2,4,21,39].includes(type))positions.push(k);
      }
      if(positions.length<2)continue;
      const guns=stock.filter(i=>!used.has(i.id)&&[1,2,4].includes(Number(i.master.api_type[2])));
      let best=null;
      for(const [j,k] of positions.entries())for(const l of positions.slice(j+1)){
        const a=rankGuns(store,base,guns,k,0,false).slice(0,2),b=rankGuns(store,base,guns,l,0,false).slice(0,2);
        for(const first of a)for(const second of b){
          if(first.id===second.id)continue;
          const fit={...base,slots:base.slots.with(k,first.id)};
          if(l==='ex')fit.ex=second.id;else fit.slots[l]=second.id;
          if(fit.slots.some((id,i)=>id>0&&i&&fit.slots[i-1]<=0))continue;
          const target=projectShip(store,row.id,fit),asw=reading(store,fit);
          if(!asw.opening||!asw.normal||!surfaceModes(target).some(m=>m.id==='doubleAttack'))continue;
          const power=surfacePower(target,store).basePower;
          if(power>0&&(!best||power>best.power))best={power,scheme:{...scheme,ships:scheme.ships.with(index,fit)}};
        }
      }
      if(best)results.push(best);
    }
  }
  return results.sort((a,b)=>b.power-a.power).slice(0,2).map(r=>r.scheme);
}
module.exports={hybridFinishers};
