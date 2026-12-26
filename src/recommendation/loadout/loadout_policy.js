'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {orderCarrierUtility,orderAircraftSlots}=require('../../domain/fleet/equipment_order');
const {snapshotMemo}=require('../../domain/fleet/equipment_planner');
const {openingASW}=require('../../domain/combat/opening_asw');
const {aswMode}=require('../../domain/combat/asw_capability');
const {hasSpottingGuns}=require('../../domain/combat/day_spotting');
const {smallCarrierSlot,carrierUtility}=require('./carrier_policy');
const {unverifiedRelocation}=require('../../domain/fleet/airbase_relocation');
const combatValue=require('./combat_value');
const {gun,gunCount,doubleAttack}=require('./night_equipment');
const type=m=>Number(m?.api_type?.[2]);
const master=(store,id)=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
const oneOneIrrelevant=new Set([14,15,17,18,19,24,30,37,40,42,43,44,46,54,93]);
const attackValue=m=>Number(m?.api_houg||0)*3+Number(m?.api_houm||0)*2+Number(m?.api_raig||0);
// Initial gun selection can precede the radar or other companion. Revisit only
// equipment with a documented combination bonus once the outfit is complete.
const synergyGunIds=new Set([...require('../../../data/combat_bonuses.json').rules,...require('../../../data/asw_bonuses.json').rules]
  .filter(r=>r.requiresSR||r.requiresAR||r.requiresAccR||r.requiresId||r.requiresId2||r.requiresType)
  .flatMap(r=>r.ids||[]));

function selectedCombatNodes(profile,store){
  return store?snapshotMemo(store,'loadout.combatNodes',profile,()=>readCombatNodes(profile)):readCombatNodes(profile);
}
function readCombatNodes(profile){
  const paths=profile?.routePaths?.length?profile.routePaths.map(path=>path.nodes):profile?.examples||[];
  const selected=paths.length?new Set(paths.flat()):null;
  return (profile?.mapPreview?.nodes||[]).filter(node=>!selected||selected.has(node.id));
}
function submarineObjective(profile,store){
  return selectedCombatNodes(profile,store).some(node=>profile.targetNodes?.includes(node.id)&&
    (node.kind==='asw'||node.submarineFlagship===true));
}
// A surface-boss route needs an escort, not six dedicated ASW attackers.
// Pure ASW routes and submarine objectives keep their full-fleet weighting.
function aswEscortLimit(profile,store){
  if(submarineObjective(profile,store))return Infinity;
  const nodes=selectedCombatNodes(profile,store);
  const pureAsw=(profile?.counts?.asw?.maximum||0)>0||nodes.some(node=>node.kind==='asw');
  const mixed=nodes.reduce((max,node)=>node.kind!=='battle'?max:Math.max(max,
    Math.min(profile?.targetNodes?.includes(node.id)?6:2,node.submarines?.maximum||0)),0);
  if(!pureAsw&&!mixed)return 0;
  const surface=profile?.counts?.surface?.maximum||profile?.counts?.air?.maximum||
    nodes.some(node=>['battle','nightBattle','aerialCombat','aerialRaid'].includes(node.kind));
  return !surface?Infinity:Math.max(pureAsw?2:0,mixed);
}
// A mixed node is already a surface encounter, not an extra submarine battle.
// Its escort credit must not multiply ASW priority across a long surface route.
const aswEncounterWeight=profile=>Math.max(profile?.counts?.asw?.maximum||0,
  Math.min(1,(profile?.counts?.mixedAsw?.maximum||0)*0.25));
