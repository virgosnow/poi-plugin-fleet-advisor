'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {airPower}=require('../../domain/fleet/fleet_metrics');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');

// Each carrier keeps one strike squadron. Also try water
// fighters in the battleship/cruiser's spare slots, keeping guns and scouts.
function carrierCoverLoadouts(store,scheme,inventory,heldSlots=[]){
  const ships=scheme.ships.map(entry=>({...entry,slots:entry.slots.slice()}));
  const held=new Map(heldSlots.filter(Boolean).map(h=>[h.id,h.keep||{}]));
  const type=id=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]);
  const fighters=[6,56],attackers=[7,8,57],deck=[],support=[];
  let carriers=0;
  for(const entry of ships){
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
    const slots=entry.slots.map((id,k)=>({entry,ship,master,k,id,size:Number(master.api_maxeq?.[k])||0,
      locked:!!held.get(entry.id)?.[k]})).sort((a,b)=>b.size-a.size||a.k-b.k);
    if([7,11,18].includes(master.api_stype)){
      carriers++;
      const flightSlots=slots.filter(p=>p.size>0);
      if(flightSlots.length<3)return [];
      const strike=flightSlots.find(p=>p.locked&&attackers.includes(type(p.id)))||flightSlots.find(p=>!p.locked);
      if(!strike)return [];
      for(const p of flightSlots){
        const roles=p===strike?attackers:fighters;
        if(p.locked&&!roles.includes(type(p.id)))return [];
        if(!p.locked)deck.push({...p,roles});
      }
    }else if([6,8,9,10].includes(master.api_stype)){
      support.push(...slots.filter(p=>!p.locked&&p.size>0&&(p.id<=0||[12,13,19,45].includes(type(p.id)))));
    }
  }
  if(carriers<1||carriers>2)return [];
  const used=new Set(ships.flatMap(s=>[...s.slots,s.ex]).filter(id=>id>0));
  for(const p of deck)used.delete(p.id);
  function fit(p,roles){
    let best=null,bestScore=-Infinity;
    for(const item of inventory){
      if(!roles.includes(Number(item.master.api_type[2]))||used.has(item.id)||
        !canEquip(store,p.entry.id,item.id,p.k)||
        item.sourceShipId&&item.sourceShipId!==p.entry.id&&!acceptsOtherSlot(store,p.entry.id,item.id,p.k))continue;
      let score;
      if(roles===attackers){
        // With a single attack slot, try the torpedo-bomber layout first.
        const torpedo=[8,57].includes(Number(item.master.api_type[2]));
        score=(torpedo?1000:0)+(item.master.api_raig||0)+(item.master.api_baku||0);
      }else{
        const after={slots:p.entry.slots.map((_,k)=>k===p.k?item.id:-1)};
        const power=airPower(store,[{id:p.entry.id,ship:p.ship,master:p.master,before:{slots:p.ship.api_slot},after}]);
        if(power.status!=='range')continue;
        score=power.min;
      }
      if(score>bestScore||score===bestScore&&item.id===p.id){best=item;bestScore=score;}
    }
    if(!best)return false;
    p.entry.slots[p.k]=best.id;used.add(best.id);return true;
  }
  deck.sort((a,b)=>Number(b.roles===attackers)-Number(a.roles===attackers)||b.size-a.size);
  for(const p of deck)if(!fit(p,p.roles))return [];
  const result=[{...scheme,ships:ships.map(s=>({...s,slots:s.slots.slice()}))}];
  let changed=false;
  for(const p of support.sort((a,b)=>b.size-a.size)){
    used.delete(p.id);
    if(fit(p,[45]))changed||=p.entry.slots[p.k]!==p.id;
    else if(p.id>0)used.add(p.id);
  }
  if(changed)result.push({...scheme,ships});
  return result;
}
module.exports={carrierCoverLoadouts};
