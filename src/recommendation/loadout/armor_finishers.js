'use strict';
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const {canEquip,acceptsOtherSlot,assignNormalSlots}=require('../../domain/fleet/equipment_rules');
const {surfaceModes,fixedTerm,hullStat}=require('../../domain/combat/night_cutin');
const {sortieMultiplier}=require('../../domain/combat/sortie_bonus');
const {specialAttackCores}=require('../../domain/combat/special_attacks');
const {equipmentForFleet}=require('./equipment_borrowing');
const {emptyLoadout}=require('./loadout_policy');
const {fitGuideStrategy}=require('../fitting');

function potential(row,area,node,flagship){
  const t={master:row.master,ship:row.ship};
  const base=(hullStat(t,'api_houg',0)||0)+(hullStat(t,'api_raig',1)||0);
  if(flagship!==undefined)return (base+34)*sortieMultiplier(area,node,row.master)*(fixedTerm(row,flagship).term||0);
  const term=fixedTerm({...t,items:[]},false).term||0;
  return (base+34)*sortieMultiplier(area,node,row.master)*(1+Math.min(term,122)/122);
}

// Compare a single finisher and a package, without enumerating the power set.
// Lock propulsion, aircraft, midget subs, cargo, expansion slots and manual
// choices. An optional third torpedo costs daytime utility, so only the
// simulation of the whole journey can justify taking it.
function torpedoFits(store,scheme,stock,{heldSlots=[],area,node,armor,gunPairs=false}){
  const reserved=new Set(scheme.ships.flatMap(h=>h.slots.concat(h.ex)));
  const locks=new Map(heldSlots.filter(Boolean).map(h=>[h.id,h.keep]));
  const power=i=>Number(i.master.api_raig||0)+Math.sqrt(store.info.equips[i.id]?.api_level||0);
  const pool=stock.filter(i=>i.master?.api_type?.[2]===5&&!reserved.has(i.id))
    .sort((a,b)=>power(b)-power(a)||a.id-b.id);
  if(!pool.length)return [];
  const eligible=[];
  for(const [index,h] of scheme.ships.entries()){
    const t=projectShip(store,h.id,h);
    if(![2,3,4,5,6,21].includes(t.master.api_stype))continue;
    const free=[];
    let count=0;
    for(const [k,id] of h.slots.entries()){
      const type=store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2];
      if(type===5)count++;
      if(locks.get(h.id)?.[k])continue;
      if(gunPairs?[1,2,4].includes(type):id<=0||[1,2,4,12,13,14,15,21,39,40,93].includes(type))free.push(k);
    }
    if(count>=2||count+free.length<2)continue;
    // On an already fitted winner, challenge one gun pair at a time.
    // Keep sonar, radar, scouts and propulsion, and leave the other
    // finishers on their existing double attack or cut-in recipe.
    if(gunPairs&&(count||!surfaceModes(t).some(m=>m.id==='doubleAttack')))continue;
    const score=potential(t,area,node,gunPairs?index===0:undefined);
    eligible.push({index,h,free,count,score});
  }
  eligible.sort((a,b)=>b.score-a.score||b.index-a.index);
  const ships=scheme.ships.slice(),out=[];
  let changed=0;
  for(const {h,index,free,count} of eligible){
    const slots=h.slots.slice(),added=[];
    let arranged=null;
    for(const k of free){
      if(count+added.length>=(!gunPairs&&armor>=200&&free.length+count>=3?3:2))break;
      let placement=null;
      const item=pool.find(i=>{
        if(reserved.has(i.id)||added.includes(i.id))return false;
        try{
          if(!arranged&&canEquip(store,h.id,i.id,k)&&(!i.sourceShipId||i.sourceShipId===h.id||acceptsOtherSlot(store,h.id,i.id,k)))return true;
          // Keep logical replacement positions separate from assignment so
          // a third torpedo cannot overwrite gear moved by the second.
          placement=assignNormalSlots(store,h,slots.with(k,i.id),{keep:locks.get(h.id),
            movable:id=>id<=0||[1,2,4,5,17,22,33,39].includes(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2])});
          return !!placement;
        }
        catch(_){return false;}
      });
      if(item){slots[k]=item.id;added.push(item.id);arranged=placement;}
    }
    if(count+added.length<2)continue;
    const fitted={...h,slots:arranged||slots};
    if(!surfaceModes(projectShip(store,h.id,fitted)).some(m=>m.id==='torpedoDouble'))continue;
    if(gunPairs){
      out.push({...scheme,ships:ships.with(index,fitted)});
      if(out.length===2)break;
      continue;
    }
    ships[index]=fitted;
    for(const id of added)reserved.add(id);
    if(++changed===1)out.push({...scheme,ships:ships.slice()});
    if(changed===3)break;
  }
  if(changed>1)out.push({...scheme,ships});
  return out;
}

