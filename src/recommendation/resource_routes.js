'use strict';
const {ownedShipMaster}=require('../domain/fleet/owned_ship_master');
const routeData=require('../shared/route_data');
// Resource nodes are valued separately from combat and retreat risk. All
// numbers below are estimates, not measured sortie or resource probabilities.
const {canEquip,acceptsOtherSlot}=require('../domain/fleet/equipment_rules');
const {createSupplyTracker}=require('../domain/combat/route_supply');
const {planningPath,optionPlanning}=require('../domain/routes/route_plans');
const {reconnaissanceScore}=require('../domain/routes/air_recon');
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
  const value=(gross?gross.fuel+gross.bauxite*2:0)+(kind==='bucketNail'&&bonus>=4?(2+Math.min(2,bonus-4))*8:0)+
    (kind==='reconNail'?Math.min(35.2,reconnaissanceScore(store,scheme))*4:0)-
    (fuel??conservativeCap('api_fuel_max'))-(ammo??conservativeCap('api_bull_max'))*.5;
  return {kind,gross,cost:{fuel,ammo},branches,landingCraft:bonus,
    ...(kind==='reconNail'?{reconnaissanceScore:reconnaissanceScore(store,scheme)}:{}),
    extraBucketPossible:kind==='bucketNail'&&bonus>=4,utility:value,estimated:true};
}
// Emit a few progressive alternatives. Held slots, aircraft, radar and
// reconnaissance stay intact; combat ranking and route validity are checked
// by the caller after every proposal, so resource gear cannot hide failures.
function variants(store,scheme,inventory,heldSlots,kind){
  if(kind==='reconNail')return reconnaissanceVariants(store,scheme,inventory,heldSlots);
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
function reconnaissanceVariants(store,scheme,inventory,heldSlots){
  const held=new Map((heldSlots||[]).filter(Boolean).map(row=>[row.id,row.keep||{}]));
  const next={...scheme,ships:scheme.ships.map(row=>({...row,slots:row.slots.slice()}))},output=[];
  const aircraft=inventory.filter(row=>[10,11,41].includes(type(row.master))&&Number(row.master?.api_saku)>0)
    .sort((a,b)=>Number(b.master.api_saku)-Number(a.master.api_saku)||a.id-b.id);
  for(const entry of next.ships){
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
    for(const slot of entry.slots.map((_,index)=>index)){
      if(held.get(entry.id)?.[slot]||Number(master?.api_maxeq?.[slot]||0)<=0)continue;
      const old=entry.slots[slot];
      // Keep two main guns for surface/night combat; never replace torpedoes
      // or ASW equipment just to manufacture a reconnaissance score.
      const oldType=type(itemMaster(store,old));
      if(old>0&&![10,11,41].includes(oldType)&&
        (!([1,2,3,4].includes(oldType))||entry.slots.filter(id=>[1,2,3,4].includes(type(itemMaster(store,id)))).length<=2))continue;
      const used=new Set(next.ships.flatMap(row=>row.slots.concat(row.ex)).filter(id=>id>0));
      const candidate=aircraft.find(item=>{
        if(used.has(item.id))return false;
        try{return canEquip(store,entry.id,item.id,slot)&&(!item.sourceShipId||item.sourceShipId===entry.id||acceptsOtherSlot(store,entry.id,item.id,slot));}catch(_){return false;}
      });
      if(!candidate)continue;
      const before=reconnaissanceScore(store,next);entry.slots[slot]=candidate.id;
      if(reconnaissanceScore(store,next)<=before){entry.slots[slot]=old;continue;}
      output.push({fleet:next.fleet,ships:next.ships.map(row=>({...row,slots:row.slots.slice()}))});
      if(reconnaissanceScore(store,next)>=35.2||output.length>=12)return output;
    }
  }
  return output;
}
// Reference nail expectation at G and H before aircraft losses. Each node's
// great-success threshold uses one of seven equally weighted 1.6..2.2 rolls.
// https://wikiwiki.jp/kancolle/中部海域/6-3
function reconNailExpectation(score){
  if(!Number.isFinite(score)||score<0)return null;
  return [12,16].reduce((sum,base)=>{
    if(score<base)return sum;
    const great=[16,17,18,19,20,21,22].filter(roll=>score>=base*roll/10).length/7;
    return sum+.35+.65*great;
  },0);
}
// This guide has one verified path and a combat target after the two recon
// nodes. Compare complete sorties, including retreats, on the panel's scenarios.
function chooseReconFleet(store,eligible,baseline,option,landBases,preferS=false,openers=[]){
  if(!eligible.length)return null;
  const chances=eligible.map(row=>optionPlanning(row.route,option).chance.probability);
  const bestChance=Math.max(...chances);
  const routed=eligible.filter((row,index)=>chances[index]===bestChance);
  const seen=new Set(),hulls=new Set(),different=[],alternatives=[];
  for(const row of routed){
    const key=JSON.stringify(row.scheme);
    if(seen.has(key))continue;
    seen.add(key);
    const ships=row.scheme.ships.map(ship=>ship.id).sort((a,b)=>a-b).join(',');
    if(different.length<3&&!hulls.has(ships)){hulls.add(ships);different.push(row);}
    else if(alternatives.length<6)alternatives.push(row);
    if(different.length===3&&alternatives.length===6)break;
  }
  const finalists=different.concat(alternatives).slice(0,6);
  // A good scout on a balanced loadout may rank below several gun-heavy fits.
  let bestScout=routed[0],bestRecon=-1;
  for(const row of routed){
    const recon=Math.min(35.2,reconnaissanceScore(store,row.scheme));
    if(recon>bestRecon){bestScout=row;bestRecon=recon;}
  }
  if(!finalists.some(row=>JSON.stringify(row.scheme)===JSON.stringify(bestScout.scheme)))finalists.push(bestScout);
  const hasBaseline=routed.includes(baseline);
  if(hasBaseline){
    const index=finalists.findIndex(row=>JSON.stringify(row.scheme)===JSON.stringify(baseline.scheme));
    if(index<0)finalists.push(baseline);else finalists[index]=baseline;
  }
  const added=openers.filter(row=>optionPlanning(row.route,option).chance.probability===bestChance&&
    !finalists.some(f=>JSON.stringify(f.scheme)===JSON.stringify(row.scheme)));
  finalists.push(...added);
  if(finalists.length===1)return finalists[0];
  const assess=require('../application/combat_assessment').assessCombat;
  const read=(row,samples)=>{
    const report={valid:true,scheme:row.scheme,route:row.route,metrics:{airPower:row.route.airControl?.fleetAirPower}};
    const input={store,report,option,landBases,timeBudgetMs:800,recordBVictory:true};
    const full=assess({...input,samples});
    const display=samples===64?assess({...input,samples:32}):full;
    if(full.status!=='estimated'||full.refinementTimedOut||full.diagnostics?.journeys?.samples!==samples||!full.diagnostics.target)return null;
    const {journeys,target}=full.diagnostics;
    if(!Number.isInteger(target.bOrBetter)||target.bOrBetter<0||target.bOrBetter>target.visits||
      !Number.isInteger(journeys.completed)||target.visits!==journeys.completed)return null;
    const grade=display.status==='estimated'&&!display.uncertain?display.balance.rank:full.balance.rank;
    const recon=reconnaissanceScore(store,row.scheme),expected=reconNailExpectation(recon);
    return {row,score:full.sortieScore?.value,grade,completed:journeys.completed,wins:target.sVictories,bWins:target.bOrBetter,
      recon,expected,yield:expected*target.bOrBetter/journeys.samples};
  };
  const readings=finalists.map(row=>read(row,64)).filter(Boolean);
  // Incomplete samples cannot safely displace a valid baseline. Expected
  // reward already includes retreat and the sampled B-or-better result.
  if(readings.length!==finalists.length)return hasBaseline?baseline:routed[0];
  const rank=(a,b)=>b.score-a.score||(preferS?b.wins-a.wins:0)||b.yield-a.yield||b.bWins-a.bWins||
    b.grade-a.grade||b.completed-a.completed||b.recon-a.recon||
    (b.row.scores?.strengthProxy??0)-(a.row.scores?.strengthProxy??0)||Number(b.row===baseline)-Number(a.row===baseline);
  readings.sort(rank);
  if(added.length){
    const original=readings.find(r=>!added.includes(r.row)).row;
    const challenger=readings.find(r=>added.includes(r.row)).row;
    const pair=[original,challenger].map(row=>read(row,1024));
    return pair.every(r=>Number.isFinite(r?.score))?pair.sort(rank)[0].row:original;
  }
  return readings[0].row;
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
module.exports={resourceItem,transportCount,oilBauxite,reconnaissanceScore,reconNailExpectation,pathCost,estimate,variants,chooseReconFleet,retreatReference};
