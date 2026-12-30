'use strict';
const perf=require('../../shared/performance_trace');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {submarineEncounters,isAswWeapon,roles,assessAsw,reading}=require('../../domain/combat/asw_combat');
const {aircraftTypes,capacity}=require('../../domain/combat/asw_capability');
const kind=m=>Number(m?.api_type?.[2]);
const aswBonusIds=new Set(require('../../../data/asw_bonuses.json').rules.flatMap(r=>r.ids||[]));

// Keep the best raw item as a fallback and compare bonus-bearing alternatives
// against the whole partial outfit. One physical copy per master/star group is
// enough here; legality and stock are checked before grouping. This bounds the
// search instead of branching over every owned copy.
function aswCandidates(store,entry,slot,pool,legal){
  const groups=new Set(),eligible=[];
  for(const item of pool){
    if(!legal(item))continue;
    const id=Number(item.master.api_id),key=`${id}:${store.info.equips[item.id]?.api_level||0}`;
    if(groups.has(key))continue;
    groups.add(key);
    if(!eligible.length||aswBonusIds.has(id))eligible.push(item);
  }
  if(eligible.length<2)return eligible;
  const rank=item=>{
    const next={...entry,slots:entry.slots.slice()};next.slots[slot]=item.id;
    const r=reading(store,next);
    return [Number(r.normal===true),Number(r.opening===true),r.status==='known'?r.power:-Infinity];
  };
  let best=eligible[0],bestRank=rank(best);
  for(const item of eligible.slice(1)){
    const x=rank(item);
    if(x[0]>bestRank[0]||x[0]===bestRank[0]&&(x[1]>bestRank[1]||x[1]===bestRank[1]&&x[2]>bestRank[2])){
      best=item;bestRank=x;
    }
  }
  return best.id===eligible[0].id?[best]:[eligible[0],best];
}

// Pure-ASW aviation outfits need complete packages (e.g. two rotors on
// Hyuga), not independent sonar upgrades. A small beam keeps physical stock,
// slot legality and manually held gear while comparing actual attack power.
function fitAviationPackage(store,scheme,original,inventory,keep){
  const ship=store.info.ships[original.id],master=store.const.$ships[ship.api_ship_id],target={ship,master};
  const usedElsewhere=new Set(scheme.ships.filter(e=>e.id!==original.id).flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0));
  const groups=new Map();
  for(const item of inventory){
    const t=kind(item.master);if(!isAswWeapon(item.master)&&!aircraftTypes.has(t))continue;
    if(usedElsewhere.has(item.id))continue;
    const r=roles(item),key=isAswWeapon(item.master)?r.small||r.large?'sonar':r.depth?'depth':r.mortar?'mortar':'projector':
      [326,327].includes(Number(item.master.api_id))?'s51':t===8&&Number(item.master.api_tais)>=7?'aswTorpedo':String(t);
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);
  }
  const rank=entry=>{
    const r=reading(store,entry);
    return [Number(r.normal),Number(r.opening),r.status==='known'?r.power:0];
  };
  const compare=(a,b)=>{const x=rank(a),y=rank(b);return y[0]-x[0]||y[1]-x[1]||y[2]-x[2];};
  const itemValue=item=>Number(item.master.api_tais||0)*1.5+Math.sqrt(Number(store.info.equips[item.id]?.api_level||0));
  for(const pool of groups.values())pool.sort((a,b)=>itemValue(b)-itemValue(a)||a.id-b.id);
  const fixedTypes=new Set([6,17,18,19,22,24,30,33,34,37,42,45,46,54,56,57,58,87,93,94]);
  const positions=original.slots.map((id,k)=>k).filter(k=>!keep[k]&&!fixedTypes.has(kind(store.const.$equips[store.info.equips[original.slots[k]]?.api_slotitem_id])))
    .sort((a,b)=>capacity(target,b)-capacity(target,a)||a-b);
  const start={...original,slots:original.slots.map((id,k)=>positions.includes(k)?-1:id)};
  let beam=[start];
  for(const k of positions){
    const next=[];
    for(const entry of beam){
      const used=new Set(entry.slots.concat(entry.ex).filter(id=>id>0));
      const legal=item=>!used.has(item.id)&&(!aircraftTypes.has(kind(item.master))||capacity(target,k)>0)&&
        canEquip(store,entry.id,item.id,k)&&(!item.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,item.id,k));
      next.push(entry);
      for(const pool of groups.values())for(const item of aswCandidates(store,entry,k,pool,legal)){
        const candidate={...entry,slots:entry.slots.slice()};candidate.slots[k]=item.id;next.push(candidate);
      }
    }
    next.sort(compare);beam=next.slice(0,8);
  }
  return [original,...beam].sort(compare)[0];
}