function coastalAswPriority(store,entries,profile){
  return profile?.area==='7-4'&&profile.targetNodes?.includes('P')&&entries.filter(entry=>
    Number(store.const.$ships[store.info.ships[entry.id]?.api_ship_id]?.api_stype)===1).length>=3;
}
function aswEscortIds(store,entries,limit,profile){
  const rows=entries.filter(entry=>{
    const sm=store.const.$ships[store.info.ships[entry.id].api_ship_id];
    return [1,2,3,4,7,21,22].includes(Number(sm?.api_stype))||limit===Infinity&&
      ([6,7,10,16,17,19,20].includes(Number(sm?.api_stype))||sm?.api_name==='加賀改二護');
  });
  if(!limit)return new Set();
  const coastal=coastalAswPriority(store,entries,profile);
  const eligible=rows.map(entry=>{
    const ship=store.info.ships[entry.id],sm=store.const.$ships[ship.api_ship_id];
    const before={slots:ship.api_slot,ex:ship.api_slot_ex};
    const reading=snapshotMemo(store,'loadoutOpeningAsw',JSON.stringify(entry),()=>
      openingASW(store,{id:entry.id,ship,master:sm,before,after:entry}));
    return {id:entry.id,coastal:coastal&&Number(sm.api_stype)===1,carrier:Number(sm.api_stype)===7,
      opening:reading.eligible===true,score:(reading.eligible?10000:0)+(reading.totalAswEstimate||0)};
  }).filter(row=>!row.carrier||limit===Infinity||row.opening);
  return new Set(eligible.sort((a,b)=>Number(b.coastal)-Number(a.coastal)||b.score-a.score||a.id-b.id)
    .slice(0,limit).map(row=>row.id));
}
// A capable carrier can add an opening attack without consuming the surface
// escort budget. Compare that allocation as an alternative, not a hard rule.
function aswEscortAlternatives(store,entries,limit,profile){
  const primary=aswEscortIds(store,entries,limit,profile),sets=[primary];
  if(!Number.isFinite(limit)||!limit||!(profile?.counts?.mixedAsw?.maximum>0))return sets;
  const carrier=entries.some(entry=>{
    const ship=store.info.ships[entry.id],master=store.const.$ships[ship.api_ship_id];
    if(Number(master?.api_stype)!==7)return false;
    const before={slots:ship.api_slot,ex:ship.api_slot_ex};
    return openingASW(store,{id:entry.id,ship,master,before,after:entry}).eligible===true;
  });
  if(!carrier)return sets;
  const surface=entries.filter(entry=>Number(store.const.$ships[store.info.ships[entry.id]?.api_ship_id]?.api_stype)!==7);
  const alternative=aswEscortIds(store,surface,limit,profile);
  if(alternative.size===primary.size&&[...alternative].some(id=>!primary.has(id)))sets.push(alternative);
  return sets;
}

function availableEquipment(store){
  // One immutable search shares the same stock/ownership catalogue across
  // batches. Allocation and held-slot decisions remain local to each fit.
  return snapshotMemo(store,'combatInventory',0,()=>buildAvailableEquipment(store));
}
function buildAvailableEquipment(store){
  const sources=new Map();
  const locked=new Set(store.planningUnavailableEquipmentIds||[]);
  for(const [shipId,ship] of Object.entries(store.info.ships))
    for(const id of [...(ship.api_slot||[]),ship.api_slot_ex])if(id>0)sources.set(id,Number(shipId));
  const assigned=new Set(store.info.fleets.slice(0,4).flatMap(f=>f.api_ship||[]).map(Number));
  const busy=new Set(store.info.fleets.filter(f=>Number(f.api_mission?.[0])!==0)
    .flatMap(f=>f.api_ship||[]));
  const airbase=new Set();
  for(const base of store.info.airbase||[])for(const slot of base.api_plane_info||[])
    if(slot?.api_slotid>0)airbase.add(Number(slot.api_slotid));
  for(const row of store.info.airbaseRelocations||[])if(row?.itemId>0)airbase.add(Number(row.itemId));
  return Object.entries(store.info.equips).filter(([id])=>{
    const itemId=Number(id),source=sources.get(itemId);
    return !locked.has(itemId)&&!airbase.has(itemId)&&!unverifiedRelocation(store,itemId,source)&&(!source||!busy.has(source));
  }).map(([id,item])=>({id:Number(id),sourceShipId:sources.get(Number(id))||null,sourceFleetShip:assigned.has(sources.get(Number(id))),
    master:store.const.$equips[item.api_slotitem_id]}))
    .filter(row=>Array.isArray(row.master?.api_type));
}

// Blank only the proposed loadout. The observed store remains intact for
// eligibility, inventory ownership and the execution diff.
function emptyLoadout(store,scheme,heldSlots=[]){
  const held=new Map(heldSlots.filter(Boolean).map(s=>[s.id,s]));
  return {fleet:scheme.fleet,ships:scheme.ships.map(entry=>{
    const ship=store.info.ships[entry.id],sm=store.const.$ships[ship.api_ship_id],lock=held.get(entry.id);
    const count=Number(sm.api_slot_num??ship.api_slotnum??ship.api_slot.length);
    return {id:entry.id,slots:Array.from({length:count},(_,k)=>lock?.keep?.[k]?lock.slots[k]:-1),
      ex:lock?.keep?.ex?lock.ex:-1};
  })};
}

