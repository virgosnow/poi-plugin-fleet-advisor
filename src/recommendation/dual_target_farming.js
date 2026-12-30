'use strict';
// 2-1 A: C→B requires three carriers or two aviation battleships; A contains
// both a carrier and two transports. B gives steel, not 2-2 A's fuel reward.
// https://wikiwiki.jp/kancolle/南西諸島海域/2-1
const resourceRoutes=require('./resource_routes');
const transport=require('./transport_farming');
const applies=option=>['2-1-dual-carriers','2-1-dual-aviation-battleships'].includes(option?.id);
function templates(option){
  if(!applies(option))return option?.templates||[];
  const minimum=option.id==='2-1-dual-carriers'?3:2;
  const standard=(option.templates||[]).flatMap(template=>Array.from({length:template.length-minimum+1},(_,i)=>template.slice(0,minimum+i)));
  // Explicitly cover capable light carriers with light/opening escorts; the
  // all-purpose guide slots otherwise repeatedly fill with extra carriers.
  const base=option.id==='2-1-dual-carriers'?[[7],[7],[7]]:[[10],[10]];
  const light=Array.from({length:6-base.length},(_,i)=>
    [...base,...Array.from({length:i+1},()=>[2,3,4,13,14])]);
  return [...standard,...light];
}
function cost(store,scheme,route,option,scores){
  const supply=resourceRoutes.pathCost(store,scheme,route.area,option.nodes);
  const loss=transport.aircraftLoss(route,scores);
  const exposure=(route?.airControl?.fleetAirPower?.slots||[]).filter(slot=>[6,7,8,11,45,56,57,58].includes(Number(slot.aircraftType)))
    .reduce((sum,slot)=>sum+(Number(slot.planes?.[1])||0),0);
  // Five HP of hypothetical damage per hull is an exposure index, not an
  // expected repair bill. Fuel and steel both depend on the hull's fuel cap.
  // https://wikiwiki.jp/kancolle/入渠#cost
  const repair=scheme.ships.reduce((sum,entry)=>{
    const master=store.const.$ships[store.info.ships[entry.id]?.api_ship_id];
    const fuel=Number(master?.api_fuel_max);
    return sum+(Number.isFinite(fuel)?Math.floor(fuel*.032*5)+Math.floor(fuel*.06*5):0);
  },0);
  // Unknown aircraft losses use capacity as a conservative exposure signal;
  // none of these weights are measured resource consumption probabilities.
  const value=(supply.fuel??0)+(supply.ammo??0)*.5+(loss??exposure*.25)*2+repair;
  return {supply,repair,aircraftLoss:loss,value,penalty:value*1000};
}
const farming=require('./farming_combat');
const objectives={objectiveEnemyGroups:{carrier:[1523],transport:[1513,1526]}};
function combatReference(store,scheme,route,profile,landBases,session=farming.createSession(),samples=farming.SCREEN){
  return session.measure(store,scheme,route,profile,landBases,objectives,samples,({journeys:j,target:t})=>{
    const g=t?.objectiveGroups;
    if(!t?.visits||!g?.carrier?.seen||!g?.transport?.seen)return null;
    return {samples:j.samples,completed:j.completed,severe:t.severe/j.samples,
      carrier:g.carrier.sunk/g.carrier.seen*j.completed/j.samples,
      transport:g.transport.sunk/g.transport.seen*j.completed/j.samples};
  });
}
function choose(readings){
  return farming.ranked(readings)??farming.comparable(readings)?.sort((a,b)=>a.cost-b.cost||b.rawRank-a.rawRank)??null;
}
module.exports={applies,templates,cost,combatReference,choose};