// On mixed routes a light carrier may add one ASW aircraft while retaining
// its other fighter/attack slots. Keep each feasible slot as a separate
// proposal; the route evaluator compares air power, ASW and combat afterward.
function aviationOpeningVariants(store,scheme,inventory,heldSlots=[]){
  const held=new Map(heldSlots.filter(Boolean).map(row=>[row.id,row.keep||{}])),result=[];
  const pool=inventory.filter(item=>[7,8,25,26].includes(kind(item.master))&&
    ([25,26].includes(kind(item.master))||Number(item.master.api_tais)>0));
  for(const entry of scheme.ships){
    const ship=store.info.ships[entry.id],master=store.const.$ships[ship?.api_ship_id];
    if(Number(master?.api_stype)!==7||reading(store,entry).opening===true)continue;
    const reserved=new Set(scheme.ships.flatMap(row=>row.slots.concat(row.ex)).filter(id=>id>0));
    const keep=held.get(entry.id)||{},target={ship,master};
    for(let slot=0;slot<entry.slots.length;slot++){
      if(keep[slot]||capacity(target,slot)<=0)continue;
      let best=null,bestPower=-Infinity;
      for(const item of pool){
        if(reserved.has(item.id))continue;
        try{if(!canEquip(store,entry.id,item.id,slot)||item.sourceShipId&&item.sourceShipId!==entry.id&&
          !acceptsOtherSlot(store,entry.id,item.id,slot))continue;}catch(_){continue;}
        const fitted={...entry,slots:entry.slots.slice()};fitted.slots[slot]=item.id;
        const assessment=reading(store,fitted);
        if(assessment.opening!==true||assessment.status!=='known')continue;
        if((assessment.power??0)>bestPower){best=fitted;bestPower=assessment.power??0;}
      }
      if(best)result.push({...scheme,ships:scheme.ships.map(row=>row.id===entry.id?best:row)});
    }
  }
  return result;
}