function combatPools(store,inventory){
  return snapshotMemo(store,'combatPools',inventory,()=>buildCombatPools(store,inventory));
}
function buildCombatPools(store,inventory){
  const select=(types,score=attackValue)=>inventory.filter(i=>types.includes(type(i.master)))
    .sort((a,b)=>score(b.master)-score(a.master)||combatValue.preferImproved(store,a,b));
  const air=m=>Number(m.api_raig||0)+Number(m.api_baku||0)+Number(m.api_houm||0);
  const pools={guns:select([1,2,3]),torpedo:select([5,32]),opening:select([22],m=>Number(m.api_raig||0)),
    // Start with a conventional outfit. Jet alternatives are compared as
    // complete CI-capable outfits, never greedily assigned one slot at a time.
    fighter:select([6],m=>Number(m.api_tyku||0)),carrierUtility:carrierUtility(inventory).filter(i=>type(i.master)!==56),
    bomber:select([7,8,11],air),torpedoPlane:select([8],air),divePlane:select([7],air),
    recon:select([10,41],m=>Number(m.api_saku||0)),
    waterRecon:select([10],m=>Number(m.api_saku||0)),
    seaplaneBomber:select([11],m=>Number(m.api_baku||0)+Number(m.api_houm||0)*0.2),shell:select([19]),
    sonar:select([14,40],m=>Number(m.api_tais||0)),depth:select([15],m=>Number(m.api_tais||0)),
    aswAir:select([7,8,11,25,26,41],m=>Number(m.api_tais||0)).filter(i=>Number(i.master.api_tais)>0||[11,25,41].includes(type(i.master))),
    submarineRadar:select([51],m=>attackValue(m)+Number(m.api_houk||0)+Number(m.api_saku||0)),
    auxiliary:select([12,13,21,27,39],m=>attackValue(m)+Number(m.api_souk||0)+Number(m.api_houk||0)+Number(m.api_saku||0))};
  // Stable pool identities let the immutable-search cache reuse complete-outfit
  // rankings across repeated candidates. Ownership is still checked per item.
  pools.synergyGuns=new Map([1,2,3].map(t=>[t,pools.guns.filter(item=>type(item.master)===t&&synergyGunIds.has(Number(item.master.api_id)))]));
  pools.byId=new Map(inventory.map(item=>[item.id,item]));
  return pools;
}

