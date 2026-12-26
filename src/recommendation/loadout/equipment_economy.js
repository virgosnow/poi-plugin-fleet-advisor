'use strict';
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');

// Opportunity cost is deliberately heuristic: the game exposes rarity and
// owned instances, not an authoritative list of what a player wants to save.
// Compare variants only after the normal fitter has found a usable loadout.
const TYPES=new Set([1,2,3,4,12,13,14,15,40,93]);
const STATS=['api_houg','api_raig','api_tyku','api_tais','api_saku','api_houm'];
function variants(store,scheme,inventory,heldSlots=[],limit=6,reserveRares=false){
  const held=new Map(heldSlots.filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const used=new Set(scheme.ships.flatMap(ship=>[...ship.slots,ship.ex]).filter(id=>id>0));
  const selected=new Set(scheme.ships.map(ship=>ship.id)),counts=new Map(),byId=new Map();
  for(const item of inventory){const id=store.info.equips[item.id]?.api_slotitem_id;
    if(id>0){counts.set(id,(counts.get(id)||0)+1);byId.set(item.id,item);}}
  const type=item=>Number(item?.master?.api_type?.[2]);
  const cost=item=>{
    const raw=Number(item?.master?.api_rare),rarity=Number.isFinite(raw)&&raw>0?Math.min(8,raw):0;
    const instance=store.info.equips[item.id],count=counts.get(instance?.api_slotitem_id)||1;
    return rarity*3+(count===1?6:count<=3?3:0)+(Number(instance?.api_level)||0)*.3;
  };
  const change=(ship,k,id)=>{
    const current=k==='ex'?store.info.ships[ship.id]?.api_slot_ex:store.info.ships[ship.id]?.api_slot?.[k];
    if(current===id)return 0;
    const a=store.info.equips[current],b=store.info.equips[id];
    return a&&b&&a.api_slotitem_id===b.api_slotitem_id&&(a.api_level||0)===(b.api_level||0)&&(a.api_alv||0)===(b.api_alv||0)?0:1;
  };
  const fits=(item,ship,k)=>{try{return canEquip(store,ship.id,item.id,k)&&
    (!item.sourceShipId||item.sourceShipId===ship.id||acceptsOtherSlot(store,ship.id,item.id,k));}catch(_){return false;}};
  const strength=item=>STATS.reduce((n,key)=>n+Math.max(0,Number(item?.master?.[key])||0),0);
  const candidates=[];
  for(const [index,ship] of scheme.ships.entries())for(const k of [...ship.slots.keys(),'ex']){
    const id=k==='ex'?ship.ex:ship.slots[k],old=byId.get(id),oldCost=old&&cost(old);
    if(!old||!TYPES.has(type(old))||held.get(ship.id)?.[k])continue;
    const choices=inventory.filter(item=>!used.has(item.id)&&type(item)===type(old)&&
      (!reserveRares||Number(item.master.api_rare||0)<=Number(old.master.api_rare||0))&&cost(item)<oldCost&&fits(item,ship,k))
      .sort((a,b)=>cost(a)-cost(b)||strength(b)-strength(a)||Number(!!a.sourceShipId&&!selected.has(a.sourceShipId))-Number(!!b.sourceShipId&&!selected.has(b.sourceShipId))||a.id-b.id);
    // Limit duplicate effects and preserve stock for the second slot.
    const groups=new Map();for(const item of choices){const instance=store.info.equips[item.id],key=[instance.api_slotitem_id,instance.api_level||0,instance.api_alv||0].join(':');
      if(!groups.has(key))groups.set(key,[]);if(groups.get(key).length<2)groups.get(key).push(item);}
    const shortlist=[...groups.values()].slice(0,6).flat();
    const empty=ship.slots.findIndex((id,j)=>id<=0&&!held.get(ship.id)?.[j]&&ship.slots.slice(0,j).every(value=>value>0));
    const add=(first,second)=>{
      if(second&&(!fits(second,ship,empty)||first.id===second.id))return;
      const newCost=cost(first)+(second?cost(second):0),delta=newCost-oldCost;
      const newChanges=change(ship,k,first.id)+(second?change(ship,empty,second.id):0),oldChanges=change(ship,k,id);
      // One extra operation is acceptable only when scarcity improves enough;
      // never increase borrow count to win on a synthetic rarity score.
      const borrowed=item=>Number(!!item.sourceShipId&&!selected.has(item.sourceShipId));
      if(delta+Math.max(0,newChanges-oldChanges)*2>=-0.01||borrowed(first)+(second?borrowed(second):0)>borrowed(old))return;
      const deficit=STATS.reduce((n,key)=>n+Math.max(0,(Number(old.master[key])||0)-(Number(first.master[key])||0)-(second?Number(second.master[key])||0:0)),0);
      candidates.push({index,k,empty,first:first.id,second:second?.id,rank:delta+Math.max(0,newChanges-oldChanges)*2+deficit*2});
    };
    for(const first of shortlist){add(first);if(empty>=0)for(const second of shortlist)if(second.id!==first.id)add(first,second);}
  }
  candidates.sort((a,b)=>a.rank-b.rank);
  const seen=new Set();return candidates.filter(row=>{const key=[row.index,row.k,row.empty,row.first,row.second].join(':');if(seen.has(key))return false;seen.add(key);return true;}).slice(0,limit).map(row=>{
    const copy={...scheme,ships:scheme.ships.map(ship=>({...ship,slots:ship.slots.slice()}))},target=copy.ships[row.index];
    if(row.k==='ex')target.ex=row.first;else target.slots[row.k]=row.first;
    if(row.second)target.slots[row.empty]=row.second;
    return {scheme:copy,rank:row.rank};
  });
}
module.exports={variants};
