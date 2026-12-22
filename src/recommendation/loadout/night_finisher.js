'use strict';
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {surfaceModes,surfacePower}=require('../../domain/combat/night_cutin');
const {fleetSpecialAttacks}=require('../../domain/combat/special_attacks');
const {antiAirCutins}=require('../../domain/combat/anti_air_cutin');
const {assessAsw,isAswWeapon,reading,roles}=require('../../domain/combat/asw_combat');
const {aswCandidates}=require('./asw_fitting');
const {aswEscortLimit,submarineObjective}=require('./loadout_policy');
const {plannedStats,rankGuns}=require('./combat_value');

const type=m=>Number(m?.api_type?.[2]);
const gun=t=>[1,2,3,4,38].includes(t);
const double=target=>surfaceModes(target).some(mode=>mode.id==='doubleAttack');
const projected=(store,entry)=>projectShip(store,entry.id,entry);
function power(store,target){
  const night=surfacePower(target,store);
  if(night.basePower!=null)return night.basePower+night.fit;
  const stats=plannedStats(store,target.after);
  return stats.firePower+stats.torpedo;
}
function selection(ships,lockedPositions,profile){
  return ships.length>=2&&!submarineObjective(profile)&&
    [...lockedPositions].every(([i,id])=>ships[i]?.id===id);
}

// Only release the slots actually changing hands. In particular the escort's
// two guns may be the only copies the former ASW ship can use. Never offer
// propulsion, aircraft, midget subs, route cargo, smoke or expansion slots.
function positions(entry,keep,master,finisher){
  return entry.slots.flatMap((id,k)=>{
    if(keep?.[k])return [];
    const m=master(id),t=type(m);
    return id<=0||[5,12,13,21,27,39,93].includes(t)||(finisher?isAswWeapon(m):gun(t))?[k]:[];
  });
}
function* subsets(slots){
  for(const [i,a] of slots.entries()){
    yield [a];
    for(const b of slots.slice(i+1))yield [a,b];
  }
}
function replace(entry,slot,id){
  const slots=entry.slots.slice();slots[slot]=id;return {...entry,slots};
}
const hasGap=entry=>entry.slots.some((id,k)=>id>0&&k&&entry.slots[k-1]<=0);

// Try a sonar alone (including a two-gun hybrid), an existing sonar's
// companion, and a matched pair. Check both slot orders before pruning.
function* openings(store,entry,slots,stock){
  const pools=new Map();
  for(const item of stock){
    const r=roles(item),key=r.small||r.large?'sonar':r.depth?'depth':r.mortar?'mortar':'projector';
    if(!pools.has(key))pools.set(key,[]);
    pools.get(key).push(item);
  }
  function fit(row,k,pool){
    return aswCandidates(store,row,k,pool,item=>{
      try{return canEquip(store,row.id,item.id,k)&&(!item.sourceShipId||item.sourceShipId===row.id||
        acceptsOtherSlot(store,row.id,item.id,k));}catch(_){return false;}
    }).map(item=>replace(row,k,item.id));
  }
  for(const k of slots)for(const [role,pool] of pools){
    for(const first of fit(entry,k,pool)){
      yield first;
      if(role!=='sonar')continue;
      for(const j of slots)if(j!==k)for(const [key,companions] of pools)
        if(key!=='sonar')yield* fit(first,j,companions);
    }
  }
}

// Main and secondary guns can both produce a double, but two mains plus
// an expansion secondary produce a cut-in instead. Verify the full outfit.
function gunFits(store,entry,slots,stock){
  const main=stock.filter(i=>type(i.master)!==4),secondary=stock.filter(i=>type(i.master)===4);
  const choices=slots.map(k=>[main,secondary].flatMap(pool=>
    rankGuns(store,entry,pool,k,0,false).slice(0,2)));
  let best=null;
  function visit(row,step){
    if(step===slots.length){
      if(hasGap(row))return;
      const target=projected(store,row);
      if(!double(target))return;
      const attack=power(store,target);
      if(!best||attack>best.attack)best={row,target,attack};
      return;
    }
    for(const item of choices[step])if(!row.slots.includes(item.id))
      visit(replace(row,slots[step],item.id),step+1);
  }
  visit(entry,0);return best;
}