// Complete the whole fleet together so an instance cannot be assigned twice.
// Route-specific air/LoS/engine/ground variants may replace these utility slots.
function completeCombatLoadout(store,scheme,inventory,{area,asw=false,pureAsw=false,profile,heldSlots=[],daySpotting=true,escortOpening=true}={}){
  const pool=combatPools(store,inventory),locks=new Map(heldSlots.filter(Boolean).map(s=>[s.id,s.keep||{}]));
  const entries=scheme.ships.map(s=>({...s,slots:s.slots.slice(),ex:s.ex??store.info.ships[s.id].api_slot_ex}));
  const initiallyEmpty=new Map(entries.map(e=>[e.id,e.slots.map(id=>id<=0)]));
  const airDemand=combatValue.airExposure(store,profile),losDemand=combatValue.losNeeded(store,profile,area);
  const dayFit=(daySpotting||area==='practice')&&(!profile?.counts?.surface||Math.max(0,(profile.counts.surface.maximum||0)-(profile.counts.night?.maximum||0))>0);
  const used=new Set(entries.flatMap(s=>s.slots.concat(s.ex)).filter(id=>id>0));
  const limit=profile?aswEscortLimit(profile,store):area==='1-5'?Infinity:2;
  const escorts=aswEscortIds(store,entries,asw?limit:0,profile);
  // Keep a repairable escort seed for mixed bosses. Surface fitting also
  // compares the two-gun kit; forcing it here can remove the only LoS slot
  // before the route-specific fitting stage ever sees these stronger hulls.
  const escortSeed=selectedCombatNodes(profile,store).some(node=>profile?.targetNodes?.includes(node.id)&&node.submarines?.maximum>0);
  for(const entry of entries){
    const ship=store.info.ships[entry.id],sm=ownedShipMaster(store,ship),stype=Number(sm.api_stype),keep=locks.get(entry.id)||{};
    const carrier=[7,11,18].includes(stype),sub=[13,14].includes(stype),pure=area==='1-5'||pureAsw;
    const capacity=k=>Number(sm.api_maxeq?.[k]??ship.api_onslot?.[k]??0);
    const count=types=>entry.slots.filter(id=>types.includes(type(master(store,id)))).length;
    const positions=entry.slots.map((_,k)=>k);
    const assign=(items,where=positions)=>{
      for(const k of where){
        if(keep[k]||(k==='ex'?entry.ex:entry.slots[k])>0)continue;
        const chosen=items.find(i=>{
          if(used.has(i.id))return false;
          const t=type(i.master);
          if([6,7,8,9,10,11,25,26,41,45,56,57,58].includes(t)&&(k==='ex'||capacity(k)<=0))return false;
          try{return canEquip(store,entry.id,i.id,k)&&(!i.sourceShipId||i.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,i.id,k));}catch(_){return false;}
        });
        if(chosen){if(k==='ex')entry.ex=chosen.id;else entry.slots[k]=chosen.id;used.add(chosen.id);return true;}
      }
      return false;
    };
    const opening=pool.opening.filter(i=>/甲標的/.test(i.master.api_name||''));
    if(!pure&&stype===16&&!count([11]))assign(pool.bomber.filter(i=>type(i.master)===11));
    // Some supply and landing ships can launch dive bombers.
    // Preserve a mixed-route ASW escort's sonar before using its largest
    // available aircraft slot. Eligibility and borrowing still go through
    // the same per-slot checks as every other item.
    if(!pure&&[17,22].includes(stype)){
      const airSlots=positions.slice().sort((a,b)=>capacity(b)-capacity(a)||a-b);
      if(asw&&escorts.has(entry.id)&&!count([14,40]))assign(pool.sonar,airSlots.slice().reverse());
      if(!count([7]))assign(pool.divePlane,airSlots);
    }
    // SS/SSV gain opening torpedoes at level 10. A midget submarine is
    // redundant then and does not count toward a two-torpedo night cut-in.
    if((escortOpening||entry===entries[0])&&!pure&&!(sub&&Number(ship.api_lv)>=10)&&!count([22]))assign(opening);
    if(asw&&pure&&[1,2,3,4,21,22].includes(stype)){
      if(!count([14,40]))assign(pool.sonar);
      if(pure&&!count([15]))assign(pool.depth);
    }
    if(pure&&escorts.has(entry.id)&&![1,2,3,4,21,22].includes(stype)){
      // An aviation hull needs an attack, not merely a high ASW panel. Keep
      // this seed cheap; final package fitting compares opening and power.
      const target=()=>({id:entry.id,ship,master:sm,before:{slots:ship.api_slot,ex:ship.api_slot_ex},after:entry});
      const items=()=>entry.slots.map((id,slot)=>({slot,master:master(store,id),type:type(master(store,id)),raw:Number(master(store,id)?.api_tais||0)}));
      const airSlots=positions.slice().sort((a,b)=>capacity(b)-capacity(a)||a-b);
      if(sm.api_name==='日向改二'){
        if(!openingASW(store,target()).eligible){
          if(!assign(pool.aswAir.filter(i=>[326,327].includes(Number(i.master.api_id))),airSlots)){
            while(count([25])<2&&assign(pool.aswAir.filter(i=>type(i.master)===25),airSlots)){};
          }
        }
      }
      if(!aswMode(target(),items(),1)){
        if(carrier)assign(pool.aswAir.filter(i=>[7,8].includes(type(i.master))),airSlots);
        else assign(pool.aswAir.filter(i=>type(i.master)!==26||/^熊野丸/.test(sm.api_name)),airSlots);
      }
      if(!aswMode(target(),items(),1))assign(pool.depth.filter(i=>aswMode(target(),[
        ...items(),{slot:0,id:Number(i.master.api_id),type:15,master:i.master,raw:Number(i.master.api_tais||0)}],1)));
      if(aswMode(target(),items(),1)){
        if(!count([14,40]))assign(pool.sonar);
        if(!openingASW(store,target()).eligible&&carrier)assign(pool.aswAir.filter(i=>[25,26].includes(type(i.master))),airSlots);
        while(assign([...pool.depth,...pool.sonar,...pool.aswAir])){};
      }
    }
    else if(sub){
      while(count([5,32])<2&&assign(pool.torpedo)){};
      const hasRadar=()=>count([51])>0||type(master(store,entry.ex))===51;
      // Prefer expansion radar so two-slot submarines retain both torpedoes.
      // Without an eligible expansion, only use a spare normal slot after
      // securing the pair; never replace a torpedo or a manually held item.
      if(!hasRadar())assign(pool.submarineRadar,['ex']);
      if(!hasRadar()&&count([5,32])>=2)assign(pool.submarineRadar);
      while(assign(pool.torpedo)){};
    }
    else if(carrier){
      const airSlots=positions.slice().sort((a,b)=>capacity(b)-capacity(a)||a-b);
      const large=airSlots.filter(k=>!smallCarrierSlot(ship,sm,k));
      // Small-only early carriers still need an offensive slot. Otherwise
      // reserve small slots for utility, even when air superiority is secure.
      const strikeSlots=large.length?large:airSlots.filter(k=>capacity(k)>0).slice(0,1);
      const utilitySlots=airSlots.filter(k=>!strikeSlots.includes(k)).reverse();
      if(area!=='1-1'&&entry.slots.length>1&&!count([6,56]))assign(pool.fighter,airSlots.slice().reverse());
      if(!count([8,58]))assign(pool.torpedoPlane,strikeSlots);
      if(!count([7,57]))assign(pool.divePlane,strikeSlots);
      while(assign(pool.bomber,strikeSlots)){};
      for(const k of utilitySlots)assign(pool.carrierUtility.filter(i=>type(i.master)!==9||
        !entries.some(e=>e.slots.some(id=>type(master(store,id))===9))),[k]);
    }else if(!pure){
      const target=asw&&(submarineObjective(profile,store)||escortSeed)&&([1,2,21,22].includes(stype)||area==='practice'&&[3,4].includes(stype))?1:2;
      // Existing secondary and expansion guns count toward the pair, but
      // only the usual main guns are candidates for automatic assignment.
      while(gunCount(store,entry)<target){
        const slot=positions.find(k=>!keep[k]&&entry.slots[k]<=0);
        if(slot===undefined||!assign(combatValue.rankGuns(store,entry,pool.guns,slot,airDemand,dayFit,asw&&escorts.has(entry.id))))break;
      }
      // Water tenders and aviation hulls need useful aircraft, not inherited cargo.
      if(area==='practice'){
        if(daySpotting&&hasSpottingGuns(store,entry)&&!count([10,11]))assign(pool.waterRecon);
      }else if(daySpotting&&stype===10&&!count([10,11])){
        const airSlots=positions.slice().sort((a,b)=>capacity(b)-capacity(a)||a-b);
        const night=profile?.counts?.night?.maximum>0;
        if(night){if(!assign(pool.waterRecon,airSlots.slice().reverse()))assign(pool.seaplaneBomber,airSlots);}
        else if(!assign(pool.seaplaneBomber,airSlots))assign(pool.waterRecon,airSlots.slice().reverse());
      }else if(daySpotting&&stype!==10&&!count([10,11,41]))assign(area==='1-1'||stype===16?pool.bomber:pool.recon);
      if(area!=='1-1'&&[8,9,10].includes(stype)&&!count([19]))assign(pool.shell);
    }
    if(asw&&!pure&&escorts.has(entry.id)&&!count([14,40]))assign(pool.sonar);
    if(area==='practice'&&asw&&!pure&&escorts.has(entry.id)&&count([14,40])&&!count([15]))assign(pool.depth);
    if(pure&&!pureAsw&&escorts.has(entry.id)&&[1,2,3,4,21,22].includes(stype)){while(assign([...pool.depth,...pool.sonar])){};}
  }
  // In pure-submarine practice, seed every eligible ship before consuming
  // spare ASW items; otherwise early ships exhaust depth charges needed later.
  if(pureAsw)for(const entry of entries){
    const ship=store.info.ships[entry.id],stype=Number(store.const.$ships[ship.api_ship_id]?.api_stype),keep=locks.get(entry.id)||{};
    if(!escorts.has(entry.id)||![1,2,3,4,21,22].includes(stype))continue;
    for(let k=0;k<entry.slots.length;k++){
      if(keep[k]||entry.slots[k]>0)continue;
      const item=[...pool.depth,...pool.sonar].find(i=>{if(used.has(i.id))return false;
        try{return canEquip(store,entry.id,i.id,k)&&(!i.sourceShipId||i.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,i.id,k));}catch(_){return false;}});
      if(item){entry.slots[k]=item.id;used.add(item.id);}
    }
  }
  // Allocate scarce auxiliary permissions first (e.g. Yubari's fifth slot),
  // across the whole fleet. A flexible earlier slot must not consume the only
  // radar another slot accepts while a large radar remains unused.
  const legal=(entry,k,item)=>{try{return canEquip(store,entry.id,item.id,k)&&
    (!item.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,item.id,k));}catch(_){return false;}};
  const pending=entries.flatMap(entry=>entry.slots.map((id,k)=>({entry,id,k})).concat(
    store.info.ships[entry.id].api_slot_ex!==0?[{entry,id:entry.ex,k:'ex'}]:[]))
    .filter(p=>p.id<=0&&!locks.get(p.entry.id)?.[p.k]);
  // Count scarce options independently of the outfit score. Keep each stable
  // sort: when counts converge, the previous round's order breaks the tie.
  for(const p of pending){
    p.options=new Set();
    for(const {item,copies} of combatValue.legalGroups(store,p.entry.id,pool.auxiliary,p.k)){
      const m=item.master,attack=attackValue(m);
      const merit=area==='1-1'?attack:attack+Number(m.api_souk||0)+Number(m.api_houk||0)+Number(m.api_saku||0);
      if(!(merit>0))continue;
      for(const copy of copies)if(!used.has(copy.id))p.options.add(copy.id);
    }
  }
  while(pending.length){
    pending.sort((a,b)=>a.options.size-b.options.size);
    const p=pending.shift(),ranked=combatValue.rankEquipment(store,p.entry,pool.auxiliary,p.k,
      {air:airDemand,los:losDemand,asw:asw&&escorts.has(p.entry.id),auxiliary:true,oneOne:area==='1-1'});
    const preferRadar=area==='practice'&&!pureAsw&&!daySpotting&&hasSpottingGuns(store,p.entry)&&
      ![...p.entry.slots,p.entry.ex].some(id=>[12,13,93].includes(type(master(store,id))));
    const radar=preferRadar&&ranked.find(i=>!used.has(i.id)&&[12,13].includes(type(i.master)));
    const chosen=radar||ranked.find(i=>!used.has(i.id));
    if(!chosen)continue;
    if(p.k==='ex')p.entry.ex=chosen.id;else p.entry.slots[p.k]=chosen.id;used.add(chosen.id);
    for(const other of pending)other.options.delete(chosen.id);
  }
  // Compare additional dive bombers against auto-filled radars using the
  // existing route loss envelope. Do not replace a pre-existing/held item or
  // trade away slots on routes with a recorded LoS gate.
  if(!pureAsw&&area!=='1-5'&&profile&&!losDemand&&pool.divePlane.length&&
    entries.some(e=>[17,22].includes(Number(store.const.$ships[store.info.ships[e.id]?.api_ship_id]?.api_stype)))){
    const {routeAirReference,estimateRouteAir}=require('../../domain/routes/route_air');
    const {projectShip,airPower}=require('../../domain/fleet/fleet_metrics');
    const reference=routeAirReference({},area,profile);
    const known=reference?.status==='known'&&reference.nodes.some(n=>!n.noAirBattle)&&
      reference.nodes.every(n=>n.noAirBattle||n.pureSubmarines||n.antiAir?.status==='known');
    if(known)for(const entry of entries){
      const sm=ownedShipMaster(store,store.info.ships[entry.id]);
      const stype=Number(sm?.api_stype);
      if(![17,22].includes(stype))continue;
      for(let k=0;k<entry.slots.length;k++){
        const old=entry.slots[k],oldItem=pool.byId.get(old);
        if(!initiallyEmpty.get(entry.id)?.[k]||locks.get(entry.id)?.[k]||
          old>0&&(!oldItem||![12,13].includes(type(oldItem.master))))continue;
        const bomber=pool.divePlane.find(i=>!used.has(i.id)&&legal(entry,k,i));
        if(!bomber||Number(sm.api_maxeq?.[k]||0)<=0)continue;
        const trial=entries.map(e=>e.id===entry.id?{...e,slots:e.slots.map((id,slot)=>slot===k?bomber.id:id)}:e);
        const air=airPower(store,trial.map(e=>projectShip(store,e.id,e)));
        const estimate=estimateRouteAir(air,reference),slot=air.slots?.find(s=>s.shipId===entry.id&&s.slot===k);
        if(estimate.status!=='estimated'||!slot?.planes?.[1])continue;
        const remaining=(estimate.paths||[]).flatMap(p=>(p.steps||[]).flatMap(step=>
          (step.aircraft||[]).filter(a=>a.shipId===entry.id&&a.slot===k).map(a=>a.planes[0])));
        if(!remaining.length)continue;
        const count=slot.planes[1],lower=Math.max(0,Math.min(...remaining));
        // The lower bound is not an expected loss. Retain a modest credit for
        // the upper outcome while strongly discounting fragile small slots.
        const retention=.3+.7*Math.sqrt(Math.min(1,lower/count));
        // Landing ships such as Kumano Maru use normal gunfire in shelling;
        // the extra carrier-style shelling credit belongs only to supply ships.
        const bomberValue=Number(bomber.master.api_baku||0)*(.7*Math.sqrt(count)+(stype===22?.7:0))*retention;
        const withoutRadar={...entry,slots:entry.slots.map((id,slot)=>slot===k?-1:id)};
        const radarValue=oldItem?combatValue.equipmentValue(store,withoutRadar,oldItem,k,
          {air:airDemand,los:losDemand,asw:asw&&escorts.has(entry.id),auxiliary:true})*.6:0;
        if(bomberValue<=radarValue)continue;
        if(old>0)used.delete(old);entry.slots[k]=bomber.id;used.add(bomber.id);
      }
    }
  }
  if(area!=='1-5'&&!pureAsw){
    const {fleetAntiAir}=require('../../domain/combat/anti_air_cutin'),night=require('../../domain/combat/night_cutin');
    const special=require('../../domain/combat/special_attacks').fleetSpecialAttacks(entries.map(e=>combatValue.targetFor(store,e)),entries,{store});
    for(const entry of entries){
      if(special.has(entry.id))continue;
      const keep=locks.get(entry.id)||{},guns=entry.slots.filter(id=>[1,2,3].includes(type(master(store,id))));
      if(!guns.length||entry.slots.concat(entry.ex).filter(id=>id>0).length<2)continue;
      for(let k=0;k<entry.slots.length;k++){
        const id=entry.slots[k],old=pool.byId.get(id);
        if(!old||keep[k]||![1,2,3].includes(type(old.master)))continue;
        const candidates=pool.synergyGuns.get(type(old.master));
        if(!candidates.length)continue;
        const options={air:airDemand,dayFit,asw:asw&&escorts.has(entry.id)},oldValue=combatValue.equipmentValue(store,entry,old,k,options);
        const original=combatValue.targetFor(store,entry),oldAA=fleetAntiAir([original]),oldNight=night.surfaceModes(original),oldAsw=openingASW(store,original);
        const ranked=combatValue.rankEquipment(store,entry,candidates,k,options);
        for(const next of ranked){
          if(next.id===id)break;
          if(used.has(next.id))continue;
          if(combatValue.equipmentValue(store,entry,next,k,options)<=oldValue+1e-8)break;
          const trial={...entry,slots:entry.slots.slice()};trial.slots[k]=next.id;
          const projected=combatValue.targetFor(store,trial),aa=fleetAntiAir([projected]),modes=night.surfaceModes(projected),oasw=openingASW(store,projected);
          if(oldAA.rows.some(row=>!aa.rows.some(other=>other.id===row.id))||oldAA.known&&!aa.known||
            oldNight.some(row=>!modes.some(other=>other.id===row.id&&other.multiplier>=row.multiplier))||
            oldAsw.eligible===true&&oasw.eligible!==true)continue;
          used.delete(id);used.add(next.id);entry.slots[k]=next.id;break;
        }
      }
    }
  }
  // The game's normal slots compact on removal. Keep explicit manual gaps
  // untouched for validation, but don't create new gaps when inventory is short.
  for(const entry of entries)for(let k=0;k<entry.slots.length;k++){
    if(entry.slots[k]>0||locks.get(entry.id)?.[k])continue;
    const ship=store.info.ships[entry.id],sm=ownedShipMaster(store,ship);
    const later=entry.slots.findIndex((id,j)=>j>k&&id>0&&!locks.get(entry.id)?.[j]&&
      !([6,7,8,9,10,11,25,26,41,45,56,57,58].includes(type(master(store,id)))&&
        Number(sm.api_maxeq?.[k]??ship.api_onslot?.[k]??0)<=0)&&
      !([7,11,18].includes(Number(sm.api_stype))&&[7,8,57,58].includes(type(master(store,id)))&&
        smallCarrierSlot(ship,sm,k)&&!smallCarrierSlot(ship,sm,j))&&legal(entry,k,{id,sourceShipId:null}));
    if(later>=0){entry.slots[k]=entry.slots[later];entry.slots[later]=-1;}
  }
  return orderAircraftSlots(store,orderCarrierUtility(store,{fleet:scheme.fleet,ships:entries},heldSlots),heldSlots);
}

