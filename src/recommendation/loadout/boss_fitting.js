'use strict';
const progress=require('../boss_progress');
const plans=require('../../domain/routes/route_plans');
const {LANDING_CRAFT_IDS}=require('../../domain/routes/normal_routes');
const {routeGroundTargets}=require('../../domain/combat/installation_attack');
const {surfaceModes}=require('../../domain/combat/night_cutin');
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const PLAIN_DAIHATSU=68;

// Only the matched Boss comparison uses this guard. Resource runs and
// transport farming have their own objectives. Recheck the actual branches
// without one carrier, since a rule mentioning drums may not apply here.
function needsCarrier(route,option,id,flag){
  const without={...route,ships:route.ships.map(ship=>ship.instanceId===id?{...ship,[flag]:false}:ship)};
  if(!plans.fleetRequirementAssessment(without,option).eligible)return true;
  return plans.optionPlanning(route,option).branches.some(({nodes,chance})=>{
    if(!chance.max)return false;
    const next=plans.planningPath(without,nodes,{allowTentative:false,includeLosRequirements:false}).chance;
    return next.min<chance.min||next.max<chance.max;
  });
}

function hasRedundantCargo(store,{scheme,route,profile},option,holds,questMatches){
  if(require('../../domain/combat/sortie_goal').gaugeGoal(route,option.nodes?.at(-1))==='transport')return false;
  const masterId=id=>Number(store.info.equips[id]?.api_slotitem_id);
  const type=id=>Number(store.const.$equips[masterId(id)]?.api_type?.[2]);
  for(const ship of scheme.ships){
    const ids=ship.slots.concat(ship.ex);
    for(const [i,id] of ids.entries()){
      if(!(id>0))continue;
      const drum=type(id)===30;
      // Only plain Daihatsu on surface routes. Do not classify specialized
      // landing craft, tanks or other equipment by their raw panel stats.
      if(!drum&&(masterId(id)!==PLAIN_DAIHATSU||type(id)!==24||routeGroundTargets(profile).length))continue;
      const slot=i===ship.slots.length?'ex':i;
      if(holds?.find(h=>h?.id===ship.id)?.keep?.[slot])continue;
      if(questMatches){
        const stripped={...ship,slots:ship.slots.slice()};
        if(slot==='ex')stripped.ex=-1;else stripped.slots[slot]=-1;
        if(!questMatches({...scheme,ships:scheme.ships.map(s=>s===ship?stripped:s)}))continue;
      }
      // Multiple copies on one hull still count as a single carrier.
      if(ids.some((other,k)=>k!==i&&(drum?type(other)===30:LANDING_CRAFT_IDS.has(masterId(other)))))return true;
      if(drum&&surfaceModes(projectShip(store,ship.id,ship)).some(m=>m.id==='torpedoDrumSkilled'))continue;
      if(!needsCarrier(route,option,ship.id,drum?'drumEquipped':'landingCraftEquipped'))return true;
    }
  }
  return false;
}

function nightDoubles(store,row){
  return row.scheme.ships.filter(ship=>
    surfaceModes(projectShip(store,ship.id,ship)).some(mode=>mode.id==='doubleAttack')).length;
}

// Compare against the incumbent's best dispatch only after exact ranking.
// A tolerance inside the sort comparator would make the order non-transitive.
function selectCombatFit(store,ranked,incumbent){
  const best=ranked[0],base=ranked.find(p=>p.row===incumbent.row);
  if(!base||best===base||!base.row.scores||!best.row.scores)return best;
  // One departure per 2048, on the weighted per-path scale used for wins.
  // Never erase the only evidence of success, or a real arrival difference.
  const margin=64*base.batches/2048;
  const lead=progress.compare(base.progress,best.progress,base.wins,best.wins);
  if(best.batches!==base.batches||lead>(best.progress?.mode==='balanced'?margin:0)||best.wins-base.wins>margin||best.wins>0&&!base.wins||
    Math.abs(best.arrivals-base.arrivals)>margin)return best;
  const old=base.row.scores,next=best.row.scores;
  if(next.openingTorpedoCount<old.openingTorpedoCount||
    old.neededAswShips>0&&next.openingAswCount<old.openingAswCount||
    nightDoubles(store,best.row)<nightDoubles(store,base.row)||next.strengthProxy<old.strengthProxy)return base;
  return best;
}

module.exports={hasRedundantCargo,selectCombatFit,nightDoubles};
