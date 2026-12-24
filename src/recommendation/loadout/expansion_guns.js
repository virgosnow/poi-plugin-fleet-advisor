'use strict';
const {canEquip,acceptsOtherSlot,filterType,tables}=require('../../domain/fleet/equipment_rules');
const {projectShip,airPower}=require('../../domain/fleet/fleet_metrics');
const {surfaceModes,surfacePower,nightImprovement}=require('../../domain/combat/night_cutin');
const spotting=require('../../domain/combat/day_spotting');
const {antiAirCutins}=require('../../domain/combat/anti_air_cutin');
const {openingASW}=require('../../domain/combat/opening_asw');
const {fleetSpecialAttacks}=require('../../domain/combat/special_attacks');
const {rankGuns}=require('./combat_value');

const main=t=>[1,2,3,38].includes(t);
const type=m=>Number(m?.api_type?.[2]);
const icon=m=>Number(m?.api_type?.[3]);
const double=t=>surfaceModes(t).some(m=>m.id==='doubleAttack');
const capacity=(t,k)=>Number(t.master.api_maxeq?.[k]||0);
const scout=t=>t.after.slots.some((id,k)=>capacity(t,k)>0&&t.items.some(e=>e.id===id&&[10,11].includes(e.type)));

// One hull at a time, from the finalist's fleet-scoped inventory. Only an
// unlocked main can make room for utility; never rebuild the rest of the kit.
function expansionGunFits(store,scheme,inventory,heldSlots=[]){
  const holds=new Map(heldSlots.filter(Boolean).map(h=>[h.id,h.keep||{}]));
  const stock=new Map(inventory.map(i=>[i.id,i])),used=new Set();
  const gear=id=>stock.get(id)?.master;
  const targets=scheme.ships.map(e=>projectShip(store,e.id,{...e,ex:e.ex??store.info.ships[e.id].api_slot_ex}));
  for(const t of targets)for(const {id} of t.items){
    if(used.has(id)||!stock.has(id))return [];
    used.add(id);
  }
  const rules=tables(store);
  const guns=inventory.filter(({master:m})=>type(m)===4||main(type(m))&&filterType(m,rules)===81);
  if(!guns.length)return [];
  const spare=inventory.filter(i=>!used.has(i.id));
  const scouts=spare.filter(i=>type(i.master)===10).sort((a,b)=>(b.master.api_saku||0)-(a.master.api_saku||0));
  const fighters=spare.filter(i=>type(i.master)===45);
  const midgets=spare.filter(i=>type(i.master)===22&&/甲標的/.test(i.master.api_name||''))
    .sort((a,b)=>(b.master.api_raig||0)-(a.master.api_raig||0));
  const special=fleetSpecialAttacks(targets,scheme.ships).get(targets[0]?.id),results=[];
  for(const [index,original] of targets.entries()){
    const {id,ship,after:entry,items,master}=original,keep=holds.get(id)||{},ex=gear(entry.ex);
    if(!(ship.api_slot_ex===-1||ship.api_slot_ex>0)||keep.ex||
      !spotting.supportsShipType(master.api_stype)&&![1,2,22].includes(Number(master.api_stype))||
      special?.state==='conditional'&&special.participants.some(p=>p.id===id))continue;
    if(entry.ex>0&&type(ex)!==39&&!(type(ex)===21&&!/噴進砲改二/.test(ex.api_name||'')))continue;
    const mains=items.filter(e=>main(e.type));
    if(mains.length<1||mains.length>2||items.some(e=>[4,5,32].includes(e.type)))continue;
    const single=mains.length===1,observed=scout(original),aa=antiAirCutins(original);
    const dayDouble=observed&&spotting.hasSpottingGuns(store,entry);
    const opening=openingASW(store,original).eligible===true;
    const protectedPair=items.some(e=>e.type===19||e.type===11&&(icon(e.master)===51||/夜間瑞雲/.test(e.master.api_name||'')));
    const best=new Map();
    const legal=(item,k)=>{
      try{return canEquip(store,id,item.id,k)&&(!item.sourceShipId||item.sourceShipId===id||acceptsOtherSlot(store,id,item.id,k));}
      catch(_){return false;}
    };
    // Both positions matter: slot capacity and the retained gun can differ.
    const slots=single?[null]:entry.slots.flatMap((iid,k)=>!keep[k]&&main(type(gear(iid)))?[k]:[]);
    for(const k of slots){
      const released=entry.slots[k],pool=guns.filter(i=>!used.has(i.id)||i.id===released);
      const base={...entry,slots:single?entry.slots.slice():entry.slots.with(k,-1),ex:-1};
      // rankGuns groups by master AND improvement and checks canEquip('ex').
      const ranked=rankGuns(store,base,pool,'ex',0,false);
      const choices=[ranked.find(i=>main(type(i.master))),ranked.find(i=>type(i.master)===4)];
      if(!choices.some(Boolean))continue;
      const fills=[];
      if(single)fills.push(['pair',null]);
      else{
        if(capacity(original,k)>0){
          for(const night of [true,false]){
            if(night?items.some(e=>e.type===10&&icon(e.master)===50):observed)continue;
            const plane=scouts.find(i=>(icon(i.master)===50)===night&&legal(i,k));
            if(plane)fills.push([night?'night':'scout',plane.id]);
          }
          let fighter,power=0;
          for(const item of fighters)if(legal(item,k)){
            const after={slots:entry.slots.map((_,j)=>k===j?item.id:-1)};
            const air=airPower(store,[{...original,after}]).min;
            if(air>power){fighter=item;power=air;}
          }
          if(fighter)fills.push(['fighter',fighter.id,power]);
        }
        if(!items.some(e=>e.type===22)){
          const sub=midgets.find(i=>legal(i,k));if(sub)fills.push(['opening',sub.id]);
        }
      }
      for(const gun of choices){
        if(!gun)continue;
        const secondary=type(gun.master)===4;
        if(!single&&secondary&&protectedPair)continue;
        for(const [role,fill,air=0] of fills){
          const trial={...base,slots:single?base.slots:base.slots.with(k,fill),ex:gun.id};
          const target=projectShip(store,id,trial);
          if(!double(target))continue;
          const day=scout(target)&&spotting.hasSpottingGuns(store,trial);
          if(!day&&(role==='night'||role==='scout'||dayDouble))continue;
          // Don't downgrade a working day double just to add a second scout.
          if(dayDouble&&secondary&&role==='night')continue;
          if(opening&&openingASW(store,target).eligible!==true)continue;
          const cutins=antiAirCutins(target);
          if(aa.some(old=>!cutins.some(c=>c.id===old.id)))continue;
          const night=surfacePower(target,store);
          const power=night.fit+(night.basePower??target.items.reduce((n,e)=>
            n+(e.master.api_houg||0)+(e.master.api_raig||0)+(nightImprovement(e)||0),0));
          const key=role+secondary,old=best.get(key);
          if(!old||air>old.air||air===old.air&&power>old.power)best.set(key,{trial,air,power,
            priority:Number(single)*4+Number(day)*2+Number(!secondary)});
        }
      }
    }
    results.push(...[...best.values()].map(row=>({...row,index})));
  }
  // Keep both main/secondary CI and double-main observation alternatives.
  return results.sort((a,b)=>b.priority-a.priority).slice(0,6)
    .map(({trial,index})=>({...scheme,ships:scheme.ships.with(index,trial)}));
}
module.exports={expansionGunFits};
