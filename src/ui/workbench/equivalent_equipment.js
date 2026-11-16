'use strict';

// Only the interactive workbench opts into equivalence. Explicit instance IDs
// in external schemes and retained slots remain exact. Never change the set of
// effects (master, improvement and proficiency), or reuse an instance.
function equivalentEquipmentScheme(store,slots,fleet,{landBase}={}){
  const rows=(slots||[]).filter(Boolean);
  const scheme={fleet,ships:rows.map(({id,slots:items,ex})=>({id,slots:[...items],ex}))};
  const items=store?.info?.equips,ships=store?.info?.ships;
  if(!items||!ships)return scheme;
  const key=id=>{
    const item=items[id],master=item?.api_slotitem_id;
    const star=item?.api_level??0,alv=item?.api_alv??0;
    if(!Number.isSafeInteger(master)||master<=0||!Number.isInteger(star)||star<0||star>10||!Number.isInteger(alv)||alv<0||alv>7)return null;
    return `${master}:${star}:${alv}`;
  };
  const baseIds=new Set((landBase?.bases||[]).flatMap(base=>(base.slots||[]).map(slot=>slot.itemId)).filter(id=>Number.isSafeInteger(id)&&id>0));
  const groups=new Map(),seen=new Set();
  for(let i=0;i<rows.length;i++){
    const row=rows[i],ship=ships[row.id];
    if(!ship||!Array.isArray(ship.api_slot))return scheme;
    const target=scheme.ships[i];
    for(const pos of [...target.slots.map((_,j)=>j),'ex']){
      const wanted=pos==='ex'?target.ex:target.slots[pos];
      if(!Number.isSafeInteger(wanted)||wanted<=0)continue;
      if(seen.has(wanted))return scheme;seen.add(wanted);
      const identity=key(wanted);if(!identity)continue;
      const current=pos==='ex'?ship.api_slot_ex:ship.api_slot[pos];
      const entry={target,pos,wanted,current,locked:!!row.keep?.[String(pos)]};
      if(!groups.has(identity))groups.set(identity,[]);groups.get(identity).push(entry);
    }
  }
  for(const group of groups.values()){
    const used=new Set(group.filter(entry=>entry.locked).map(entry=>entry.wanted));
    const retained=new Map();
    for(const entry of group){
      if(entry.locked||!Number.isSafeInteger(entry.current)||entry.current<=0||baseIds.has(entry.current)||
        used.has(entry.current)||key(entry.current)!==key(entry.wanted))continue;
      used.add(entry.current);retained.set(entry,entry.current);
    }
    const available=group.map(entry=>entry.wanted).filter(id=>!used.has(id));
    for(const entry of group){
      if(entry.locked)continue;
      const id=retained.get(entry)??available.shift();
      if(!Number.isSafeInteger(id))return {fleet,ships:rows.map(({id,slots:items,ex})=>({id,slots:[...items],ex}))};
      if(entry.pos==='ex')entry.target.ex=id;else entry.target.slots[entry.pos]=id;
    }
  }
  return scheme;
}
module.exports={equivalentEquipmentScheme};