// One alternate hull group. Use the normal availability, route, quest,
// equipment and positioning checks; never force a specific map or ship ID.
function salvoFleet(store,base,{roster,inventory,automaticFilters,lockedIds,lockedPositions,heldSlots=[],option,area,node,fit}){
  if(!roster||base.ships.length!==6||lockedIds.size||lockedPositions.size)return null;
  const lookup=new Map(roster.map(row=>[row.id,row]));
  const rows=base.ships.map(h=>lookup.get(h.id));
  if(rows.some(r=>!r))return null;
  const battleship=r=>[8,9,10].includes(r.stype);
  let escorts=rows.filter(r=>!battleship(r));
  if(escorts.length!==4){
    if(!option.fallback)return null;
    const cv=rows.find(r=>[11,18].includes(r.stype)),cl=rows.find(r=>r.stype===3);
    const dd=rows.filter(r=>r.stype===2);
    if(!cv||!cl||dd.length<2)return null;
    escorts=[cv,cl,...dd.slice(0,2)];
  }
  const destroyers=roster.filter(r=>r.stype===2).map(row=>({row,score:potential(row,area,node)}))
    .sort((a,b)=>b.score-a.score||a.row.id-b.row.id);
  let next=0;
  escorts=escorts.map(r=>r.stype===2?destroyers[next++]?.row||r:r);
  const cores=specialAttackCores(roster,{night:false}).filter(c=>c.length===2&&c.every(battleship));
  for(const pair of cores.slice(0,3)){
    const fleet=[...pair,...escorts];
    if(new Set(fleet.map(r=>r.id)).size!==fleet.length)continue;
    const stock=equipmentForFleet(inventory,fleet,automaticFilters);
    const empty=emptyLoadout(store,{fleet:base.fleet,ships:fleet},heldSlots);
    const strategy=option.strategy||{minimumSpeed:'fast'};
    const draft=fitGuideStrategy(store,empty,stock,{strategy},heldSlots);
    if(!draft)continue;
    const result=fit(fleet,draft);
    if(result?.row.scores.specialAttack?.bonus>0)return result;
  }
  return null;
}
// Give one named bonus hull a direct comparison without replacing the
// original roster or multiplying the bonus a second time in battle.
function historicalFleet(store,base,{roster,inventory,automaticFilters,lockedIds,lockedPositions,heldSlots=[],option,area,node,fit}){
  if(!roster||lockedIds.size||lockedPositions.size||heldSlots.some(h=>h&&Object.values(h.keep||{}).some(Boolean)))return null;
  const lookup=new Map(roster.map(r=>[r.id,r])),rows=base.ships.map(s=>lookup.get(s.id));
  if(rows.some(r=>!r))return null;
  const occupied=new Set(rows.map(r=>r.id)),best=[];
  for(const row of roster){
    if(occupied.has(row.id)||row.available===false||![2,3,5,6].includes(row.stype))continue;
    const bonus=sortieMultiplier(area,node,row.master);
    if(bonus<=sortieMultiplier(area,node,{api_stype:row.stype}))continue;
    for(const [index,current] of rows.entries()){
      if(current.stype!==row.stype||sortieMultiplier(area,node,current.master)>=bonus)continue;
      const fleet=rows.slice();fleet[index]=row;
      if(require('../context').hasDuplicateShipFamily(fleet))continue;
      best.push({fleet,score:potential(row,area,node)-potential(current,area,node)});
    }
  }
  for(const {fleet} of best.sort((a,b)=>b.score-a.score).slice(0,2)){
    const stock=equipmentForFleet(inventory,fleet,automaticFilters);
    const empty=emptyLoadout(store,{fleet:base.fleet,ships:fleet},heldSlots);
    const draft=fitGuideStrategy(store,empty,stock,{strategy:option.strategy||(option.fallback?{minimumSpeed:'fast'}:undefined)},heldSlots);
    if(!draft)continue;
    const candidate=fit(fleet,draft);
    if(candidate)return candidate;
  }
  return null;
}
module.exports={torpedoFits,salvoFleet,historicalFleet};
