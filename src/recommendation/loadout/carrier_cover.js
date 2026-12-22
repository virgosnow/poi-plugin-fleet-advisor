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
// Refine an already fitted fleet, rather than rebuilding every deck for maximum
// cover. The caller compares actual route losses, scouting gates and combat.
function balancedCoverLoadouts(store,scheme,inventory,heldSlots=[]){
  const {jetCutInAllowed,SMALL_CARRIER_SLOT}=require('./carrier_policy');
  const stock=new Map(inventory.map(item=>[item.id,item])),reserved=new Set();
  const holds=new Map(heldSlots.filter(Boolean).map(h=>[h.id,h.keep||{}]));
  // Manual refits remove already validated holds from the allocatable stock.
  // Read their roles from the fitted instances, never add them back to the pool.
  const gear=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const type=id=>Number(gear(id)?.api_type?.[2]);
  const scout=id=>Number(gear(id)?.api_saku||0);
  const strike=id=>[7,8,57].includes(type(id));
  const fighters=inventory.filter(item=>[6,56].includes(Number(item.master?.api_type?.[2])));
  if(!fighters.length)return [];
  function legal(entry,k,id){
    const item=stock.get(id);
    if(!item&&!holds.get(entry.id)?.[k])return false;
    try{return canEquip(store,entry.id,id,k)&&
      (!item?.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,id,k));}
    catch(_){return false;}
  }
  const decks=[];
  for(const [index,entry] of scheme.ships.entries()){
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
    for(const [k,id] of [...entry.slots.entries(),['ex',entry.ex??ship.api_slot_ex]]){
      if(!(id>0))continue;
      if(reserved.has(id)||!legal(entry,k,id))return [];
      reserved.add(id);
    }
    if(![7,11,18].includes(Number(master.api_stype)))continue;
    const size=k=>Number(master.api_maxeq?.[k]??ship.api_onslot?.[k]);
    const flight=entry.slots.map((_,k)=>k).filter(k=>size(k)>0);
    const movable=flight.filter(k=>!holds.get(entry.id)?.[k]);
    if(!movable.length||!flight.some(k=>strike(entry.slots[k])))continue;
    // Cache the actual proficiency/improvement contribution at each destination.
    const scores=new Map();
    function power(k,id){
      if(!(id>0))return 0;
      const key=k+':'+id;
      if(!scores.has(key)){
        const after={slots:entry.slots.map((_,i)=>i===k?id:-1)};
        const air=airPower(store,[{id:entry.id,ship,master,before:{slots:ship.api_slot},after}]);
        scores.set(key,air.status==='range'?air.min:NaN);
      }
      return scores.get(key);
    }
    const choices=new Map(movable.map(k=>[k,fighters.map(item=>item.id).filter(id=>legal(entry,k,id)&&power(k,id)>0)
      .sort((a,b)=>power(k,b)-power(k,a)||scout(b)-scout(a)||a-b)]));
    decks.push({index,size,flight,movable,power,choices});
  }
  const results=[];
  // First preserve B+A on each deck. Try a scouting-safe version too, then
  // permit up to two decks to trade a low-search attack slot for extra cover.
  for(const mode of ['balanced','scout','extra']){
    const ships=scheme.ships.map(entry=>({...entry,slots:entry.slots.slice()})),used=new Set(reserved);
    let trades=0;
    // Each step settles one fighter destination. A swap releases the smaller
    // slot for another improvement but never releases the fighter to a sister.
    const settled=new Set();
    while(true){
      let best=null;
      for(const {index,size,flight,movable,power,choices} of decks){
        const entry=ships[index],slots=entry.slots;
        const pair=list=>[7,8].every(t=>flight.some(k=>type(list[k])===t));
        const large=list=>flight.some(k=>strike(list[k])&&size(k)>SMALL_CARRIER_SLOT);
        for(const k of movable){
          const old=slots[k];
          if(settled.has(old)||old>0&&![1,2,3,4,6,7,8,9,35,56,57,94].includes(type(old)))continue;
          // Keep a first-slot strike in the conservative alternative. The
          // other modes can move it if the deck has no better way to gain air.
          if(mode==='scout'&&k===0&&strike(old))continue;
          if(old<=0&&slots.slice(0,k).some(id=>id<=0))continue;
          const tried=new Set();
          for(const id of choices.get(k)){
            const from=slots.indexOf(id);
            if(used.has(id)){
              if(!movable.includes(from)||settled.has(id)||size(from)>=size(k)||old<=0||!legal(entry,from,old))continue;
              if(strike(old)&&size(from)<=SMALL_CARRIER_SLOT)continue;
            }else{
              // Leave scouts aboard. For the LoS fallback also avoid dropping
              // scouting stats from strike aircraft and utility equipment.
              if([9,94].includes(type(old))||mode!=='balanced'&&scout(old)>0&&
                (type(old)===8||scout(id)<scout(old)))continue;
              if(tried.has(type(id)))continue;
              tried.add(type(id)); // strongest available copy of each fighter role
            }
            const gain=power(k,id)-power(k,old)+(from<0?0:power(from,old)-power(from,id));
            if(!(gain>0))continue;
            const next=slots.slice();next[k]=id;if(from>=0)next[from]=old;
            const trade=pair(slots)&&!pair(next);
            if(trade&&(mode!=='extra'||trades>=2)||!flight.some(i=>strike(next[i]))||large(slots)&&!large(next))continue;
            if(!jetCutInAllowed(store,{ships:[{...entry,slots:next}]},heldSlots))continue;
            const loss=from<0?scout(old)-scout(id):0;
            const strikesLost=Number(from<0&&strike(old));
            if(!best||trade<best.trade||trade===best.trade&&(gain>best.gain||gain===best.gain&&
              (loss<best.loss||loss===best.loss&&strikesLost<best.strikesLost)))
              best={entry,next,id,old,from,trade,gain,loss,strikesLost};
          }
        }
      }
      if(!best)break;
      best.entry.slots=best.next;
      if(best.from<0)used.delete(best.old);
      used.add(best.id);settled.add(best.id);
      if(best.trade)trades++;
    }
    if(settled.size&&!results.some(result=>result.ships.every((s,i)=>s.slots.every((id,k)=>id===ships[i].slots[k]))))
      results.push({...scheme,ships});
  }
  return results;
}
module.exports={carrierCoverLoadouts,balancedCoverLoadouts};
