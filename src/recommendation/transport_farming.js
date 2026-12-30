'use strict';
// A task-specific ranking policy for the single encounter on 2-2 B. Aircraft
// loss is the existing conservative route envelope, never a measured average.
// Fleet patterns and the small-slot tradeoff: https://kancolle-kuukan.com/new-bashicru/
// A-point recovery is conditional on continuing after B; no amount is granted
// merely for reaching B. https://wikiwiki.jp/kancolle/南西諸島海域/2-2
const resourceRoutes=require('./resource_routes');
const {canEquip,acceptsOtherSlot}=require('../domain/fleet/equipment_rules');
const keys=new Set(['2-2-transport-carriers','2-2-transport-aviation-battleships']);
const applies=option=>keys.has(option?.id);
const normalize=value=>String(value||'').normalize('NFKC').replace(/\s/g,'');
// The normal-node list differs from equipment categories and from 7-4. In
// particular, tank-bearing variants such as the 11th Regiment, M4A1 DD,
// Chi-Ha and Panzer III give no normal resource-node bonus.
const landingNames=new Set(['大発動艇','大発動艇(八九式中戦車＆陸戦隊)','特大発動艇','装甲艇(AB艇)','武装大発',
  '大発動艇(II号戦車／北アフリカ仕様)','特大発動艇＋一式砲戦車','特二式内火艇','特四式内火艇','特四式内火艇改',
  '大発動艇(R35＆フランス兵)'].map(normalize));
