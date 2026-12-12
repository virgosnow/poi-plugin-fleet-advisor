'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {flags}=require('../../domain/combat/installation_attack');
const type=m=>m?.api_type?.[2];
const stat=(m,k)=>Number(m?.[k]||0);
const role=(accept,score)=>({accept,score});
const gun=role(m=>type(m)===2,m=>stat(m,'api_houg')+stat(m,'api_houm'));
const aa=role(m=>type(m)===1&&m.api_type[3]===16,m=>stat(m,'api_tyku')+stat(m,'api_houm'));
const radar=role(m=>[12,13].includes(type(m))&&stat(m,'api_tyku')>=2,m=>stat(m,'api_tyku')+stat(m,'api_houm'));
const asw=m=>stat(m,'api_tais')+stat(m,'api_houm');
const sonar=role(m=>type(m)===14,asw),projector=role(m=>type(m)===15,asw);
const tank=role(m=>type(m)===24&&flags(m).some(tag=>['army','regiment','m4','chiha','chihaKai','africa2'].includes(tag)),()=>1);
const amphibian=role(m=>type(m)===46,()=>1),midget=role(m=>type(m)===22,m=>stat(m,'api_raig'));
const fighter=role(m=>type(m)===45,m=>stat(m,'api_tyku'));

// Create alternative role assignments for mixed submarine / installation
// routes. No named hull is required. Missing equipment or locked slots leave
// the original ship intact; route and complete-fleet checks are the caller's.
function variants(store,scheme,inventory,holds=[]){
  const held=new Map(holds.filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const destroyers=scheme.ships.filter(entry=>Number(store.const.$ships[store.info.ships[entry.id]?.api_ship_id]?.api_stype)===2);
  const results=[],seen=new Set([JSON.stringify(scheme)]);
  for(const airEscort of destroyers)for(const addFighter of [false,true]){
    const used=new Set(scheme.ships.flatMap(ship=>ship.slots.concat(ship.ex)).filter(id=>id>0));
    const ships=scheme.ships.map(ship=>{
      const hull=ownedShipMaster(store,store.info.ships[ship.id]),keep=held.get(ship.id)||{};
      let roles;
      if(hull.api_stype===3)roles=[midget,amphibian,gun,gun];
      if(hull.api_stype===2)roles=ship.id===airEscort.id?[aa,aa,radar]:[sonar,tank,projector];
      if(addFighter&&hull.api_stype===17){
        const k=ship.slots.map((id,k)=>({id,k,planes:hull.api_maxeq?.[k]||0})).filter(({id,k,planes})=>
          !keep[k]&&planes>0&&(id<=0||flags(master(id)).some(tag=>['wg','rocket','rocketConcentrated'].includes(tag))))
          .sort((a,b)=>b.planes-a.planes)[0]?.k;
        if(k>=0){roles=Array(k+1).fill(null);roles[k]=fighter;}
      }
      if(!roles||roles.length>ship.slots.length)return ship;
      const reserved=new Set(used),slots=ship.slots.slice();
      roles.forEach((task,k)=>{if(task&&!keep[k])reserved.delete(slots[k]);});
      for(const [k,task] of roles.entries()){
        if(!task)continue;
        if(keep[k]){if(!master(slots[k])||!task.accept(master(slots[k])))return ship;continue;}
        let best=null,bestScore=-Infinity;
        for(const item of inventory){
          if(reserved.has(item.id)||!task.accept(item.master)||!canEquip(store,ship.id,item.id,k)||
            item.sourceShipId&&item.sourceShipId!==ship.id&&!acceptsOtherSlot(store,ship.id,item.id,k))continue;
          const owned=store.info.equips[item.id],score=task.score(item.master)+Number(owned.api_level||0)*.15+Number(owned.api_alv||0)*.1;
          if(score>bestScore||score===bestScore&&item.id===slots[k]){best=item;bestScore=score;}
        }
        if(!best)return ship;slots[k]=best.id;reserved.add(best.id);
      }
      for(const id of ship.slots)used.delete(id);
      for(const id of slots)if(id>0)used.add(id);
      return {...ship,slots};
    });
    const proposal={...scheme,ships},key=JSON.stringify(proposal);
    if(!seen.has(key)){seen.add(key);results.push(proposal);}
  }
  return results;
}
module.exports={variants};
