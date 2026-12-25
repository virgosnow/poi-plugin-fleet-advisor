'use strict';
// Compare bounded complete outfits; a balloon is not an automatic upgrade.
const balloon=require('../../domain/combat/balloon');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');

function applicable(profile){
  const paths=profile?.routePaths?.length?profile.routePaths.map(path=>path.nodes):profile?.examples||[];
  const nodes=new Set(paths.flat());
  return (profile?.mapPreview?.nodes||[]).some(node=>nodes.has(node.id)&&
    balloon.reading(profile.area,node.id,node.kind,[{items:[513]}]).status==='active');
}
function variants(store,scheme,inventory,{profile,heldSlots=[],limit=6}={}){
  if(!applicable(profile)||limit<=0)return [];
  const holds=new Map(heldSlots.filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const isBalloon=id=>Number(store.info.equips[id]?.api_slotitem_id)===513;
  const stock=inventory.filter(item=>Number(item.master?.api_id)===513);
  if(!stock.length)return [];
  const results=[],seen=new Set([JSON.stringify(scheme)]);let frontier=[scheme];
  for(let depth=0;depth<3&&frontier.length&&results.length<limit;depth++){
    const choices=[];
    for(const current of frontier){
      const occupied=new Set(current.ships.flatMap(ship=>ship.slots.concat(ship.ex)).filter(id=>id>0));
      const carrying=current.ships.filter(ship=>ship.slots.concat(ship.ex).some(isBalloon)).length;
      if(carrying>=3)continue;
      for(const entry of current.ships){
        if(entry.slots.concat(entry.ex).some(isBalloon))continue;
        const keep=holds.get(entry.id)||{},ship=store.info.ships[entry.id];
        const positions=entry.slots.map((id,k)=>({id,k})).concat(ship?.api_slot_ex===0?[]:[{id:entry.ex,k:'ex'}]);
        for(const {id:old,k} of positions){
          if(keep[k]||k!=='ex'&&old<=0&&entry.slots.slice(k+1).some(id=>id>0))continue;
          const item=stock.find(row=>!occupied.has(row.id)&&(()=>{
            try{return canEquip(store,entry.id,row.id,k)&&
              (!row.sourceShipId||row.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,row.id,k));}
            catch(_){return false;}
          })());
          if(!item)continue;
          const changed={...entry,slots:entry.slots.slice()};
          if(k==='ex')changed.ex=item.id;else changed.slots[k]=item.id;
          const proposal={...current,ships:current.ships.map(ship=>ship===entry?changed:ship)};
          const key=JSON.stringify(proposal);if(seen.has(key))continue;seen.add(key);
          const type=Number(master(old)?.api_type?.[2]);
          // Examine free slots and auxiliary trades first, but retain other
          // legal trades for the route simulator to judge.
          const cost=old<=0?0:[12,13,21,27,39,93].includes(type)?1:2;
          choices.push({proposal,cost,shipId:entry.id});
        }
      }
    }
    choices.sort((a,b)=>a.cost-b.cost||a.shipId-b.shipId);
    // Preserve different carriers of the balloon before spending the budget
    // on multiple slots aboard the same ship.
    const next=[],ships=new Set();
    for(const choice of choices){
      if(ships.has(choice.shipId))continue;
      ships.add(choice.shipId);next.push(choice.proposal);
      if(next.length>=2)break;
    }
    frontier=next;results.push(...next.slice(0,limit-results.length));
  }
  return results;
}
module.exports={applicable,variants};
