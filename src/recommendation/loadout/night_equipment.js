'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {surfaceModes}=require('../../domain/combat/night_cutin');
const {targetFor,preferImproved}=require('./combat_value');
const mainGun=type=>[1,2,3,38].includes(type);
const gun=type=>mainGun(type)||type===4;
const slotsOf=(store,entry)=>entry.slots||(store.info.ships[entry.id].api_slot||[])
  .slice(0,store.const.$ships[store.info.ships[entry.id].api_ship_id].api_slot_num);
const masterOf=(store,id)=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
const typeOf=(store,id)=>Number(masterOf(store,id)?.api_type?.[2]);
const nightRecon=master=>Number(master?.api_type?.[2])===10&&Number(master.api_type[3])===50;
const nightZuiun=master=>Number(master?.api_type?.[2])===11&&/夜間瑞雲/.test(master.api_name||'');
function gunCount(store,entry){
  const ex=entry.ex??store.info.ships[entry.id].api_slot_ex;
  return slotsOf(store,entry).filter(id=>gun(typeOf(store,id))).length+Number(gun(typeOf(store,ex)));
}
function doubleAttack(store,entry){
  return surfaceModes(targetFor(store,entry)).some(mode=>mode.id==='doubleAttack');
}
function nightReadiness(store,scheme){
  let recon=0,unfilledRecon=0,flares=0,flareCarriers=0,lookouts=0,zuiun=0,zuiunEquipped=0,searchlights=0;
  for(const entry of scheme.ships){
    const ship=store.info.ships[entry.id],sm=ownedShipMaster(store,ship);
    for(const [slot,id] of slotsOf(store,entry).entries()){
      const master=masterOf(store,id),count=Number(ship.api_onslot?.[slot]||0);
      if(nightRecon(master)){
        if(count>0)recon++;
        else if(Number(sm.api_maxeq?.[slot]||0)>0)unfilledRecon++;
      }
      if(nightZuiun(master)){
        zuiunEquipped++;
        const mainGuns=[...slotsOf(store,entry),entry.ex??ship.api_slot_ex]
          .filter(id=>mainGun(typeOf(store,id))).length;
        if(count>0&&[3,4,6,10,16].includes(Number(sm.api_stype))&&mainGuns>=2)zuiun++;
      }
    }
    const equipment=[...slotsOf(store,entry),entry.ex??ship.api_slot_ex];
    if(equipment.some(id=>typeOf(store,id)===33))flareCarriers++;
    for(const id of equipment){
      const type=typeOf(store,id);
      if(type===33)flares++;
      if(type===39)lookouts++;
      if([29,42].includes(type))searchlights++;
    }
  }
  const warnings=[];
  if(!recon)warnings.push(unfilledRecon?'夜侦槽内尚无飞机，补给并回读后才能确认可发动。':
    '未配到有飞机的夜侦；请检查可用夜侦及可搭载槽位。');
  if(!flares&&!zuiun)warnings.push('未配到照明弹或可发动的夜间瑞云，夜战辅助装备不足。');
  if(flares&&zuiunEquipped)warnings.push('照明弹与夜间瑞云并用可能降低夜间瑞云特殊攻击发动率。');
  if(searchlights)warnings.push('探照灯会增加携带舰在道中夜战中的被攻击风险，请人工确认。');
  return {recon,unfilledRecon,flares,flareCarriers,lookouts,zuiun,zuiunEquipped,searchlights,
    doubleAttackShips:scheme.ships.filter(entry=>doubleAttack(store,entry)).length,
    supportTier:Number(recon>0)+Number(flares>0||zuiun>0),warnings};
}
// Plan only owned, available equipment. Preserve fighters, ASW/installation
// gear and valid night doubles; final routing/air checks decide whether utility-slot
// replacements remain viable. Searchlights are deliberately never auto-fitted.
function nightLoadout(store,scheme,inventory,{normalizeGuns=false,nightBattles=1,heldSlots=[]}={}){
  const held=new Map(heldSlots.filter(Boolean).map(s=>[s.id,s.keep||{}]));
  const entries=scheme.ships.map(entry=>({...entry,slots:slotsOf(store,entry).slice()}));
  const selected=new Set(entries.map(e=>e.id));
  const used=new Set(entries.flatMap(e=>[...e.slots,e.ex??store.info.ships[e.id].api_slot_ex])
    .filter(id=>id>0));
  let changed=false;
  const replace=(entry,slot,id)=>{
    if(held.get(entry.id)?.[slot])return;
    const old=slot==='ex'?entry.ex??store.info.ships[entry.id].api_slot_ex:entry.slots[slot];
    if(old===id)return;
    if(old>0)used.delete(old);
    if(slot==='ex')entry.ex=id;else entry.slots[slot]=id;
    if(id>0)used.add(id);changed=true;
  };
  const allowed=(entry,item,slot)=>{
    if(used.has(item.id))return false;
    try{return canEquip(store,entry.id,item.id,slot)&&
      (!item.sourceShipId||selected.has(item.sourceShipId)||
        acceptsOtherSlot(store,entry.id,item.id,slot));}catch(_){return false;}
  };
  const expendable=(entry,slot)=>{
    if(held.get(entry.id)?.[slot])return false;
    const id=entry.slots[slot],master=masterOf(store,id),type=typeOf(store,id);
    return id<=0||[12,13,21,24,25,30,34,35,36,37,54,93].includes(type)||
      type===10&&!nightRecon(master);
  };
  if(normalizeGuns)for(const entry of entries){
    const ship=store.info.ships[entry.id],stype=Number(store.const.$ships[ship.api_ship_id].api_stype);
    if(![2,3,4,5,6,8,9,10].includes(stype))continue;
    const slots=[...entry.slots,entry.ex??ship.api_slot_ex].map((id,k)=>({
      slot:k===entry.slots.length?'ex':k,type:typeOf(store,id)}));
    for(const {slot,type} of slots)if([29,42].includes(type))replace(entry,slot,-1);
    if(doubleAttack(store,entry))continue;
    const torpedoes=slots.filter(p=>[5,32].includes(p.type));
    // A held torpedo prevents a main-gun double. Don't dismantle its CI or
    // spend utility slots trying to complete an impossible pair.
    if(torpedoes.some(p=>held.get(entry.id)?.[p.slot]))continue;
    for(const {slot} of torpedoes)replace(entry,slot,-1);
    // Resolve excess guns only when they cause a cut-in. Prefer the original
    // two normal mains, but a held secondary takes precedence over either.
    const removable=slots.filter(p=>gun(p.type)&&!held.get(entry.id)?.[p.slot]).reverse()
      .sort((a,b)=>Number(mainGun(a.type))-Number(mainGun(b.type)));
    for(const {slot} of removable){
      if(gunCount(store,entry)<=2||doubleAttack(store,entry))break;
      replace(entry,slot,-1);
    }
    if(gunCount(store,entry)>=2)continue;
    const weapons=inventory.filter(item=>[1,2,3].includes(Number(item.master.api_type[2])))
      .sort((a,b)=>Number(b.master.api_houg||0)-Number(a.master.api_houg||0)||preferImproved(store,a,b));
    while(gunCount(store,entry)<2){
      let fitted=false;
      const positions=entry.slots.map((id,slot)=>({id,slot}))
        .filter(p=>expendable(entry,p.slot)).sort((a,b)=>Number(a.id>0)-Number(b.id>0));
      for(const p of positions){
        const item=weapons.find(item=>allowed(entry,item,p.slot));if(!item)continue;
        replace(entry,p.slot,item.id);fitted=true;break;
      }
      if(!fitted)break;
    }
  }
  const fittedScheme=()=>({fleet:scheme.fleet,ships:entries});
  const fitOne=(predicate,aircraft=false,eligible=()=>true)=>{
    const choices=inventory.filter(item=>predicate(item.master)).sort((a,b)=>
      Number(b.master.api_houm||0)-Number(a.master.api_houm||0)||
      Number(b.master.api_saku||0)-Number(a.master.api_saku||0)||preferImproved(store,a,b));
    const positions=entries.flatMap(entry=>entry.slots.map((id,slot)=>({entry,id,slot})))
      .filter(p=>expendable(p.entry,p.slot))
      .filter(p=>eligible(p.entry,p.slot))
      .filter(p=>!aircraft||Number(store.info.ships[p.entry.id].api_onslot?.[p.slot]||0)>0)
      .sort((a,b)=>Number(a.id>0)-Number(b.id>0)||
        Number(nightRecon(masterOf(store,b.id)))-Number(nightRecon(masterOf(store,a.id))));
    for(const p of positions){
      const item=choices.find(item=>allowed(p.entry,item,p.slot));if(!item)continue;
      replace(p.entry,p.slot,item.id);return true;
    }
  };
  if(!nightReadiness(store,fittedScheme()).recon)fitOne(nightRecon,true);
  const readiness=nightReadiness(store,fittedScheme());
  if(!readiness.zuiunEquipped){
    // One activation check per carrier, not per item. The second flare is
    // optional insurance for repeated night fights and only uses an empty slot.
    const wanted=nightBattles>=2?2:1;
    while(nightReadiness(store,fittedScheme()).flareCarriers<wanted){
      const extra=nightReadiness(store,fittedScheme()).flareCarriers>0;
      const fitted=fitOne(master=>Number(master.api_type[2])===33,false,(entry,slot)=>
        ![...entry.slots,entry.ex??store.info.ships[entry.id].api_slot_ex].some(id=>typeOf(store,id)===33)&&
        (!extra||entry.slots[slot]<=0));
      if(!fitted)break;
    }
  }
  // A lookout belongs in an unlocked expansion slot; keep already equipped
  // expansion gear and never sacrifice a main slot needed for air/LoS.
  for(const entry of entries){
    const ex=entry.ex??store.info.ships[entry.id].api_slot_ex;
    if(ex!==-1||held.get(entry.id)?.ex)continue;
    const choices=inventory.filter(item=>Number(item.master.api_type[2])===39)
      .sort((a,b)=>Number(b.master.api_houm||0)-Number(a.master.api_houm||0)||preferImproved(store,a,b));
    const item=choices.find(item=>allowed(entry,item,'ex'));
    if(item)replace(entry,'ex',item.id);
  }
  return changed?fittedScheme():null;
}