// On a route with submarine threats and a surface objective, compare a
// destroyer that contributes both opening ASW and night damage. A single
// sonar is accepted only when the real hull reaches the ASW threshold.
function coastalHybrid(store,scheme,inventory,heldSlots,profile){
  const context=require('./mixed_escort_context').mixedEscortContext(profile);
  if(!context||context.coastal&&!scheme.ships.some(entry=>
    Number(store.const.$ships[store.info.ships[entry.id]?.api_ship_id]?.api_stype)===1))return null;
  const held=new Map((heldSlots||[]).filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  let best=null,bestScore=-Infinity,bestSlots=Infinity;
  // Compare the least flexible hulls first; once a three-slot destroyer can
  // fill the hybrid role, preserve four-plus-slot ships for utility and
  // avoid enumerating their much larger slot combinations.
  for(const original of scheme.ships.slice().sort((a,b)=>a.slots.length-b.slots.length)){
    const ship=store.info.ships[original.id],sm=store.const.$ships[ship.api_ship_id],keep=held.get(original.id)||{};
    if(Number(sm.api_stype)!==2||original.slots.length<3||original.slots.length>6)continue;
    if(bestSlots===3&&original.slots.length>3)continue;
    const groundFlags=require('../../domain/combat/installation_attack').flags;
    const protectedGround=new Set(context.ground?original.slots.filter(id=>groundFlags(master(id)).length):[]);
    if(protectedGround.size>original.slots.length-3)continue;
    const occupiedByOthers=scheme.ships.filter(row=>row.id!==original.id).flatMap(row=>row.slots.concat(row.ex)).filter(id=>id>0);
    if(original.ex>0)occupiedByOthers.push(original.ex);
    const available=inventory.filter(item=>{
      if(occupiedByOthers.includes(item.id))return false;
      try{return original.slots.some((_,k)=>canEquip(store,original.id,item.id,k)&&
        (!item.sourceShipId||item.sourceShipId===original.id||acceptsOtherSlot(store,original.id,item.id,k)));}catch(_){return false;}
    });
    const guns=available.filter(row=>[1,2,3].includes(kind(row.master))).sort((a,b)=>
      Number(b.master.api_houg||0)-Number(a.master.api_houg||0)||a.id-b.id).slice(0,8);
    const sonars=available.filter(row=>[14,40].includes(kind(row.master))).sort((a,b)=>
      Number(b.master.api_tais||0)-Number(a.master.api_tais||0)||a.id-b.id).slice(0,8);
    // Copies with the same master, improvement and borrowing restrictions
    // are interchangeable for this reading only. Keep every original slot
    // instance separate: it may be pinned or save a refit in a later slot.
    const equivalent=new Map();
    for(const item of [...guns,...sonars]){
      const gear=store.info.equips[item.id];
      if(!gear||original.slots.includes(item.id))continue;
      const borrowed=!!item.sourceShipId&&item.sourceShipId!==original.id;
      equivalent.set(item.id,`${gear.api_slotitem_id}:${gear.api_level??0}:${borrowed}`);
    }
    const combinations=[];
    for(let a=0;a<original.slots.length;a++)for(let b=a+1;b<original.slots.length;b++)for(let c=b+1;c<original.slots.length;c++){
      const positions=[a,b,c];
      if(positions.some(k=>protectedGround.has(original.slots[k])))continue;
      if(positions.some(k=>keep[k]&&![1,2,3,14,40].includes(kind(master(original.slots[k])))))continue;
      const cost=positions.reduce((n,k)=>n+Number(original.slots[k]>0&&!isAswWeapon(master(original.slots[k]))&&
        ![1,2,3].includes(kind(master(original.slots[k])))),0);
      combinations.push({positions,cost});
    }
    combinations.sort((a,b)=>a.cost-b.cost);
    const visit=(step,positions,entry,used,gunCount,sonarCount)=>{
      if(step===positions.length){
        if(gunCount!==2||sonarCount!==1||!require('./night_equipment').doubleAttack(store,entry))return;
        const attack=reading(store,entry);if(attack.status!=='known'||attack.opening!==true)return;
        const fire=entry.slots.reduce((sum,id)=>sum+Number(master(id)?.api_houg||0),0);
        const changes=entry.slots.filter((id,k)=>id!==original.slots[k]).length;
        // Preserve the more flexible four-plus-slot hull for AA or other
        // utility when a three-slot ship can already fill this role.
        const score=fire*100+(attack.power||0)-changes*.01-(original.slots.length-3)*10000;
        if(score>bestScore){bestScore=score;bestSlots=original.slots.length;best={...scheme,ships:scheme.ships.map(row=>row.id===entry.id?entry:row)};}
        return;
      }
      const slot=positions[step],old=original.slots[slot];
      const pool=keep[slot]?inventory.filter(row=>row.id===old):[...guns,...sonars],tried=new Set();
      for(const item of pool){
        const t=kind(item.master),gun=[1,2,3].includes(t),sonar=[14,40].includes(t);
        if(!gun&&!sonar||gun&&gunCount>=2||sonar&&sonarCount>=1||used.has(item.id))continue;
        const key=equivalent.get(item.id);
        if(key&&tried.has(key))continue;
        try{if(!canEquip(store,original.id,item.id,slot)||item.sourceShipId&&item.sourceShipId!==original.id&&
          !acceptsOtherSlot(store,original.id,item.id,slot))continue;}catch(_){continue;}
        if(key)tried.add(key);
        const next={...entry,slots:entry.slots.slice()};next.slots[slot]=item.id;
        visit(step+1,positions,next,new Set([...used,item.id]),gunCount+Number(gun),sonarCount+Number(sonar));
      }
    };
    for(const {positions} of combinations.slice(0,6)){
      const used=new Set([...occupiedByOthers,...original.slots.filter((id,k)=>id>0&&!positions.includes(k))]);
      visit(0,positions,{...original,slots:original.slots.slice()},used,0,0);
    }
  }
  return best;
}

function aswPools(store,inventory){
  const pools=new Map();
  for(const item of inventory.filter(item=>isAswWeapon(item.master))){
    const r=roles(item),role=r.small||r.large?'sonar':r.depth?'depth':r.mortar?'mortar':'projector';
    if(!pools.has(role))pools.set(role,[]);pools.get(role).push(item);
  }
  for(const pool of pools.values())pool.sort((a,b)=>Number(b.master.api_tais||0)*1.5+Math.sqrt(Number(store.info.equips[b.id]?.api_level||0))-
    Number(a.master.api_tais||0)*1.5-Math.sqrt(Number(store.info.equips[a.id]?.api_level||0))||a.id-b.id);
  return pools;
}

function escortItems(store,entry,slot,pool){
  return aswCandidates(store,entry,slot,pool,item=>{
    try{return canEquip(store,entry.id,item.id,slot)&&(!item.sourceShipId||item.sourceShipId===entry.id||
      acceptsOtherSlot(store,entry.id,item.id,slot));}catch(_){return false;}
  });
}

// The caller selects the dangerous encounter and compares whole journeys.
// Change one escort only; unlike the terminal refit, never borrow air cover,
// propulsion, routing gear or a special attack participant's weapons.
function aswChallengers(store,scheme,inventory,{profile,heldSlots=[],boss=false}={}){
  if(multiAswArrival(profile))return [];
  const reserved=new Set(scheme.ships.flatMap(e=>e.slots.concat(e.ex)));
  const pools=aswPools(store,inventory.filter(i=>!reserved.has(i.id)));
  if(!pools.size)return [];
  const held=new Map(heldSlots.filter(Boolean).map(e=>[e.id,e.keep||{}]));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const targets=scheme.ships.map(({id})=>({id,master:store.const.$ships[store.info.ships[id].api_ship_id]}));
  const special=require('../../domain/combat/special_attacks').fleetSpecialAttacks(targets,scheme.ships).get(scheme.ships[0]?.id);
  const participants=new Set(special?.state==='conditional'?special.participants.map(p=>p.id):[]);
  const costs=new Map([[54,1],[21,2],[27,2],[39,2],[4,3],[5,4],[1,5],[2,5]]);
  // An existing smoke plan is part of the Boss comparison's baseline.
  if(boss)costs.delete(54);
  const escorts=[];
  for(const [index,original] of scheme.ships.entries()){
    if(![1,2,3,4,21,22].includes(Number(targets[index].master.api_stype))||participants.has(original.id))continue;
    const before=reading(store,original);
    // A bare automatic opener or a single sonar can still leave the Boss
    // submarine alive. Compare a stronger package, not just opening flags.
    if(before.opening!==false&&!(boss&&before.status==='known'&&before.opening))continue;
    const keep=held.get(original.id)||{},positions=[];
    for(const [slot,id] of original.slots.entries()){
      const cost=id<=0?0:costs.get(kind(master(id)));
      if(!keep[slot]&&cost!=null)positions.push({slot,cost});
    }
    const existing=original.slots.concat(original.ex).map(master).filter(isAswWeapon);
    if(!positions.length||existing.length>=2)continue;
    const best=new Map();
    const consider=(entry,cost,size)=>{
      if(entry.slots.some((id,k)=>id>0&&k&&entry.slots[k-1]<=0))return;
      const attack=reading(store,entry);
      if(attack.status!=='known'||!attack.opening||size===2&&!(attack.synergy>1))return;
      const score=attack.power+attack.penetration-(before.opening?before.power+before.penetration:0),prior=best.get(size);
      if(score>0&&(!prior||score>prior.score||score===prior.score&&cost<prior.cost))best.set(size,{entry,score,cost,size});
    };
    const fit=(entry,{slot},role)=>escortItems(store,entry,slot,pools.get(role)||[]).map(item=>{
      const next={...entry,slots:entry.slots.slice()};next.slots[slot]=item.id;return next;
    });
    const companions=['projector','depth','mortar'];
    const addCompanion=(entry,first)=>{
      for(const pos of positions)if(pos!==first)for(const role of companions)
        for(const pair of fit(entry,pos,role))consider(pair,(first?.cost||0)+pos.cost,2);
    };
    if(existing.some(m=>[14,40].includes(kind(m))))addCompanion(original);
    else for(const pos of positions)for(const sonar of fit(original,pos,'sonar')){
      consider(sonar,pos.cost,existing.length+1);
      if(!existing.length)addCompanion(sonar,pos);
    }
    if(best.size)escorts.push([best.get(2),best.get(1)].filter(Boolean));
  }
  // Take a first choice from every eligible hull before its cheaper fallback.
  const round=i=>escorts.map(rows=>rows[i]).filter(Boolean).sort((a,b)=>(boss?b.size-a.size:0)||b.score-a.score||a.cost-b.cost);
  return [...round(0),...round(1)].slice(0,6).map(({entry})=>({...scheme,
    ships:scheme.ships.map(e=>e.id===entry.id?entry:e)}));
}

// On a mixed route, try trading a spare anti-installation rocket for
// one sonar. Leave at least two other equipped ground attackers, and
// allocate the second sonar against the first refit's actual inventory.
function groundEscortFits(store,scheme,inventory,{profile,heldSlots=[],protectedIds=[]}={}){
  const {flags,dedicated,routeGroundTargets}=require('../../domain/combat/installation_attack');
  if(!routeGroundTargets(profile).length)return [];
  const item=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const armed=entry=>entry.slots.concat(entry.ex).some(id=>dedicated(item(id)));
  const used=new Set(scheme.ships.flatMap(e=>e.slots.concat(e.ex)));
  const sonars=aswPools(store,inventory.filter(i=>!used.has(i.id))).get('sonar');
  if(!sonars?.length)return [];
  const output=[];
  let current=scheme;
  for(const [i,entry] of scheme.ships.entries()){
    if(protectedIds.includes(entry.id)||current.ships.filter(armed).length<3)continue;
    const keep=heldSlots.find(h=>h?.id===entry.id)?.keep;
    const slot=entry.slots.findIndex((id,k)=>!keep?.[k]&&flags(item(id)).some(f=>['wg','rocket','rocketConcentrated'].includes(f)));
    if(slot<0)continue;
    const before=reading(store,entry);
    if(before.status!=='known'||before.equipmentAsw>0)continue;
    for(const sonar of escortItems(store,entry,slot,sonars.filter(s=>!used.has(s.id)))){
      const next={...entry,slots:entry.slots.with(slot,sonar.id)};
      const after=reading(store,next);
      if(after.status!=='known'||!after.normal||!(after.power>before.power))continue;
      current={...current,ships:current.ships.with(i,next)};
      output.push(current);used.add(sonar.id);break;
    }
    if(output.length===2)break;
  }
  return output;
}

// An unconditional opener without a sonar can be much weaker than its
// eligibility flag suggests. Only offer a utility slot; routing and task
// checks in the final comparison must still accept any displaced radar.
function reinforceOpener(store,scheme,inventory,{heldSlots=[],protectedIds=[]}={}){
  const used=new Set(scheme.ships.flatMap(e=>e.slots.concat(e.ex)));
  const sonars=aswPools(store,inventory.filter(item=>!used.has(item.id))).get('sonar');
  if(!sonars?.length)return null;
  let best=null,gain=0;
  for(const entry of scheme.ships){
    const before=reading(store,entry);
    if(!before.opening||before.equipmentAsw!==0||protectedIds.includes(entry.id))continue;
    const keep=heldSlots.find(e=>e?.id===entry.id)?.keep;
    for(const [slot,id] of entry.slots.entries()){
      const master=store.const.$equips[store.info.equips[id]?.api_slotitem_id];
      if(keep?.[slot]||id>0&&![12,13,21,27,39].includes(kind(master)))continue;
      for(const item of escortItems(store,entry,slot,sonars)){
        const candidate={...entry,slots:entry.slots.slice()};candidate.slots[slot]=item.id;
        const next=reading(store,candidate);
        if(next.opening&&next.power-before.power>gain){best=candidate;gain=next.power-before.power;}
      }
    }
  }
  return best&&{...scheme,ships:scheme.ships.map(e=>e.id===best.id?best:e)};
}

// Count on a single journey, not the union of different single-ASW paths.
function multiAswArrival(profile){
  return profile?.area==='1-6'&&profile.targetNodes?.includes('N')&&profile.counts?.asw?.maximum>=2;
}
function fitAswLoadouts(store,scheme,inventory,options){
  const timing=perf.begin('loadout.asw');
  try{return fitAswLoadoutsCore(store,scheme,inventory,options);}finally{perf.end(timing);}
}
function fitAswLoadoutsCore(store,scheme,inventory,{profile,escorts,heldSlots=[],arrival=false}={}){
  if(!submarineEncounters(profile).length||!escorts?.size)return [];
  const terminal=arrival&&multiAswArrival(profile);
  const held=new Map(heldSlots.filter(Boolean).map(e=>[e.id,e.keep||{}]));
  const coastal=require('./loadout_policy').coastalAswPriority(store,scheme.ships,profile);
  const pure=profile.counts?.surface?.maximum===0&&profile.counts?.air?.maximum===0;
  const aviation=new Set(pure?scheme.ships.filter(e=>escorts.has(e.id)&&![1,2,3,4,21,22].includes(
    Number(store.const.$ships[store.info.ships[e.id].api_ship_id].api_stype))).map(e=>e.id):[]);
  const seed={fleet:scheme.fleet,ships:scheme.ships.map(e=>({...e,slots:e.slots.slice()}))};
  for(const entry of seed.ships.filter(e=>aviation.has(e.id)))
    seed.ships[seed.ships.indexOf(entry)]=fitAviationPackage(store,seed,entry,inventory,held.get(entry.id)||{});
  // Reconnaissance may yield its slot to an effective ASW kit; the caller
  // repairs and rechecks the real route LoS afterward. Keep fighters, attack
  // aircraft, speed, opening torpedoes and ground/routing equipment intact.
  const protectedTypes=new Set([6,7,8,9,11,17,18,19,22,24,25,26,30,33,34,37,41,42,45,46,54,57,58,87,93,94]);
  const pools=aswPools(store,inventory);
  const patterns=[[],['sonar'],['projector'],['depth'],['projector','depth'],['sonar','projector'],['sonar','depth'],['sonar','mortar'],
    ['sonar','projector','depth'],['sonar','sonar','projector'],['sonar','projector','projector']];
  const results=[];
  for(const maxSlots of terminal?[2,3]:[1,2,3]){
    const current={fleet:scheme.fleet,ships:seed.ships.map(e=>({...e,slots:e.slots.slice()}))};
    for(const original of current.ships.filter(e=>escorts.has(e.id)&&!aviation.has(e.id))){
      const keep=held.get(original.id)||{},usedElsewhere=new Set(current.ships.filter(e=>e.id!==original.id).flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0));
      const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
      // Only the terminal refit buys back water-fighter cover on another hull.
      // Try the smallest aircraft slots last, after non-aircraft weapons.
      const water=k=>kind(master(original.slots[k]))===45;
      const positions=original.slots.map((_,k)=>k).filter(k=>!keep[k]&&
        (!protectedTypes.has(kind(master(original.slots[k])))||terminal&&water(k))&&
        !(coastal&&[12,13,93].includes(kind(master(original.slots[k])))));
      if(terminal){
        const ship=store.info.ships[original.id],target={ship,master:store.const.$ships[ship.api_ship_id]};
        positions.sort((a,b)=>Number(water(a))-Number(water(b))||(water(a)?capacity(target,a)-capacity(target,b):0));
      }
      if(!positions.length)continue;
      const legal=(item,k)=>{try{return !usedElsewhere.has(item.id)&&canEquip(store,original.id,item.id,k)&&
        (!item.sourceShipId||item.sourceShipId===original.id||acceptsOtherSlot(store,original.id,item.id,k));}catch(_){return false;}};
      const fixedAsw=original.slots.filter((id,k)=>keep[k]&&isAswWeapon(master(id))).length;
      let best=original,bestValue=-Infinity,bestCost=Infinity,bestChanges=Infinity;
      const consider=entry=>{
        // Capped fleet readiness can already be full before this ship gets a
        // sonar. On a multi-ASW journey seek an actual synergistic opener,
        // preserving cover before buying extra power beyond that package.
        const value=terminal?reading(store,entry):assessAsw(store,{fleet:scheme.fleet,
          ships:current.ships.map(e=>e.id===entry.id?entry:e)},profile,{limit:escorts.size});
        if(value.status!=='known'||terminal&&value.opening!==true)return;
        const score=terminal?Number(value.synergy>1)*10000+entry.slots.filter(id=>kind(master(id))===45).length*1000+value.power:
          value.readiness*10000+value.score;
        const cost=entry.slots.filter(id=>isAswWeapon(master(id))).length;
        const changes=entry.slots.filter((id,k)=>id!==original.slots[k]).length;
        if(score>bestValue+1e-8||Math.abs(score-bestValue)<1e-8&&(cost<bestCost||cost===bestCost&&changes<bestChanges)){
          best=entry;bestValue=score;bestCost=cost;bestChanges=changes;
        }
      };
      consider(original);
      for(const pattern of patterns.filter(p=>p.length+fixedAsw<=maxSlots&&p.length<=positions.length&&p.every(role=>pools.has(role)))){
        const visit=(step,entry,occupied,used)=>{
          if(step===pattern.length){consider(entry);return;}
          for(const k of positions){
            if(occupied.has(k))continue;
            // Retain stock counts and exact borrow/slot permissions. For
            // this role/position use the best available physical instance.
            for(const item of aswCandidates(store,entry,k,pools.get(pattern[step]),item=>!used.has(item.id)&&legal(item,k))){
              const next={...entry,slots:entry.slots.slice()};next.slots[k]=item.id;
              visit(step+1,next,new Set([...occupied,k]),new Set([...used,item.id]));
            }
          }
        };
        const start={...original,slots:original.slots.map((id,k)=>!keep[k]&&isAswWeapon(master(id))?-1:id)};
        visit(0,start,new Set(),new Set(start.slots.concat(start.ex).filter(id=>id>0)));
      }
      current.ships[current.ships.indexOf(original)]=best;
    }
    // A smaller ASW package releases slots for surface weapons, rather than
    // leaving holes that make the apparent equipment saving meaningless.
    const filled=require('./loadout_policy').completeCombatLoadout(store,current,inventory,{area:profile.area,asw:false,profile,heldSlots});
    filled.ships=filled.ships.map(entry=>escorts.has(entry.id)?entry:scheme.ships.find(e=>e.id===entry.id));
    if(JSON.stringify(filled)!==JSON.stringify(scheme)&&!results.some(r=>JSON.stringify(r)===JSON.stringify(filled)))results.push(filled);
    if(terminal)continue;
    const hybrid=coastalHybrid(store,filled,inventory,heldSlots,profile);
    if(hybrid&&!results.some(r=>JSON.stringify(r)===JSON.stringify(hybrid)))results.push(hybrid);
  }
  if(!pure&&!terminal)for(const variant of aviationOpeningVariants(store,scheme,inventory,heldSlots)){
    if(!results.some(row=>JSON.stringify(row)===JSON.stringify(variant)))results.push(variant);
    // Once aviation supplies opening ASW, also let a surplus surface escort
    // refit for guns/AA. Candidate selection must still check the complete
    // fleet's ASW coverage, air state, inventory and held slots.
    const policy=require('./loadout_policy'),selected=policy.aswEscortIds(store,variant.ships,
      policy.aswEscortLimit(profile,store),profile);
    let changed=false;
    const freed={...variant,ships:variant.ships.map(entry=>({...entry,slots:entry.slots.map((id,k)=>{
      const item=store.const.$equips[store.info.equips[id]?.api_slotitem_id];
      if(!selected.has(entry.id)&&!held.get(entry.id)?.[k]&&isAswWeapon(item)){changed=true;return -1;}
      return id;
    })}))};
    if(changed){
      const fitted=policy.completeCombatLoadout(store,freed,inventory,{area:profile.area,asw:true,profile,heldSlots});
      if(!results.some(row=>JSON.stringify(row)===JSON.stringify(fitted)))results.push(fitted);
    }
  }
  return results;
}
module.exports={groundEscortFits,fitAswLoadouts,aswCandidates,aswChallengers,reinforceOpener,coastalHybrid,aviationOpeningVariants,multiAswArrival};
