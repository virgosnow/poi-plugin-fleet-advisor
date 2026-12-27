'use strict';
const {antiAirCutins}=require('../../domain/combat/anti_air_cutin');
const {surfaceModes}=require('../../domain/combat/night_cutin');
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');

// Trade one escort's torpedoes for a verified AACI. Preserve the remaining
// finishers, expansion slot, speed equipment and the scout/illumination set.
function mixedFinishers(store,scheme,stock,heldSlots=[]){
  const used=new Set(scheme.ships.flatMap(h=>h.slots.concat(h.ex)));
  const holds=new Map(heldSlots.filter(Boolean).map(h=>[h.id,h.keep]));
  const types=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type;
  const pool=stock.filter(i=>!used.has(i.id));
  const score=i=>2*(i.master.api_tyku||0)+(i.master.api_houg||0)+(i.master.api_houm||0)+
    Math.sqrt(store.info.equips[i.id]?.api_level||0);
  const ranked=items=>items.sort((a,b)=>score(b)-score(a)||a.id-b.id);
  const guns=ranked(pool.filter(i=>i.master.api_type[2]===1&&i.master.api_type[3]===16&&i.master.api_tyku>=8));
  const radars=ranked(pool.filter(i=>[12,13,93].includes(i.master.api_type[2])&&i.master.api_tyku>0));
  if(!guns.length||!radars.length)return [];
  const dualRadars=radars.filter(i=>i.master.api_saku>=5);
  const candidates=[];
  let finishers=0;
  for(const h of scheme.ships){
    const projected=projectShip(store,h.id,h);
    if(surfaceModes(projected).some(m=>m.id==='torpedoDouble'))finishers++;
    if(projected.master.api_stype!==2||antiAirCutins(projected).length)continue;
    const free=[];
    for(const [k,id] of h.slots.entries())
      if(types(id)?.[2]===5&&!holds.get(h.id)?.[k])free.push(k);
    if(free.length<2)continue;
    candidates.push({h,free,luck:projected.ship.api_lucky?.[0]||0});
  }
  if(finishers<2)return [];
  const out=new Map();
  for(const {h,free} of candidates.sort((a,b)=>a.luck-b.luck)){
    for(const [name,needs] of [['aaci-hybrid',[guns,dualRadars]],['aaci-double',[guns,guns,radars]]]){
      if(out.has(name)||free.length<needs.length)continue;
      const slots=h.slots.slice();
      const complete=needs.every((pool,i)=>{
        const k=free[i];
        const pick=pool.find(item=>{
          if(slots.includes(item.id))return false;
          try{return canEquip(store,h.id,item.id,k)&&(!item.sourceShipId||item.sourceShipId===h.id||acceptsOtherSlot(store,h.id,item.id,k));}
          catch(_){return false;}
        });
        if(!pick)return false;
        slots[k]=pick.id;return true;
      });
      if(!complete)continue;
      const next={...h,slots},t=projectShip(store,h.id,next);
      const modes=surfaceModes(t);
      if(!antiAirCutins(t).length||!modes.some(m=>name==='aaci-hybrid'?m.id==='mainTorpedoRadar':m.id==='doubleAttack'))continue;
      out.set(name,{name,scheme:{...scheme,ships:scheme.ships.map(s=>s===h?next:s)}});
    }
    if(out.size===2)break;
  }
  return [...out.values()];
}
module.exports={mixedFinishers};
