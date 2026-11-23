'use strict';
const routeData=require('../shared/route_data');
// Resource nodes are valued separately from combat and retreat risk. All
// numbers below are estimates, not measured sortie or resource probabilities.
const {canEquip,acceptsOtherSlot}=require('../domain/fleet/equipment_rules');
const {createSupplyTracker}=require('../domain/combat/route_supply');
const {planningPath}=require('../domain/routes/route_plans');
const type=master=>Number(master?.api_type?.[2]);
const itemMaster=(store,id)=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
function resourceItem(master){
  const name=String(master?.api_name||'').replace(/\s/g,'');
  if(type(master)===30&&/ドラム缶/.test(name))return 'drum';
  if([24,46].includes(type(master))&&/大発|内火艇|装甲艇/.test(name)&&!/戦車第11連隊|M4A1DD/.test(name))return 'landing';
  return null;
}
function transportCount(store,scheme){
  // The bucket condition is the equipment categories, which differ from
  // the explicit daihatsu/landing-craft list used by 7-4's resource node.
  return scheme.ships.flatMap(entry=>[...entry.slots,entry.ex]).filter(id=>id>0&&[24,46].includes(type(itemMaster(store,id)))).length;
}
function oilBauxite(store,scheme){
  let fuel=40,bauxite=20;
  for(const entry of scheme.ships)for(const id of [...entry.slots,entry.ex]){
    const kind=resourceItem(itemMaster(store,id));
    if(kind==='drum'){fuel+=8;bauxite+=6;}
    if(kind==='landing'){fuel+=7;bauxite+=10;}
  }
  return {fuel:Math.min(200,fuel),bauxite:Math.min(120,bauxite)};
}
function pathCost(store,scheme,area,nodes){
  const raw=routeData.getEncounter(area).nodes,tracker=createSupplyTracker(store,scheme);
  for(const id of nodes)tracker.advance(raw[id],area);
  const remaining=tracker.individual();
  const cost=key=>remaining.every(ship=>Number.isFinite(ship[key])&&Number.isFinite(ship.capacity[key]))?
    remaining.reduce((sum,ship)=>sum+ship.capacity[key]*(1-ship[key]),0):null;
  return {fuel:cost('fuel'),ammo:cost('ammo')};
}
function estimate(store,scheme,route,option){
  if(!option?.resourceGoal)return null;
  const kind=option.resourceGoal.kind,branches=(option.paths||[option.nodes]).map(nodes=>({nodes,
    chance:planningPath(route,nodes,{allowTentative:false,includeLosRequirements:false}).chance.probability,
    cost:pathCost(store,scheme,route.area,nodes)})).filter(row=>row.chance!==0);
  const known=branches.length&&branches.every(row=>Number.isFinite(row.chance)),total=known?branches.reduce((n,row)=>n+row.chance,0):null;
  const weighted=key=>known&&total>0&&branches.every(row=>Number.isFinite(row.cost[key]))?
    branches.reduce((n,row)=>n+row.chance*row.cost[key],0)/total:null;
  const fuel=weighted('fuel'),ammo=weighted('ammo'),bonus=transportCount(store,scheme);
  const gross=kind==='oilBauxite'?oilBauxite(store,scheme):null;
  const conservativeCap=key=>scheme.ships.reduce((sum,entry)=>sum+Number(store.const.$ships[store.info.ships[entry.id]?.api_ship_id]?.[key]||0),0)*.4;
  // This is a bounded ranking preference, not an exchange rate, a measured
  // retreat probability, or an asserted chance of a second bucket.
  const value=(gross?gross.fuel+gross.bauxite*2:0)+(kind==='bucketNail'&&bonus>=4?(2+Math.min(2,bonus-4))*8:0)-
    (fuel??conservativeCap('api_fuel_max'))-(ammo??conservativeCap('api_bull_max'))*.5;
  return {kind,gross,cost:{fuel,ammo},branches,landingCraft:bonus,
    extraBucketPossible:kind==='bucketNail'&&bonus>=4,utility:value,estimated:true};
}
// Emit a few progressive alternatives. Held slots, aircraft, radar and
// reconnaissance stay intact; combat ranking and route validity are checked
// by the caller after every proposal, so resource gear cannot hide failures.
function variants(store,scheme,inventory,heldSlots,kind){
  if(!['oilBauxite','bucketNail'].includes(kind))return [];
  const held=new Map((heldSlots||[]).filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const next={...scheme,ships:scheme.ships.map(row=>({...row,slots:row.slots.slice()}))};
  const items=inventory.filter(row=>kind==='bucketNail'?[24,46].includes(type(row.master)):resourceItem(row.master)).sort((a,b)=>{
    const score=item=>kind==='oilBauxite'?(resourceItem(item.master)==='landing'?27:20):(resourceItem(item.master)==='landing'?1:0);
    return score(b)-score(a)||a.id-b.id;
  });
  const output=[];
  for(const entry of next.ships){
    const keep=held.get(entry.id)||{};
    for(const slot of [...entry.slots.map((_,i)=>i),'ex']){
      if(keep[slot])continue;
      const old=slot==='ex'?entry.ex:entry.slots[slot],oldType=type(itemMaster(store,old));
      // Retain air, recon and radar. Only empty slots and expendable surface
      // guns/torpedoes are considered; final scoring accounts for lost attack.
      if(old>0&&![1,2,3,4,5,32].includes(oldType))continue;
      const used=new Set(next.ships.flatMap(row=>row.slots.concat(row.ex)).filter(id=>id>0));
      const item=items.find(candidate=>{
        if(used.has(candidate.id))return false;
        try{return canEquip(store,entry.id,candidate.id,slot)&&(!candidate.sourceShipId||candidate.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,candidate.id,slot));}catch(_){return false;}
      });
      if(!item)continue;
      if(slot==='ex')entry.ex=item.id;else entry.slots[slot]=item.id;
      output.push({fleet:next.fleet,ships:next.ships.map(row=>({...row,slots:row.slots.slice()}))});
      if(output.length>=18)return output;
    }
  }
  return output;
}
function retreatReference(store,scheme,route,profile,landBases){
  try{
    const result=require('../domain/combat/route_estimate').evaluateRoute(store,scheme,
      {...profile,selectedPathsVerified:true},{route,landBases});
    if(result.status!=='estimated')return null;
    const branches=result.diagnostics?.branches;
    if(branches?.length){
      if(branches.some(row=>!row.journeys?.samples||!Number.isFinite(row.journeys.stoppedBeforeTarget)))return null;
      return branches.reduce((sum,row)=>sum+row.weight*row.journeys.stoppedBeforeTarget/row.journeys.samples,0);
    }
    const journeys=result.diagnostics?.journeys;
    return journeys?.samples&&Number.isFinite(journeys.stoppedBeforeTarget)?journeys.stoppedBeforeTarget/journeys.samples:null;
  }catch(_){return null;}
}
module.exports={resourceItem,transportCount,oilBauxite,pathCost,estimate,variants,retreatReference};