function resourceKind(master){
  const name=normalize(master?.api_name),type=Number(master?.api_type?.[2]);
  if(type===30&&name==='ドラム缶(輸送用)')return 'drum';
  return [24,46].includes(type)&&landingNames.has(name)?'landing':null;
}
function recovery(store,scheme){
  let drums=0,landing=0;
  for(const entry of scheme?.ships||[])for(const id of [...(entry.slots||[]),entry.ex]){
    const kind=resourceKind(store.const.$equips[store.info.equips[id]?.api_slotitem_id]);
    if(kind==='drum')drums++;if(kind==='landing')landing++;
  }
  const bonus=Math.floor(drums*1.5+landing*2);
  return {drums,landing,bonus,min:10+bonus,max:20+bonus,conditional:true};
}
function variants(store,scheme,inventory,heldSlots=[],limit=16){
  const locks=new Map(heldSlots.filter(Boolean).map(entry=>[entry.id,entry.keep||{}]));
  const type=id=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]);
  const items=inventory.filter(item=>resourceKind(item.master)).sort((a,b)=>
    Number(resourceKind(b.master)==='landing')-Number(resourceKind(a.master)==='landing')||a.id-b.id);
  const copy=value=>({...value,ships:value.ships.map(ship=>({...ship,slots:ship.slots.slice()}))});
  const current=copy(scheme),proposals=[],seen=new Set();
  const positions=current.ships.flatMap((entry,index)=>[...entry.slots.map((id,slot)=>({index,slot,id})),{index,slot:'ex',id:entry.ex}])
    .filter(({index,slot,id})=>!locks.get(current.ships[index].id)?.[slot]&&(id<=0||[1,2,3,4,5,7,8,32,57,58].includes(type(id))))
    .sort((a,b)=>Number(a.id>0)-Number(b.id>0)||Number([7,8,57,58].includes(type(a.id)))-Number([7,8,57,58].includes(type(b.id))));
  const place=(base,pos)=>{
    const next=copy(base),entry=next.ships[pos.index],old=pos.slot==='ex'?entry.ex:entry.slots[pos.slot],oldType=type(old);
    const ship=store.info.ships[entry.id],master=store.const.$ships[ship?.api_ship_id],stype=Number(master?.api_stype);
    // Keep opening attacks and at least one attack aircraft per carrier.
    if([13,14].includes(stype)&&[5,32].includes(oldType)&&entry.slots.filter(id=>[5,32].includes(type(id))).length<=1)return null;
    if([7,11,18].includes(stype)&&[7,8,57,58].includes(oldType)&&entry.slots.filter(id=>[7,8,57,58].includes(type(id))).length<=1)return null;
    const used=new Set(next.ships.flatMap(row=>[...row.slots,row.ex]).filter(id=>id>0));
    const item=items.find(candidate=>{
      if(used.has(candidate.id))return false;
      try{return canEquip(store,entry.id,candidate.id,pos.slot)&&(!candidate.sourceShipId||candidate.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,candidate.id,pos.slot));}catch(_){return false;}
    });
    if(!item)return null;
    if(pos.slot==='ex')entry.ex=item.id;else entry.slots[pos.slot]=item.id;
    return next;
  };
  const add=next=>{if(!next)return;const key=JSON.stringify(next.ships);if(!seen.has(key)){seen.add(key);proposals.push(next);}};
  // Retain independent slots, then several progressive combinations. Starting
  // at different positions prevents one weak early swap from hiding a safe
  // group, while still trying more than two cargo items on larger fleets.
  const usable=positions.map(pos=>({pos,first:place(scheme,pos)})).filter(row=>row.first);
  for(const row of usable){add(row.first);if(proposals.length>=Math.min(limit,10))break;}
  for(let start=0;start<Math.min(4,usable.length)&&proposals.length<limit;start++){
    let progressive=copy(scheme),placed=0;
    for(let i=start;i<usable.length&&proposals.length<limit;i++){
      const next=place(progressive,usable[i].pos);if(!next)continue;
      progressive=next;if(++placed>=2)add(copy(progressive));
      if(placed>=6)break;
    }
  }
  // Finally fill remaining slots with independent pairs.
  for(let i=0;i<usable.length;i++){
    const first=usable[i].first;
    for(let j=i+1;j<usable.length;j++){add(place(first,usable[j].pos));if(proposals.length>=limit)return proposals.slice(0,limit);}
  }
  return proposals.slice(0,limit);
}
function aircraftLoss(route,scores){
  const air=route?.airControl?.fleetAirPower,slots=air?.slots;
  if(air?.status!=='range'||!Array.isArray(slots)||slots.some(slot=>slot.unknown||!Number.isFinite(slot.planes?.[1])))return null;
  const aircraft=slots.filter(slot=>[6,7,8,11,45,56,57].includes(Number(slot.aircraftType))&&slot.planes?.[1]>0);
  if(!aircraft.length)return 0;
  const paths=scores?.routeAirEstimate?.status==='estimated'?scores.routeAirEstimate.paths:null;
  if(!paths?.length)return null;
  const losses=paths.map(path=>{
    const remaining=new Map();
    for(const step of path.steps||[])for(const row of step.aircraft||[])
      if(Number.isFinite(row.planes?.[0]))remaining.set(`${row.shipId}:${row.slot}`,row.planes[0]);
    // Ordinary reports include strike aircraft but omit fighters. On this
    // single air battle the enemy has no aircraft: when air power is positive,
    // its existing supremacy stage-one envelope is floor(planes*7/120).
    const step=path.steps?.length===1?path.steps[0]:null;
    const node=scores?.routeAirReference?.nodes?.find(row=>row.id===step?.node);
    for(const slot of aircraft){
      const key=`${slot.shipId}:${slot.slot}`;
      if(!remaining.has(key)&&[6,45].includes(Number(slot.aircraftType))&&step?.before?.min>0&&node?.enemyAirPower===0)
        remaining.set(key,slot.planes[1]-Math.floor(slot.planes[1]*7/120));
    }
    if(aircraft.some(slot=>!remaining.has(`${slot.shipId}:${slot.slot}`)))return null;
    return aircraft.reduce((sum,slot)=>sum+Math.max(0,slot.planes[1]-remaining.get(`${slot.shipId}:${slot.slot}`)),0)*5;
  });
  return losses.every(Number.isFinite)?Math.max(...losses):null;
}
function aircraftSortieCost(route,scores){
  const bauxite=aircraftLoss(route,scores);
  const exposure=(route?.airControl?.fleetAirPower?.slots||[]).filter(slot=>[6,7,8,11,45,56,57].includes(Number(slot.aircraftType)))
    .reduce((sum,slot)=>sum+(Number(slot.planes?.[1])||0),0);
  return {bauxite,airReference:bauxite??exposure*.25};
}
function estimate(store,scheme,route,option,scores){
  if(!applies(option))return null;
  const nodes=option.nodes||[],cost=resourceRoutes.pathCost(store,scheme,route.area,nodes);
  const {bauxite,airReference}=aircraftSortieCost(route,scores);
  const aPoint=recovery(store,scheme);
  // This weight is a ranking preference for repeat sorties, not an exchange
  // rate. Unknown aircraft losses do not become a claimed zero-cost outcome.
  const estimatedFuel=Number.isFinite(cost.fuel)?cost.fuel:0,estimatedAmmo=Number.isFinite(cost.ammo)?cost.ammo:0;
  return {fuel:cost.fuel,ammo:cost.ammo,bauxite,aPoint,basis:bauxite===null?'aircraft exposure':'conservative aircraft-loss envelope',
    penalty:(estimatedFuel+estimatedAmmo*.5+(airReference-aPoint.bonus)*2)*1000};
}
const farming=require('./farming_combat');
const objectives={objectiveEnemyIds:[1513,1526]};
function combatReference(store,scheme,route,profile,landBases,session=farming.createSession(),samples=farming.SCREEN){
  return session.measure(store,scheme,route,profile,landBases,objectives,samples,({journeys:j,target:t})=>{
    if(!t?.visits||!Number.isFinite(t.fleetDamage)||!Number.isFinite(t.severe)||!t.objective?.seen)return null;
    return {damage:t.fleetDamage,severe:t.severe/t.visits,samples:j.samples,completed:j.completed,
      transport:t.objective.sunk/t.objective.seen,clear:t.objective.allSunk/t.visits,
      sunk:t.objective.sunk,seen:t.objective.seen,allSunk:t.objective.allSunk,visits:t.visits};
  });
}
function choose(readings){
  // 2-2 B measures transports sunk and the chance to clear both in one visit.
  const value=r=>r.rank+r.combat.transport*200000+r.combat.clear*300000-r.combat.severe*60000;
  return farming.ranked(readings)??farming.comparable(readings)?.sort((a,b)=>value(b)-value(a)||b.rawRank-a.rawRank);
}
function preservesCombat(before,after){
  return !!before&&!!after&&before.visits===after.visits&&before.seen===after.seen&&
    after.sunk>=before.sunk&&after.allSunk>=before.allSunk&&after.severe<=before.severe+(before.samples>=farming.COMPARISON ? .02 : .125);
}
module.exports={applies,aircraftLoss,aircraftSortieCost,recovery,resourceKind,variants,estimate,combatReference,choose,preservesCombat};
