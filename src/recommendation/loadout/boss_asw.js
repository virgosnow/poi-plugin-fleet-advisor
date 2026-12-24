'use strict';
const {routeEncounters}=require('../../domain/combat/combat_encounters');
const {encounterStage}=require('../../domain/combat/encounter_stage');
const {aswChallengers}=require('./asw_fitting');

// A submarine elsewhere on the route (or in a different gauge) is not an
// S-rank constraint at this destination. Resolve the Boss alone with the
// simulator's stage/alias rules; never union alternative enemy fleets.
function mixedBoss(store,profile,goal){
  const id=goal?.destination;
  if(goal?.rank!=='S'||!id||!profile?.targetNodes?.includes(id)||
    !profile.routePaths?.some(path=>path.nodes?.at(-1)===id))return false;
  const preview=profile.mapPreview?.nodes?.find(node=>node.id===id);
  if(!preview?.boss||preview.kind!=='battle'||!(preview.submarines?.maximum>0))return false;
  const stage=profile.encounterStage&&profile.encounterStage!=='unknown'?profile.encounterStage:
    encounterStage(store,profile.area,profile.phase);
  const result=routeEncounters({...profile,encounterStage:stage,routePaths:[{nodes:[id]}],incomplete:false,truncated:false});
  return result.status==='known'&&result.nodes.some(node=>node.formations.some(form=>
    form.ships[0]?.kind==='surface'&&form.ships.concat(form.escort).some(enemy=>enemy.kind==='submarine')));
}

// A flexible cruiser slot can crowd the ASW cruiser out of both the hull
// beam and the two-round improvement pass. This is a search lane only; it
// never replaces the original guide or participates in route validation.
const carrierEscort=rows=>rows.some(r=>r.stype===7)&&rows.some(r=>r.stype===3);
function escortLane(store,profile,option,goal){
  if(!option.templates?.some(slots=>slots.some(slot=>slot.includes(7))&&
    slots.some(slot=>slot.length>1&&slot.includes(3)))||!mixedBoss(store,profile,goal))return null;
  const all=[option.fleetRequirement,...[7,3].map(type=>({count:{stypes:[type],min:1}}))].filter(Boolean);
  return {...option,key:option.key+':carrier-escort',fleetRequirement:{all}};
}

function bossAswFits(store,scheme,inventory,{profile,heldSlots=[],goal}={}){
  if(!mixedBoss(store,profile,goal))return [];
  const fits=seed=>aswChallengers(store,seed,inventory,{profile,heldSlots,boss:true});
  const rows=fits(scheme),first=rows[0];
  if(!first)return [];
  // Pilot the leading package alone and with a second escort. Allocate
  // again against the new inventory, not two independent claims on one kit.
  const index=first.ships.findIndex((entry,i)=>entry!==scheme.ships[i]);
  const pair=fits(first).find(next=>next.ships[index]===first.ships[index]);
  if(pair)rows.splice(1,0,pair);
  return rows.slice(0,6);
}
module.exports={mixedBoss,bossAswFits,carrierEscort,escortLane};
