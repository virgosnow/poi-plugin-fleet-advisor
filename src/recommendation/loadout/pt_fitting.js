'use strict';
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {outfit,routeHasPT}=require('../../domain/combat/pt_boats');

const templates=[['gun','gun','lookout'],['gun','mg','lookout'],['gun','gun','boat']];
function role(master){
  const type=master?.api_type?.[2];
  if(type===1)return 'gun';
  if(type===21)return 'mg';
  if([129,412].includes(master?.api_id))return 'lookout';
  if([408,409].includes(master?.api_id))return 'boat';
}
function legal(store,id,item,slot){
  try{return canEquip(store,id,item.id,slot)&&(!item.sourceShipId||item.sourceShipId===id||acceptsOtherSlot(store,id,item.id,slot));}
  catch(_){return false;}
}
// Inventory is already scoped to this fleet. Keep installed copies where
// possible and match at most three roles to distinct legal positions. Never
// enumerate permutations of equivalent spare copies.
function refit(store,entry,keep,roles,stock,master){
  const positions=entry.slots.map((id,k)=>({id,k}));
  const ex=store.info.ships[entry.id].api_slot_ex;
  if(ex===-1||ex>0)positions.unshift({id:entry.ex,k:'ex'});
  const slots=entry.slots.slice(),next={...entry,slots},claimed=new Set();
  function match(index){
    if(index===roles.length)return true;
    const want=roles[index],choices=[];
    for(const {id,k} of positions){
      if(claimed.has(k))continue;
      const old=master(id);
      if(role(old)===want){choices.push({id,k,cost:0});continue;}
      if(keep?.[k]||id>0&&!role(old)&&![4,5,12,13].includes(old?.api_type?.[2]))continue;
      const item=stock.get(want)?.find(item=>!claimed.has('item'+item.id)&&legal(store,entry.id,item,k));
      if(item)choices.push({id:item.id,k,cost:id>0?[12,13].includes(old?.api_type?.[2])?3:2:1});
    }
    for(const {id,k} of choices.sort((a,b)=>a.cost-b.cost)){
      claimed.add(k);claimed.add('item'+id);
      if(match(index+1)){
        if(k==='ex')next.ex=id;else slots[k]=id;
        return true;
      }
      claimed.delete(k);claimed.delete('item'+id);
    }
    return false;
  }
  return match(0)&&next;
}
// Only a swap that increases the actual number of adjacent beneficiaries
// is worth a pilot. Fixed-fleet refits never request an order change.
function adjacent(fleet,locked){
  const count=rows=>rows.reduce((n,t,i)=>n+Number(outfit(t.master.api_stype,rows,i).aim===32),0);
  if(!fleet.some((t,i)=>outfit(t.master.api_stype,fleet,i).aim===64))return null;
  let best=count(fleet),swap=null;
  for(let i=0;i<fleet.length;i++)for(let j=i+1;j<fleet.length;j++){
    if(locked.has(i)||locked.has(j))continue;
    const value=count(fleet.with(i,fleet[j]).with(j,fleet[i]));
    if(value>best){best=value;swap=[i,j];}
  }
  return swap;
}
function variants(store,{profile,scheme},inventory,heldSlots=[],locked){
  if(!routeHasPT(profile))return [];
  const fleet=scheme.ships.map(s=>projectShip(store,s.id,s));
  const held=new Map(heldSlots.filter(Boolean).map(s=>[s.id,s.keep]));
  const used=new Set(fleet.flatMap(t=>t.items.map(e=>e.id))),stock=new Map();
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  for(const item of inventory){
    const key=role(item.master);
    if(!key||used.has(item.id))continue;
    if(!stock.has(key))stock.set(key,[]);
    stock.get(key).push(item);
  }
  for(const pool of stock.values())pool.sort((a,b)=>
    (store.info.equips[b.id].api_level||0)-(store.info.equips[a.id].api_level||0)||
    (b.master.api_houg||0)-(a.master.api_houg||0)||(b.master.api_houm||0)-(a.master.api_houm||0)||
    Number(!!a.sourceShipId)-Number(!!b.sourceShipId)||a.id-b.id);
  const results=new Map();
  for(const roles of templates){
    let best=null,gain=0;
    for(const [i,t] of fleet.entries()){
      const type=t.master.api_stype;
      if(![1,2].includes(type))continue;
      const next=refit(store,scheme.ships[i],held.get(t.id),roles,stock,master);
      if(!next)continue;
      const alternative=fleet.with(i,projectShip(store,t.id,next));
      const delta=outfit(type,alternative,i).accuracy-outfit(type,fleet,i).accuracy;
      if(delta>gain){gain=delta;best={...scheme,ships:scheme.ships.with(i,next)};}
    }
    if(best)results.set(JSON.stringify(best.ships),best);
  }
  const fits=[...results.values()],swap=locked&&adjacent(fleet,locked);
  if(swap){
    const [i,j]=swap;
    for(const base of [scheme,...fits.slice(0,1)])
      fits.push({...base,ships:base.ships.with(i,base.ships[j]).with(j,base.ships[i])});
  }
  return fits;
}
module.exports={variants};