function bossPursuit(profile,destination){
  return !!profile?.mapPreview?.nodes?.some(n=>n.boss&&n.kind==='battle'&&
    (destination?n.id===destination:profile.targetNodes?.includes(n.id)));
}
// Compare one legal outfit per combination on the actual winner. The
// high-armor pass can separately price giving up one opening torpedo.
function nightSupportFits(store,base,inventory,heldSlots,validate,destination,{exchange=false}={}){
  const battles=base.profile?.counts?.night?.maximum||0;
  // Pursuit is optional. Do not count it as another mandatory night node
  // or request two flares for a route with one night encounter.
  const pursuit=!battles&&bossPursuit(base.profile,destination);
  if(!battles&&!pursuit||exchange&&!pursuit)return [];
  if(exchange&&base.scheme.ships.filter(h=>h.slots.some(id=>typeOf(store,id)===22)).length<2)return [];
  const initial=nightReadiness(store,base.scheme);
  const limit=initial.zuiunEquipped?0:battles>=2?2:1;
  if(initial.recon&&initial.flareCarriers>=limit&&(!pursuit||initial.searchlights))return [];
  const held=new Map((heldSlots||[]).filter(Boolean).map(h=>[h.id,h.keep||{}]));
  const used=new Set(base.scheme.ships.flatMap(h=>[...h.slots,h.ex??store.info.ships[h.id].api_slot_ex]));
  const stock=inventory.filter(item=>!used.has(item.id));
  const scouts=stock.filter(item=>nightRecon(item.master)).sort((a,b)=>
    (b.master.api_houm||0)-(a.master.api_houm||0)||(b.master.api_saku||0)-(a.master.api_saku||0)||preferImproved(store,a,b));
  const flares=stock.filter(item=>Number(item.master.api_type[2])===33)
    .sort((a,b)=>Number(!!a.sourceShipId)-Number(!!b.sourceShipId)||preferImproved(store,a,b));
  const fits=[];
  function add(scheme,scout,name,lights){
    const pool=lights||(scout?scouts:flares.filter(item=>!scheme.ships.some(h=>h.slots.includes(item.id))));
    if(!pool.length)return null;
    const positions=[];
    for(const ship of scheme.ships){
      const owned=store.info.ships[ship.id],gear=[...ship.slots,ship.ex??owned.api_slot_ex];
      if(!scout&&!lights&&gear.some(id=>typeOf(store,id)===33))continue;
      for(const [slot,id] of ship.slots.entries()){
        if(held.get(ship.id)?.[slot]||scout&&!(owned.api_onslot?.[slot]>0))continue;
        const type=typeOf(store,id),master=masterOf(store,id);
        // Prefer empty slots, ordinary scouts and redundant lookouts. Keep
        // CI loadouts intact and leave radar/AA and LoS checks to validation.
        let priority;
        if(exchange){
          if(type!==22)continue;
          priority=Number(master.api_raig||0);
        }else if(id<=0)priority=0;
        else if(scout&&type===10&&!nightRecon(master))priority=1;
        else if(type===39&&doubleAttack(store,ship))priority=gear.some(other=>other!==id&&typeOf(store,other)===39)?1:2;
        else if([12,13].includes(type)&&doubleAttack(store,ship))priority=3;
        else continue;
        positions.push({ship,slot,priority,los:master?.api_saku||0});
      }
    }
    positions.sort((a,b)=>a.priority-b.priority||a.los-b.los);
    for(const {ship,slot} of positions){
      const item=pool.find(e=>{
        try{return canEquip(store,ship.id,e.id,slot)&&
          (!e.sourceShipId||e.sourceShipId===ship.id||acceptsOtherSlot(store,ship.id,e.id,slot));}
        catch(_){return false;}
      });
      if(!item)continue;
      const slots=ship.slots.slice();slots[slot]=item.id;
      const next={...scheme,ships:scheme.ships.map(h=>h===ship?{...h,slots}:h)};
      const row=validate(next);
      if(!row)continue;
      fits.push({name,row});
      return next;
    }
    return null;
  }
  const recon=initial.recon?null:add(base.scheme,true,'night-recon');
  if(pursuit){
    if(initial.flareCarriers<limit)add(base.scheme,false,'night-flare-1');
    if(!initial.searchlights)add(base.scheme,false,'night-light',stock.filter(e=>[29,42].includes(e.master.api_type[2]))
      .sort((a,b)=>preferImproved(store,a,b)));
    return fits;
  }
  for(const start of [base.scheme,recon]){
    let scheme=start;
    for(let n=initial.flareCarriers+1;scheme&&n<=limit;n++)
      scheme=add(scheme,false,(start===recon?'night-recon':'night')+'-flare-'+n);
  }
  return fits;
}
module.exports={nightLoadout,nightReadiness,nightSupportFits,bossPursuit,doubleAttack,gunCount,gun};
