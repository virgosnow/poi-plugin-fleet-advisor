'use strict';

const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const combat=require('../../application/combat_assessment');
const baseCombat=require('../../application/land_base_combat_choice');
const {flags}=require('../../domain/combat/installation_attack');
const land=require('../land_base');
const plans=require('../../domain/routes/route_plans');

const type=m=>m?.api_type?.[2];
const midget=m=>type(m)===22;
const amphibian=m=>type(m)===46;
const tank=m=>type(m)===24&&flags(m).some(tag=>['army','regiment','m4','chiha','chihaKai','africa2'].includes(tag));
const mediumGun=m=>type(m)===2;
const highAngle=m=>type(m)===1&&m.api_type[3]===16;
const airRadar=m=>[12,13].includes(type(m))&&m.api_tyku>=2;
const sonar=m=>type(m)===14;
const projector=m=>type(m)===15;
const fighter=m=>type(m)===45;
const stat=(m,key)=>Number(m[key]||0);
const role=(accept,score)=>({accept,score});
const gunRole=role(mediumGun,m=>20*Number([139,407].includes(m.api_id))+stat(m,'api_houg')+stat(m,'api_houm'));
const aaGun=role(highAngle,m=>stat(m,'api_tyku')+stat(m,'api_houm'));
const radar=role(airRadar,m=>stat(m,'api_tyku')+stat(m,'api_houm')+10*Number(m.api_id===307));
const asw=m=>stat(m,'api_tais')+stat(m,'api_houm');
const lightCruiser=[role(midget,m=>stat(m,'api_raig')),role(amphibian,()=>1),gunRole,gunRole];
const groundEscort=[role(sonar,asw),role(tank,m=>Number(m.api_id===166)),role(projector,asw)];
const airEscort=[aaGun,aaGun,radar];

