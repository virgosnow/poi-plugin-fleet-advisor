'use strict';
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {projectShip,lineOfSight}=require('../../domain/fleet/fleet_metrics');
const {combatBonuses}=require('../../domain/combat/equipment_bonuses');
const {nightAircraftKind}=require('../../domain/combat/ship_mechanisms');
const {losWindows}=require('../../domain/routes/route_plans');
const {snapshotMemo}=require('../../domain/fleet/equipment_planner');

const type=m=>m?.api_type?.[2];
const night=master=>nightAircraftKind({master,type:type(master)});
function legal(store,ship,k,item){
  try{return canEquip(store,ship,item.id,k)&&
    (!item.sourceShipId||item.sourceShipId===ship||acceptsOtherSlot(store,ship,item.id,k));}
  catch(_){return false;}
}
// Shortlist heuristic only. The route evaluator and matched combat samples
// decide whether any of these trades are worth making.
function strikeValue(m,item,capacity){
  if(![7,8].includes(type(m)))return 0;
  return ((m.api_raig||0)+(m.api_baku||0))*Math.sqrt(capacity)+
    1.5*((m.api_houg||0)+(m.api_houm||0))+(item.api_alv||0)+Math.sqrt(item.api_level||0);
}
function bonus(store,entry){
  const b=combatBonuses(store,projectShip(store,entry.id,entry));
  return b.known?1.5*(b.firePower+b.torpedo+b.bomber+b.accuracy):0;
}
function replace(scheme,changes){
  const ships=scheme.ships.slice();
  for(const {i,k,item} of changes){
    const ship=ships[i];
    ships[i]=k==='ex'?{...ship,ex:item.id}:{...ship,slots:ship.slots.with(k,item.id)};
  }
  return {...scheme,ships};
}

// For narrow scouting windows try another radar or trade a lookout for an
// AA gun, including expansion slots. Preserve radar class and AA/surface roles.
// Measure with the shared formula, including changes to companion bonuses.
function scoutRepairs(store,scheme,stock,holds){
  const gear=stock.filter(item=>[12,13,21].includes(type(item.master)));
  const repairs=[];
  for(const [i,entry] of scheme.ships.entries()){
    for(const k of [...entry.slots.keys(),'ex']){
      if(holds.get(entry.id)?.[k])continue;
      const id=k==='ex'?entry.ex:entry.slots[k];
      const old=store.const.$equips[store.info.equips[id]?.api_slotitem_id];
      if(![12,13,39].includes(type(old)))continue;
      const seen=new Set();
      for(const item of gear){
        const m=item.master,raw=store.info.equips[item.id],key=raw.api_slotitem_id+':'+raw.api_level;
        const lookout=type(old)===39;
        if(type(m)!==(lookout?21:type(old))||seen.has(key)||old.api_tyku>=2&&!(m.api_tyku>=2)||
          old.api_saku>=5&&!(m.api_saku>=5)||!legal(store,entry.id,k,item))continue;
        seen.add(key);
        repairs.push({i,k,item,value:(m.api_houm||0)+(m.api_houg||0)+(m.api_tyku||0)+Math.sqrt(raw.api_level||0)-
          (old.api_houm||0)-(old.api_houg||0)-(old.api_tyku||0)-Math.sqrt(store.info.equips[id].api_level||0)});
      }
    }
  }
  repairs.sort((a,b)=>b.value-a.value);
  // At most one secondary trade per ship. Try a single swap first, then
  // combine a radar adjustment with one lookout on another ship.
  const guns=repairs.filter(r=>type(r.item.master)===21);
  const bestGuns=guns.filter((r,i)=>guns.findIndex(g=>g.i===r.i)===i);
  const radars=repairs.filter(r=>type(r.item.master)!==21);
  return [...radars,...bestGuns].map(r=>[r]).concat(
    radars.flatMap(r=>bestGuns.filter(g=>g.i!==r.i).map(g=>[r,g])));
}