function explainLoadout(store,entry,{kind='normal',area,fleetEntries=[entry]}={}){
  const ship=store.info.ships[entry.id],sm=ownedShipMaster(store,ship),oneOne=kind==='normal'&&area==='1-1';
  const normal=entry.slots.map(id=>master(store,id)),opening=normal.some(m=>type(m)===22&&/甲標的/.test(m.api_name));
  const inherentOpening=[13,14].includes(Number(sm.api_stype))&&Number(ship.api_lv)>=10;
  const nightDouble=doubleAttack(store,entry);
  const role=inherentOpening&&kind==='normal'?'潜艇已达到 10 级，自带先制雷击；优先双鱼雷，额外槽位再考虑潜艇电探。':
    oneOne?(opening?'以甲标开幕雷击削减敌舰，炮击负责补刀；本图不需要运输、对地或对潜装备。':'以水上攻击为主；本图不需要运输、对地或对潜装备。'):
    kind==='expedition'?'按远征成功条件与净收益核对整套装备。':kind==='manual'?'以下说明当前 JSON 配装的用途；不代表系统已为这套组合做过优化。':
      opening?'具备开幕雷击能力，其他装备承担炮击、制空或路线需求。':'按当前整套装备说明用途；是否满足路线要求以制空、索敌与带路检查为准。';
  const rows=[];let fill;
  const emptyReason=k=>{
    if(kind!=='normal')return kind==='manual'?'JSON 指定留空，未自动配置装备。':'未配置此槽；是否有收益或属性缺口以远征检查为准。';
    if(!fill){
      const inventory=availableEquipment(store),entries=fleetEntries.filter(Boolean);
      const scheme={fleet:1,ships:entries.map(s=>({id:s.id,slots:s.slots,ex:s.ex}))};
      fill=completeCombatLoadout(store,scheme,inventory,{area,asw:require('../../domain/routes/sortie_profile').hasAswNodes(area),heldSlots:entries});
    }
    const fitted=fill.ships.find(s=>s.id===entry.id),id=k==='ex'?fitted?.ex:fitted?.slots[k];
    if(id>0)return '仍有可用的'+master(store,id)?.api_name+'；当前编成未配置，可重新一键补全。';
    return '未配置：可用库存中没有尚未分配且符合当前配装规则的装备；不以无用途装备填槽。';
  };
  const describe=(id,k)=>{
    const m=master(store,id),t=type(m),fixed=entry.keep?.[k];let reason,warning=false;
    if(id<=0){
      reason=fixed?'手动指定留空，自动补全会保留。':emptyReason(k);
      if(!fixed&&oneOne&&/夕張改二/.test(sm.api_name||'')&&Number(k)>=3)reason+=Number(k)===4?'第五槽仅允许小型电探、机枪或战斗粮食。':'此槽不能装主炮、鱼雷或甲标。';
    }else if(oneOne&&oneOneIrrelevant.has(t)){
      reason='本图没有对应作战或带路用途，应移除或替换。';warning=true;
    }else if(t===22&&/甲標的/.test(m.api_name))reason=inherentOpening?
      '此潜艇已自带先制雷击，不需要甲标开启；甲标仅贡献装备属性，也不计入夜战双鱼雷组合。':
      '启用开幕雷击，在炮击前争取消灭敌舰。';
    else if(gun(t))reason='增加炮击火力'+(nightDouble?'；当前组合可用于夜战连击。':'。');
    else if([5,32].includes(t))reason='鱼雷提高雷装，增强雷击；夜战攻击形式取决于整套组合。';
    else if(t===51)reason='潜艇电探提供命中、回避与索敌等属性；与后期型潜艇鱼雷搭配可构成专用夜战 CI，不替代双鱼雷的优先配装。';
    else if([6,45,48,56].includes(t))reason='提供制空能力，帮助舰队达到制空目标。';
    else if(t===7&&Number(m.api_tyku)>0)reason='舰爆同时贡献制空与轰炸输出；战爆联合按舰爆 B 计，不算舰战 F，仍承受敌方对空炮火。'+
      (m.api_name==='F4U-1D'?'F4U-1D 还可参与对地攻击；对陆上目标不发动战爆联合 CI。':'');
    else if([7,8,11,57,58].includes(t))reason='参与航空攻击；实际效果受搭载量、制空与机种影响。';
    else if([9,10,41,59].includes(t))reason='承担侦察、索敌或观测辅助；能否发动还需满足搭载与战斗条件。';
    else if([12,13].includes(t))reason=oneOne?'利用电探的命中/火力属性帮助炮击；1-1 没有索敌门槛。':'提高命中与索敌，门槛是否达标见右侧索敌卡片。';
    else if([14,15,40].includes(t))reason='承担对潜输出；先制对潜还需核对舰娘与整套装备条件。';
    else if([24,46].includes(t))reason=kind==='expedition'?'用于适用远征的运输或收益加成；具体收益见左侧。':'用于适用的运输、对地或带路条件；当前组合仍需对照所选路线。';
    else if([18,37].includes(t))reason='针对适用陆上目标，不能当作通用水上战增益。';
    else if(t===17)reason='用于速力调整；是否必要取决于所选路线。';
    else if(t===19)reason='用于对适用大型水上目标的穿甲增益；观测攻击还需满足主炮、侦察机与制空条件。';
    else if(t===21)reason=oneOne?'利用机枪的附加火力/命中属性；本图不靠对空收益选择它。':'提供对空能力及装备附加属性。';
    else if(t===27)reason='提供装甲与防护'+(attackValue(m)>0?'，同时利用装备附加的攻击属性。':'。');
    else if(t===39)reason='利用熟练见张员的附加属性；夜战辅助效果仍需满足舰种和整套装备条件。';
    else if(t===35)reason='利用航空整备员等航空要员的火力与附加属性；射程和夜战支援效果按具体装备与组合核对。';
    else reason='当前组合保留此装备；推荐器尚未提供专门的用途论证。';
    if(id>0&&k!=='ex'&&kind==='normal'&&[7,11,18].includes(Number(sm.api_stype))&&smallCarrierSlot(ship,sm,k))
      reason=([7,8,57,58].includes(t)?'小搭载攻击机有被打空的风险。':'小搭载槽优先用于制空、侦察或火力辅助。')+reason;
    if(fixed&&id>0)reason='手动保留。'+reason;
    rows.push({slot:k,label:k==='ex'?'增设':`第 ${k+1} 槽`,name:m?.api_name||'空槽',reason,warning});
  };
  entry.slots.forEach(describe);if(ship.api_slot_ex!==0)describe(entry.ex??ship.api_slot_ex,'ex');
  return {role,rows};
}
module.exports={availableEquipment,emptyLoadout,completeCombatLoadout,explainLoadout,aswEscortLimit,aswEscortIds,aswEscortAlternatives,coastalAswPriority,submarineObjective,aswEncounterWeight};