// Work from the ordinary fitted fleet. Reserve every other ship's instances,
// expansions and locked slots while fitting one role. An incomplete package
// leaves that ship's original equipment available to the comparison.
function escortLoadout(store,scheme,inventory,holds=[]){
  const held=new Map(holds.filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const used=new Set(scheme.ships.flatMap(h=>[...h.slots,h.ex]).filter(id=>id>0));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const ships=scheme.ships.map(ship=>{
    const hull=store.const.$ships[store.info.ships[ship.id].api_ship_id],keep=held.get(ship.id)||{};
    let roles;
    if(hull.api_stype===3)roles=lightCruiser;
    if(hull.api_stype===2)roles=hull.api_ctype===91?airEscort:groundEscort;
    if(hull.api_stype===17){
      // Keep the first landing tank and all existing fighters. Replace a
      // rocket or a free slot with one more fighter in a nonempty plane slot.
      const replaceable=ship.slots.map((id,k)=>({id,k,planes:hull.api_maxeq?.[k]||0}))
        .filter(({id,k,planes})=>!keep[k]&&planes>0&&(id<=0||flags(master(id)).some(tag=>['wg','rocket','rocketConcentrated'].includes(tag))))
        .sort((a,b)=>b.planes-a.planes);
      const k=replaceable[0]?.k;
      if(k>=0){roles=Array(k+1).fill(null);roles[k]=role(fighter,m=>stat(m,'api_tyku'));}
    }
    if(!roles||roles.length>ship.slots.length)return ship;
    const reserved=new Set(used),slots=ship.slots.slice();
    roles.forEach((task,k)=>{if(task&&!keep[k])reserved.delete(slots[k]);});
    for(const [k,task] of roles.entries()){
      if(!task)continue;
      if(keep[k]){
        if(!master(slots[k])||!task.accept(master(slots[k])))return ship;
        continue;
      }
      let best=null,bestScore=-Infinity;
      for(const item of inventory){
        if(reserved.has(item.id)||!task.accept(item.master)||!canEquip(store,ship.id,item.id,k)||
          item.sourceShipId&&item.sourceShipId!==ship.id&&!acceptsOtherSlot(store,ship.id,item.id,k))continue;
        const owned=store.info.equips[item.id];
        const score=task.score(item.master)+Number(owned.api_level||0)*0.15+Number(owned.api_alv||0)*0.1;
        if(score>bestScore||score===bestScore&&item.id===slots[k]){bestScore=score;best=item;}
      }
      if(!best)return ship;
      slots[k]=best.id;reserved.add(best.id);
    }
    for(const id of ship.slots)used.delete(id);
    for(const id of slots)if(id>0)used.add(id);
    return {...ship,slots};
  });
  return {...scheme,ships};
}

// Each paired comparison uses the same enemy scenarios. The denominator
// includes sorties stopped before N. A fit that loses routing is ineligible.
function taskReading(store,report,option,bases){
  let wins=0,arrivals=0,samples=0,seed=75938212;
  for(let batch=0;batch<32;batch++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const {diagnostics:d}=combat.assessCombat({store,report,option,landBases:bases,seed,samples:64,timeBudgetMs:1600});
    if(d?.branchUncertain||d?.journeys?.samples!==64||d.target?.id!=='N'||!Number.isInteger(d.target.aOrBetter))return null;
    wins+=d.target.aOrBetter;arrivals+=d.target.visits;samples+=d.journeys.samples;
  }
  return {wins,arrivals,samples};
}
function splitForward(proposal){
  const active=proposal.bases.filter(b=>b.mode===1&&b.targets?.some(Boolean));
  if(active.length!==1||active[0].targetsLocked)return null;
  return {...proposal,bases:proposal.bases.map(b=>b===active[0]?{...b,targets:['K','J']}:b)};
}
function chooseEscortPlan(store,option,original,escort,bases){
  const path=plans.fleetPaths(original.route,option);
  if(path.length!==1||path[0].at(-1)!=='N'||plans.optionPlanning(original.route,option).chance.min!==1)return null;
  const routeNodes=path[0],selectBases=baseCombat.createLandBaseCombatSelector(),comparisons=[];
  let best=null;
  for(const row of [original,escort].filter(Boolean)){
    const report={scheme:row.scheme,route:row.route,valid:true,metrics:{airPower:row.route.airControl?.fleetAirPower}};
    if(plans.optionPlanning(row.route,option).chance.min!==1||JSON.stringify(plans.fleetPaths(row.route,option))!==JSON.stringify(path))continue;
    const proposals=[];
    if(bases?.length){
      const options={area:'6-4',scheme:row.scheme,routeNodes};
      const proposed=land.recommendLandBases(store,{...options,bases});
      const ordinary=selectBases({store,report,option,proposal:proposed}).proposal;
      proposals.push(ordinary,{bases,warnings:[]});
      if(routeNodes.includes('K')&&routeNodes.includes('J')){
        for(const p of proposals.slice()){const split=splitForward(p);if(split)proposals.push(split);}
      }
    }else proposals.push(null);
    const seen=new Set();
    for(const proposal of proposals){
      const key=JSON.stringify(proposal?.bases);if(seen.has(key))continue;seen.add(key);
      if(proposal&&!land.validatePlan(store,{area:'6-4',scheme:row.scheme,bases:proposal.bases}).valid)continue;
      const reading=taskReading(store,report,option,proposal?.bases);
      if(!reading){if(!best&&row===original)return null;continue;}
      comparisons.push({escort:row!==original,targets:proposal?.bases.filter(b=>b.targets?.some(Boolean)).map(b=>b.targets)||[],...reading});
      if(!best||reading.wins>best.questPlan.wins||reading.wins===best.questPlan.wins&&reading.arrivals>best.questPlan.arrivals)
        best={...row,questPlan:{code:'B170',...reading,proposal}};
    }
  }
  if(best)best.questPlan.comparisons=comparisons;
  return best;
}

module.exports={escortLoadout,chooseEscortPlan};
