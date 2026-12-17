'use strict';
const {reading}=require('../../domain/combat/asw_combat');
const {canEquip}=require('../../domain/fleet/equipment_rules');
const {airPower,projectShip}=require('../../domain/fleet/fleet_metrics');
const {routeAirMeets}=require('../../domain/routes/route_air');
const {fitAswLoadouts,multiAswArrival}=require('./asw_fitting');
const {airLoadout}=require('./air_fitting');
const {launcher,rate}=require('./air_raid_training');
const type=(store,id)=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]);
const stype=(store,entry)=>Number(store.const.$ships[store.info.ships[entry.id].api_ship_id].api_stype);

// One launcher per unprotected hull, allocating scarce copies by actual
// improvement in barrage rate. Never displace engines, radar or other roles.
function barrage(store,scheme,inventory,held){
  const used=new Set(scheme.ships.flatMap(e=>e.slots.concat(e.ex)));
  const stock=inventory.filter(item=>launcher(item)&&!used.has(item.id));
  if(!stock.length)return scheme;
  const choices=[];
  for(const entry of scheme.ships){
    if(held.get(entry.id)?.ex||store.info.ships[entry.id].api_slot_ex===0||
      entry.ex>0&&type(store,entry.ex)!==21||rate(store,entry)!==undefined)continue;
    for(const item of stock){
      try{if(!canEquip(store,entry.id,item.id,'ex'))continue;}catch(_){continue;}
      const trial={...entry,ex:item.id},gain=rate(store,trial);
      if(gain>0)choices.push({trial,gain});
    }
  }
  const replacements=new Map();
  for(const {trial} of choices.sort((a,b)=>b.gain-a.gain)){
    if(replacements.has(trial.id)||used.has(trial.ex))continue;
    replacements.set(trial.id,trial);used.add(trial.ex);
  }
  return replacements.size?{...scheme,ships:scheme.ships.map(e=>replacements.get(e.id)||e)}:scheme;
}

// Only expose spare aviation battleship slots to the normal air fitter. It
// otherwise protects AP shells and could take the new sonars back instead.
// Buy one slot at a time; retain both main guns, spotting and special radar.
function restoreCover(store,scheme,inventory,held,scores,goal){
  const meets=value=>routeAirMeets(airPower(store,value.ships.map(e=>projectShip(store,e.id,e))),scores.routeAirReference,goal);
  if(goal==='ignore'||meets(scheme)!==false)return scheme;
  const options=[];
  for(const entry of scheme.ships){
    if(stype(store,entry)!==10)continue;
    for(const [slot,id] of entry.slots.entries()){
      if(held.get(entry.id)?.[slot]||id>0&&![19,21,27,39].includes(type(store,id)))continue;
      options.push({id:entry.id,slot,shell:type(store,id)===19});
    }
  }
  const fitSlot=(current,{id,slot})=>{
    const draft={...current,ships:current.ships.map(e=>e.id===id?{...e,slots:e.slots.map((v,k)=>k===slot?-1:v)}:e)};
    const locks=draft.ships.map(e=>({id:e.id,keep:Object.fromEntries(e.slots.map((_,k)=>[k,e.id!==id||k!==slot]))}));
    const fit=airLoadout(store,draft,inventory,scores.airGoalRequired,scores.routeAirReference,goal,locks);
    return fit?.ships.find(e=>e.id===id)?.slots[slot]>0?fit:null;
  };
  // Do not commit the flagship's AP shell to a weak floatplane if a single
  // carrier fighter on another hull can already cover the whole journey.
  let best=null;
  for(const option of options.sort((a,b)=>a.shell-b.shell)){
    const fit=fitSlot(scheme,option);if(!fit)continue;
    if(meets(fit))return fit;
    const power=airPower(store,fit.ships.map(e=>projectShip(store,e.id,e))).min;
    if(!best||power>best.power)best={fit,power,option};
  }
  if(best)for(const option of options){
    if(option===best.option)continue;
    const fit=fitSlot(best.fit,option);
    if(fit&&meets(fit))return fit;
  }
  return scheme;
}

function merit(store,scheme){
  let openings=0,pairs=0,power=0,protection=0;
  for(const entry of scheme.ships){
    const attack=reading(store,entry);
    if(attack.status==='known'&&attack.opening){
      openings++;pairs+=Number(attack.synergy>1);power+=Math.min(170,attack.power);
    }
    protection+=rate(store,entry)||0;
  }
  return {openings,pairs,protection,power};
}

// Keep the incumbent when no verified improvement is available. The special
// attack proxy includes raw firepower, which can fall when trading one shell
// for fighter cover; check the actual attack and participants, not that proxy.
function bestRefit(store,base,inventory,{profile,heldSlots=[],goal='superiority',scoreFor,evaluate}){
  if(!multiAswArrival(profile))return null;
  const held=new Map(heldSlots.filter(Boolean).map(e=>[e.id,e.keep||{}]));
  const escorts=new Set(base.scheme.ships.filter(e=>[1,2,3,4,21,22].includes(stype(store,e))).map(e=>e.id));
  const scores=scoreFor(base),start=barrage(store,base.scheme,inventory,held);
  const fits=fitAswLoadouts(store,start,inventory,{profile,escorts,heldSlots,arrival:true});
  if(start!==base.scheme)fits.push(start);
  const old=merit(store,base.scheme),seen=new Set([JSON.stringify(base.scheme.ships)]);
  let best=null,bestRank=0;
  for(const fit of fits){
    const proposal=restoreCover(store,fit,inventory,held,scores,goal),key=JSON.stringify(proposal.ships);
    if(seen.has(key))continue;seen.add(key);
    const trial=evaluate(proposal);if(!trial)continue;
    const next=scoreFor(trial);
    if(next.airRankingTier<scores.airRankingTier||next.airGoalShortfall>scores.airGoalShortfall||
      next.openingTorpedoCount<scores.openingTorpedoCount||next.aswCombat?.readiness<scores.aswCombat?.readiness||
      scores.specialAttack.bonus>0&&(scores.specialAttack.label!==next.specialAttack.label||
        JSON.stringify(scores.specialAttack.participants)!==JSON.stringify(next.specialAttack.participants)))continue;
    const value=merit(store,trial.scheme);
    if(value.openings<old.openings||value.pairs<old.pairs||value.protection<old.protection)continue;
    const gain=(value.openings-old.openings)*100+(value.pairs-old.pairs)*10+(value.protection-old.protection);
    if(gain<=0)continue;
    const rank=gain+value.power/10000;
    if(rank>bestRank){best=trial;bestRank=rank;}
  }
  return best;
}
// Outside the adaptive quest pilot, compare the same two equipped fleets on
// a single verified journey. Missing evidence and ties keep the incumbent.
function improvesArrival(store,base,trial,nodes,landBases){
  if(!trial||!nodes?.length)return false;
  const {assessComparison}=require('../../application/combat_assessment');
  const completed=row=>{
    const report={valid:true,scheme:row.scheme,route:row.route,metrics:{airPower:row.route.airControl?.fleetAirPower}};
    const result=assessComparison({store,report,option:{nodes},landBases,samples:64});
    const journeys=result?.diagnostics?.journeys;
    return result?.status==='estimated'&&journeys?.samples===64?journeys.completed:null;
  };
  const before=completed(base);
  return Number.isFinite(before)&&before<64&&completed(trial)>before;
}
module.exports={bestRefit,improvesArrival};