function finisherFits(store,scheme,inventory,{profile,heldSlots=[],lockedPositions=new Map()}={}){
  const {ships}=scheme;
  if(!selection(ships,lockedPositions,profile))return [];
  const targets=ships.map(e=>projected(store,e));
  const special=fleetSpecialAttacks(targets,ships).get(ships[0].id);
  const protectedIds=new Set(special?.state==='conditional'?special.participants.map(p=>p.id):[]);
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const holds=new Map(heldSlots.filter(Boolean).map(h=>[h.id,h.keep]));
  const eligible=targets.filter(t=>[1,2,3,4,21,22].includes(Number(t.master.api_stype))&&!protectedIds.has(t.id));
  const sources=eligible.filter(t=>[2,3,4].includes(Number(t.master.api_stype))&&!double(t)&&
    t.items.some(i=>isAswWeapon(i.master))&&reading(store,t.after).status==='known');
  const escorts=eligible.filter(t=>reading(store,t.after).opening===false);
  if(!sources.length||!escorts.length)return [];
  const reserved=new Set(ships.flatMap(e=>e.slots.concat(e.ex)));
  const guns=inventory.filter(i=>gun(type(i.master)));
  const value=i=>1.5*Number(i.master.api_tais||0)+Math.sqrt(store.info.equips[i.id]?.api_level||0);
  const weapons=inventory.filter(i=>isAswWeapon(i.master)).sort((a,b)=>value(b)-value(a)||a.id-b.id);
  const options={limit:aswEscortLimit(profile,store)||6},before=assessAsw(store,scheme,profile,options);
  const candidates=new Map();
  for(const source of sources){
    const original=source.after,free=positions(original,holds.get(source.id),master,true);
    const retainedGuns=source.items.filter(i=>gun(i.type)).length;
    for(const slots of subsets(free)){
      if(retainedGuns+slots.length<2)continue;
      const released=slots.map(k=>original.slots[k]);
      if(!released.some(id=>isAswWeapon(master(id))))continue;
      const stock=weapons.filter(i=>!reserved.has(i.id)||released.includes(i.id));
      const gunCache=new Map();
      for(const escort of escorts){
        if(escort.id===source.id)continue;
        const entry=escort.after,available=positions(entry,holds.get(escort.id),master,false);
        const oldDouble=double(escort),oldPower=oldDouble?power(store,escort):0;
        for(const fitted of openings(store,entry,available,stock)){
          if(hasGap(fitted))continue;
          const attack=reading(store,fitted);
          if(attack.status!=='known'||!attack.opening||!attack.normal)continue;
          const freed=entry.slots.filter((id,k)=>id!==fitted.slots[k]&&gun(type(master(id))));
          const key=freed.join(',');
          if(!gunCache.has(key))gunCache.set(key,gunFits(store,original,slots,
            guns.filter(i=>!reserved.has(i.id)||freed.includes(i.id))));
          const finisher=gunCache.get(key);if(!finisher)continue;
          const trial={...scheme,ships:ships.map(e=>e.id===source.id?finisher.row:e.id===escort.id?fitted:e)};
          const after=assessAsw(store,trial,profile,options);
          // Preserve every already viable encounter, not just opening flags.
          // Above the route suitability floor let the Boss comparison decide.
          if(before.nodes.some((node,i)=>!(after.nodes[i]?.readiness+1e-9>=Math.min(.6,node.readiness))))continue;
          const next=projected(store,fitted),hybrid=double(next);
          const delta=Number(hybrid)-Number(oldDouble);
          const lostAA=[source,escort].filter((t,i)=>antiAirCutins(t).length&&
            !antiAirCutins(i?next:finisher.target).length).length;
          const lostLos=[...released,...entry.slots.filter((id,k)=>id!==fitted.slots[k])]
            .reduce((n,id)=>n+Number(master(id)?.api_saku||0),0);
          const gain=finisher.attack+(hybrid?power(store,next):0)-oldPower;
          // Keep one representative per role assignment and hybrid style;
          // permutations of identical gear must not crowd out a CLT exchange.
          const id=`${source.id}:${escort.id}:${hybrid}`;
          const score={scheme:trial,delta,lostAA,lostLos,gain,asw:attack.power+attack.penetration};
          if(!candidates.has(id)||compare(score,candidates.get(id))<0)candidates.set(id,score);
        }
      }
    }
  }
  function compare(a,b){return b.delta-a.delta||a.lostAA-b.lostAA||a.lostLos-b.lostLos||b.gain-a.gain||b.asw-a.asw;}
  return [...candidates.values()].sort(compare).slice(0,4).map(row=>row.scheme);
}

function finisherOrders(store,scheme,{profile,heldSlots=[],lockedPositions=new Map()}={}){
  const {ships}=scheme;
  if(!selection(ships,lockedPositions,profile))return [];
  const targets=ships.map(e=>projected(store,e));
  if(fleetSpecialAttacks(targets,ships).has(ships[0].id))return [];
  const fixed=new Set([ships[0].id,...lockedPositions.values()]);
  for(const h of heldSlots)if(h&&h.holdPosition!==false&&(h.pin||Object.keys(h.keep||{}).length))fixed.add(h.id);
  const free=targets.filter(t=>!fixed.has(t.id)).map(t=>{
    const type=Number(t.master.api_stype),bb=[8,9,10].includes(type);
    const strong=![7,11,13,14,18].includes(type)&&double(t);
    return {entry:ships.find(e=>e.id===t.id),bb,attack:strong?power(store,t):0};
  });
  const result=[];
  // Test both night power order and a battleship leading the second shelling
  // round. Keep all non-finishers in their original relative order.
  for(const dayFirst of [false,true]){
    const sorted=free.slice().sort((a,b)=>(dayFirst&&Number(b.bb)-Number(a.bb))||b.attack-a.attack);
    let i=0;
    const order=ships.map(e=>fixed.has(e.id)?e:sorted[i++].entry);
    if(order.every((e,j)=>e===ships[j])||result.some(s=>s.ships.every((e,j)=>e===order[j])))continue;
    result.push({...scheme,ships:order});
  }
  return result;
}
module.exports={finisherFits,finisherOrders};
