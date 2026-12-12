'use strict';
const {ownedShipMaster}=require('../domain/fleet/owned_ship_master');
const {canEquip,acceptsOtherSlot}=require('../domain/fleet/equipment_rules');
const {hasSpottingGuns}=require('../domain/combat/day_spotting');
const enemyLoadout=require('../domain/combat/practice_enemy_loadout');
const enemyAir=require('../domain/combat/practice_enemy_air');

// Held equipment lives in the scheme, independently of these automatic pools.
function usableEquipment(inventory){
  return inventory.filter(({master})=>{
    const type=Number(master?.api_type?.[2]);
    return ![7,8,11,25,26,57,58,91].includes(type)&&!(type===41&&Number(master?.api_tais||0)>0);
  });
}

function gearType(store,id){
  return Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]);
}

function secureAir(estimate){
  return estimate?.status==='estimated'&&estimate.states?.length>0&&
    estimate.states.every(state=>state==='superiority'||state==='supremacy');
}

// With neither side launching aircraft, a single small fighter slot can
// enable every observer. Only spend an empty slot or a spare automatic
// radar if the reference predicts no bauxite loss, even at the upper bound.
function freeFighterCover(store,scheme,inventory,held,reference){
  const used=new Set(scheme.ships.flatMap(entry=>[...entry.slots,entry.ex]));
  const fighters=inventory.filter(item=>[6,45].includes(Number(item.master.api_type[2]))&&
    Number(item.master.api_tyku)>0&&!used.has(item.id));
  if(!fighters.length)return null;
  const locks=new Map(held.map(entry=>[entry.id,entry.keep]));
  const positions=scheme.ships.flatMap((entry,index)=>{
    const master=ownedShipMaster(store,store.info.ships[entry.id]);
    return entry.slots.map((old,slot)=>({index,slot,old,count:master.api_maxeq?.[slot]}))
      .filter(({old,slot,count})=>count>0&&!locks.get(entry.id)?.[slot]&&
        (old<=0?!entry.slots.slice(0,slot).some(id=>id<=0):[12,13].includes(gearType(store,old))));
  }).sort((a,b)=>Number(a.old>0)-Number(b.old>0)||a.count-b.count);
  for(const {index,slot} of positions){
    const entry=scheme.ships[index];
    const fighter=fighters.find(item=>{
      try{return canEquip(store,entry.id,item.id,slot)&&
        (!item.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,item.id,slot));}
      catch(_){return false;}
    });
    if(!fighter)continue;
    const ships=scheme.ships.slice();
    ships[index]={...entry,slots:entry.slots.map((id,k)=>k===slot?fighter.id:id)};
    const candidate={...scheme,ships},air=enemyAir.estimate(store,candidate,reference);
    if(secureAir(air)&&air.bauxite?.max===0)return candidate;
  }
  return null;
}

function fitPracticeAir(store,blank,inventory,enemy,held,fit){
  const withoutFighters=inventory.filter(item=>![6,45,56].includes(Number(item.master.api_type[2])));
  const reference=enemy.known&&enemyLoadout.generate(store,enemy);
  const baseline=reference?.status==='estimated'?enemyAir.estimate(store,blank,reference):null;
  if(!baseline?.states?.length||baseline.status!=='estimated')return fit(withoutFighters,false);
  // Pinned aircraft or an enemy strike can already provide air superiority.
  if(secureAir(baseline))return fit(withoutFighters,true);
  if(baseline.states.length===1&&baseline.states[0]==='noAirBattle'){
    const scheme=fit(withoutFighters,true);
    const observer=scheme.ships.some(entry=>hasSpottingGuns(store,entry)&&entry.slots.some((id,k)=>
      [10,11].includes(gearType(store,id))&&ownedShipMaster(store,store.info.ships[entry.id]).api_maxeq?.[k]>0));
    if(observer){
      const covered=freeFighterCover(store,scheme,inventory,held,reference);
      if(covered)return covered;
    }
  }else{
    let best=fit(inventory,true);
    let bestAir=enemyAir.estimate(store,best,reference);
    if(secureAir(bestAir)){
      // The carrier fitter can fill several spare slots with fighters. Try
      // smaller subsets, always verifying the refitted slots and their losses.
      const fixed=new Set(blank.ships.flatMap(entry=>entry.slots));
      const automatic=best.ships.flatMap(entry=>entry.slots).filter(id=>
        !fixed.has(id)&&[6,45,56].includes(gearType(store,id)));
      let low=1,high=automatic.length;
      while(low<high){
        const count=Math.floor((low+high)/2),allowed=new Set(automatic.slice(0,count));
        const limited=inventory.filter(item=>![6,45,56].includes(Number(item.master.api_type[2]))||allowed.has(item.id));
        const candidate=fit(limited,true),air=enemyAir.estimate(store,candidate,reference);
        if(secureAir(air)&&Number.isFinite(air.bauxite?.max)&&air.bauxite.max<=bestAir.bauxite?.max){
          best=candidate;bestAir=air;high=count;
        }else low=count+1;
      }
      return best;
    }
  }
  return fit(withoutFighters,false);
}
module.exports={usableEquipment,fitPracticeAir};