function strikeFits(store,base,inventory,heldSlots,paths,validate){
  const {scheme,route}=base,holds=new Map(heldSlots.filter(Boolean).map(s=>[s.id,s.keep]));
  const used=new Set(scheme.ships.flatMap(s=>s.slots.concat(s.ex??store.info.ships[s.id].api_slot_ex)));
  // Index only static plane properties. Recheck ownership, used instances
  // and slot legality on each fit, including interchangeable spare copies.
  const byRole=snapshotMemo(store,'strike.planes',inventory,()=>{
    const result={7:[],8:[]};
    for(const item of inventory){
      const role=type(item.master);
      if(role!==7&&role!==8)continue;
      const raw=store.info.equips[item.id];
      if(!Number.isFinite(raw.api_alv)||!Number.isFinite(raw.api_level))continue;
      result[role].push({item,raw,key:[raw.api_slotitem_id,raw.api_level,raw.api_alv].join(':')});
    }
    return result;
  });
  if(!byRole[7].length&&!byRole[8].length)return [];
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const changes=[];
  for(const [i,entry] of scheme.ships.entries()){
    if(!entry.slots.some((id,k)=>!holds.get(entry.id)?.[k]&&[6,7,8].includes(type(master(id)))))continue;
    const {ship,master:hull}=projectShip(store,entry.id,entry);
    const capacity=k=>Number(hull.api_maxeq?.[k]??ship.api_onslot?.[k]);
    const types=entry.slots.map((id,k)=>capacity(k)>0?type(master(id)):null);
    const missing=[7,8].filter(t=>!types.includes(t));
    let original;
    for(const [k,id] of entry.slots.entries()){
      const old=master(id),kind=types[k];
      if(holds.get(entry.id)?.[k]||![6,7,8].includes(kind)||night(old))continue;
      // Recover a missing FBA role from surplus fighters, never the last one.
      if(kind===6&&(missing.length!==1||types.filter(t=>t===6).length<2))continue;
      const role=kind===6?missing[0]:kind,slots=capacity(k),choices=[];
      const before=strikeValue(old,store.info.equips[id],slots);
      const seen=new Set();
      for(const {item,raw,key} of byRole[role]){
        if(used.has(item.id)||seen.has(key)||!legal(store,entry.id,k,item))continue;
        const m=item.master;
        seen.add(key);
        original??=bonus(store,entry);
        const gain=strikeValue(m,raw,slots)-before+bonus(store,{...entry,slots:entry.slots.with(k,item.id)})-original;
        if(gain>0)choices.push({i,k,item,role,gain});
      }
      choices.sort((a,b)=>b.gain-a.gain||a.item.id-b.item.id);
      // Reserve air-preserving and low-scout choices even when many elite
      // squadrons outrank them. Do not spend the budget on identical copies.
      const best=choices.slice(0,2);
      for(const stat of ['api_saku','api_tyku']){
        const reps=new Set();
        const order=stat==='api_saku'?1:-1;
        for(const c of choices.slice().sort((a,b)=>order*((a.item.master[stat]||0)-(b.item.master[stat]||0)))){
          const value=c.item.master[stat]||0;
          if(reps.has(value))continue;
          reps.add(value);best.push(c);
          if(reps.size===5)break;
        }
      }
      changes.push(...new Set(best));
    }
  }
  if(!changes.length)return [];
  changes.sort((a,b)=>b.gain-a.gain);
  const singles=changes.map(c=>[c]),pairs=[];
  for(const [n,a] of changes.entries())for(const b of changes.slice(n+1)){
    if(a.i===b.i&&a.k!==b.k&&a.role!==b.role)pairs.push([a,b]);
  }
  // Allocate distinct instances to the decks gaining most. Single-slot
  // and paired alternatives stay in contention if this full fit fails.
  const full=[],taken=new Set();
  for(const c of changes){
    if(full.some(a=>a.i===c.i&&(a.k===c.k||type(master(scheme.ships[c.i].slots[c.k]))===6&&a.role===c.role)))continue;
    const raw=store.info.equips[c.item.id];
    const item=!taken.has(c.item.id)?c.item:byRole[c.role].find(({item:p,raw:copy})=>
      !used.has(p.id)&&!taken.has(p.id)&&copy.api_slotitem_id===raw.api_slotitem_id&&copy.api_alv===raw.api_alv&&
      copy.api_level===raw.api_level&&legal(store,scheme.ships[c.i].id,c.k,p))?.item;
    if(item){full.push({...c,item});taken.add(item.id);}
  }
  // Alternate joint and individual proposals. An entire family of powerful
  // but low-AA pairs must not crowd out an upgrade that retains a fighter-bomber.
  pairs.sort(([a,b],[c,d])=>c.gain+d.gain-a.gain-b.gain);
  const sets=full.length>1?[full]:[];
  for(let n=0;n<Math.max(pairs.length,singles.length);n++){
    if(pairs[n])sets.push(pairs[n]);
    if(singles[n])sets.push(singles[n]);
  }
  const bounds=paths.flatMap(nodes=>losWindows(route,nodes));
  const fits=value=>{
    const scores=lineOfSight(store,value.ships.map(s=>projectShip(store,s.id,s))).rawScoresByCoefficient;
    return bounds.every(g=>g.windows.some(w=>scores?.[g.coefficient]>=w.lower&&scores[g.coefficient]<w.upper));
  };
  const rows=[],seen=new Set();
  let repairs,attempts=0;
  for(const set of sets.slice(0,96)){
    const key=set.map(c=>[c.i,c.k,c.item.id].join(':')).sort().join(',');
    if(seen.has(key))continue;
    seen.add(key);
    let value=replace(scheme,set);
    if(bounds.length&&!fits(value)){
      repairs??=scoutRepairs(store,scheme,inventory.filter(item=>!used.has(item.id)),holds);
      const repair=repairs.find(r=>fits(replace(value,r)));
      if(!repair)continue;
      value=replace(value,repair);
    }
    const row=validate(value);
    if(row)rows.push(row);
    if(rows.length===6||++attempts>=24)break;
  }
  return rows;
}
module.exports={strikeFits};
