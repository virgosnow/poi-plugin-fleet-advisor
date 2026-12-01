'use strict';
// Bounded complete surface fits to compare against water-fighter-heavy ships.
// The caller validates air, routing, battle value, stock and manual holds.
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const type=item=>Number(item?.master?.api_type?.[2]);
function surfaceAirTradeoffs(store,scheme,inventory,heldSlots=[]){
  const held=new Map(heldSlots.filter(Boolean).map(row=>[row.id,row.keep||{}])),out=[];
  for(const entry of scheme.ships){
    const ship=store.info.ships[entry.id],master=store.const.$ships[ship?.api_ship_id];
    if(![3,4,5,6,16,21].includes(Number(master?.api_stype))||entry.slots.length<3)continue;
    if(!entry.slots.some(id=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2])===45))continue;
    const keep=held.get(entry.id)||{},reserved=new Set(scheme.ships.filter(row=>row.id!==entry.id)
      .flatMap(row=>row.slots.concat(row.ex)).concat(entry.ex).filter(id=>id>0));
    const start={...entry,slots:entry.slots.map((id,k)=>keep[k]?id:-1)};
    for(const id of start.slots)if(id>0)reserved.add(id);
    const legal=(item,slot,used)=>!used.has(item.id)&&canEquip(store,entry.id,item.id,slot)&&
      (!item.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,item.id,slot));
    const rank=item=>Number(item.master.api_houg||0)*3+Number(item.master.api_houm||0)*2+Number(item.master.api_raig||0);
    const guns=inventory.filter(item=>[1,2,3,38].includes(type(item))).sort((a,b)=>rank(b)-rank(a)||a.id-b.id);
    const recon=inventory.filter(item=>[10,11].includes(type(item))).sort((a,b)=>Number(b.master.api_saku||0)-Number(a.master.api_saku||0)||a.id-b.id);
    const torps=inventory.filter(item=>type(item)===22&&/甲標的/.test(item.master.api_name||''))
      .sort((a,b)=>Number(b.master.api_raig||0)-Number(a.master.api_raig||0)||a.id-b.id);
    for(const useTorpedo of [true,false]){
      const trial={...start,slots:start.slots.slice()},used=new Set(reserved);
      const assign=(items,slots)=>{for(const slot of slots)for(const item of items){
        try{if(trial.slots[slot]<=0&&legal(item,slot,used)){trial.slots[slot]=item.id;used.add(item.id);return true;}}catch(_){/* unavailable */}
      }return false;};
      const positions=()=>trial.slots.map((id,k)=>id<=0&&!keep[k]?k:-1).filter(k=>k>=0);
      const has=types=>trial.slots.some(id=>types.includes(Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2])));
      if(!has([10,11]))assign(recon,positions().filter(k=>Number(master.api_maxeq?.[k]||0)>0)
        .sort((a,b)=>Number(master.api_maxeq[b])-Number(master.api_maxeq[a])));
      if(useTorpedo&&!has([22]))assign(torps,positions().slice().reverse());
      while(trial.slots.filter(id=>[1,2,3,38].includes(Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]))).length<2)
        if(!assign(guns,positions()))break;
      if(trial.slots.filter(id=>[1,2,3,38].includes(Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]))).length<2||!has([10,11]))continue;
      if(useTorpedo&&!has([22]))continue;
      if(trial.slots.some((id,k)=>id<=0&&trial.slots.slice(k+1).some(value=>value>0)))continue;
      out.push({...scheme,ships:scheme.ships.map(row=>row.id===entry.id?trial:row)});
    }
  }
  return out;
}
module.exports={surfaceAirTradeoffs};
