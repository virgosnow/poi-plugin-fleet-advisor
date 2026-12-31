'use strict';
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {itemTP,isTransportGauge}=require('../../domain/combat/transport_points');
const {routeHasPT}=require('../../domain/combat/pt_boats');
const {equipmentForFleet}=require('./equipment_borrowing');

const {preservesCore}=require('./boss_continuity');
const {routeBasis,sampleOutcome,victorySeeds}=require('../boss_victory');
const progress=require('../boss_progress');

const {capacity,expectedTP}=require('../../domain/combat/transport');

function applies(map,goal,profile,route=profile){
  return goal?.rank==='S'&&!goal.code&&isTransportGauge(map,goal.destination,profile.encounterStage,route)&&
    !!profile.routePaths?.some(p=>p.nodes.at(-1)===goal.destination&&p.nodes.some(id=>map.nodes[id]?.kind==='transport'));
}
const category=item=>Number(item.master.api_type[2]);
function legal(store,ship,slot,item){
  try{
    return canEquip(store,ship.id,item.id,slot)&&(!item.sourceShipId||item.sourceShipId===ship.id||
      acceptsOtherSlot(store,ship.id,item.id,slot));
  }catch(_){return false;}
}

// Retain one already viable fleet that the combat ranking would have dropped.
// Count hulls only for pruning. Actual copies are allocated anew for each fit.
function alternate(store,base,viable,inventory,args,executable){
  const craft=inventory.filter(i=>category(i)===24);
  if(!craft.length)return null;
  const held=new Map(args.heldSlots?.filter(Boolean).map(s=>[s.id,s.keep]));
  const seen=new Set(),eligible=new Map();
  let best=null,count=0;
  for(const row of [base,...viable]){
    const ships=row.scheme.ships,key=ships.map(s=>s.id).sort((a,b)=>a-b).join(',');
    if(seen.has(key))continue;
    seen.add(key);
    const stock=equipmentForFleet(craft,ships,args.automaticFilters);
    let n=0;
    for(const ship of ships){
      if(stock===craft&&eligible.has(ship.id)){n+=eligible.get(ship.id);continue;}
      const possible=ship.slots.some((_,slot)=>!held.get(ship.id)?.[slot]&&stock.some(i=>legal(store,ship,slot,i)));
      if(stock===craft)eligible.set(ship.id,+possible);
      n+=possible;
    }
    n=Math.min(n,stock.length);
    if(n>count&&(row===base||executable(row))){count=n;best=row;}
  }
  return best===base?null:best;
}

// Grow a single legal chain. If removing a radar, for example, breaks LoS,
// leave it in place and continue with the other slots. Sample the whole range
// of loads without enumerating combinations of interchangeable copies.
function loadingOptions(store,base,inventory,heldSlots){
  const {scheme,profile}=base;
  const held=new Map(heldSlots?.filter(Boolean).map(s=>[s.id,s.keep]));
  const pt=routeHasPT(profile);
  const used=new Set(scheme.ships.flatMap(s=>s.slots.concat(s.ex)));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const type=id=>Number(master(id)?.api_type?.[2]);
  const priority=i=>pt&&[408,409].includes(i.master.api_id)?0:i.master.api_id===68?1:2;
  const cargo=inventory.filter(i=>[24,30].includes(category(i)))
    .sort((a,b)=>itemTP[category(b)]-itemTP[category(a)]||priority(a)-priority(b)||
      (store.info.equips[b.id]?.api_level||0)-(store.info.equips[a.id]?.api_level||0)||
      (b.master.api_houg||0)-(a.master.api_houg||0)||(b.master.api_houm||0)-(a.master.api_houm||0)||
      Number(!!a.sourceShipId)-Number(!!b.sourceShipId)||a.id-b.id);
  if(!cargo.length)return {positions:[],used};
  const positions=[];
  for(const [index,ship] of scheme.ships.entries()){
    const guns=ship.slots.filter(id=>[1,2,3].includes(type(id)));
    const keepGun=guns.find(id=>held.get(ship.id)?.[ship.slots.indexOf(id)])??
      guns.sort((a,b)=>(master(b).api_houg||0)-(master(a).api_houg||0))[0];
    for(const [slot,id] of ship.slots.entries()){
      if(held.get(ship.id)?.[slot])continue;
      const t=type(id);
      // Leave aircraft, engines, opening torpedoes, ASW sets, lookouts and
      // the strongest main gun in place. The route checks protect radar LoS.
      if(id>0&&![1,2,3,4,5,12,13,19,30,32].includes(t))continue;
      if(id===keepGun)continue;
      const old=itemTP[t]||0;
      const options=cargo.filter(i=>itemTP[category(i)]>old&&legal(store,ship,slot,i));
      if(options.length)positions.push({index,slot,options,old,cost:id<=0||old?0:guns.includes(id)?2:1});
    }
  }
  return {positions,used};
}
function fits(store,base,inventory,heldSlots,validate,limit=5){
  const {scheme}=base;
  const {positions,used}=loadingOptions(store,base,inventory,heldSlots);
  const chain=[];
  let current=scheme;
  for(let attempts=0;attempts<14&&positions.length;attempts++){
    let best;
    for(const pos of positions){
      const gear=pos.options.find(i=>!used.has(i.id));if(!gear)continue;
      const gain=itemTP[category(gear)]-pos.old;
      if(!best||gain>best.gain||gain===best.gain&&pos.cost<best.pos.cost)best={pos,gear,gain};
    }
    if(!best)break;
    const {pos,gear}=best;
    positions.splice(positions.indexOf(pos),1);
    const ships=current.ships.slice(),ship=ships[pos.index],slots=ship.slots.slice();
    slots[pos.slot]=gear.id;
    ships[pos.index]={...ship,slots};
    const next={...current,ships},row=validate(next);
    if(!row)continue;
    used.delete(ship.slots[pos.slot]);
    used.add(gear.id);
    current=next;
    chain.push({name:'transport',row});
  }
  if(chain.length<=limit)return chain;
  return Array.from({length:limit},(_,i)=>chain[Math.round(i*(chain.length-1)/(limit-1))]);
}

// Use the largest useful S load in the same field. Keeping the divisor
// common rewards extra cargo, while arrival and savings each contribute 20%.
function selectTransport(fields){
  const reference=Math.max(...fields.flat().map(row=>row.questPlan.progress.usefulTP));
  return fields.map(rows=>{
    for(const row of rows)row.questPlan.progress.tpReference=reference;
    return rows.slice().sort((a,b)=>progress.rankRates(a.questPlan,b.questPlan))[0];
  });
}
function alternatives(store,base,inventory,holds=[]){
  const {positions,used}=loadingOptions(store,base,inventory,holds);
  return positions.flatMap(({index,slot,options,old})=>{
    const item=options.find(i=>!used.has(i.id));
    if(!item)return [];
    const ships=base.scheme.ships.slice(),ship=ships[index],slots=ship.slots.slice();
    slots[slot]=item.id;
    ships[index]={...ship,slots};
    return {scheme:{...base.scheme,ships},gain:itemTP[category(item)]-old};
  }).sort((a,b)=>b.gain-a.gain);
}

// Work only on a verified combat finalist. Try a single replacement, then
// rebuild available copies for the second pass. All trials use its seeds.
function* reviewTransport({store,base,option,inventory,heldSlots,makeTrial},fields){
  const plan=base.questPlan,basis=routeBasis(base,option,plan.destination);
  if(!basis||basis.paths.length!==1||!plan.progress||plan.proposal)return base;
  const batches=plan.samples/64;
  if(!Number.isInteger(batches)||batches<16||batches>64)return base;
  const remaining=require('../../domain/routes/map_gauge').remainingTransport(store,base.route.area,base.route.phase);
  if(remaining===0)return base;
  function cargo(row,p){
    const tp=capacity(store,row.scheme),mean=expectedTP(tp,p.winRate,p.progress.a,p.arrivalRate,remaining);
    return mean==null?null:{...p,progress:{...p.progress,mode:'transport',tp,expectedTP:mean,usefulTP:Math.min(tp,remaining??Infinity)}};
  }
  const baseline=cargo(base,plan);
  if(!baseline)return base;
  const seeds=victorySeeds(batches),args={area:base.route.area};
  let best={...base,questPlan:baseline};
  const field=[best];
  fields.set(base.routeKey,field);
  for(let pass=0;pass<2;pass++){
    if(remaining!=null&&Math.floor(best.questPlan.progress.tp*7/10)>=remaining)break;
    const trials=[];
    for(const {scheme} of alternatives(store,best,inventory,heldSlots)){
      const row=makeTrial(scheme);
      if(!row||!preservesCore(base,row,option)||JSON.stringify(routeBasis(row,option,plan.destination))!==JSON.stringify(basis))continue;
      trials.push(row);
      if(trials.length>=10)break;
    }
    if(!trials.length)break;
    const results=yield {kind:'assessment',grouped:true,args,items:trials.map(row=>({kind:'assessment',args,items:seeds,
      input:{option,samples:64,timeBudgetMs:1200,report:{valid:true,scheme:row.scheme,route:row.route,
        metrics:{airPower:row.route.airControl?.fleetAirPower}}}}))};
    const prior=best;
    for(const [i,row] of trials.entries()){
      const series=results[i];
      if(series?.length!==batches||series.some(r=>r?.status!=='estimated'||r.refinementTimedOut))continue;
      const values=series.map(r=>sampleOutcome(r.diagnostics,basis,plan));
      if(values.some(r=>!r))continue;
      const stats=progress.extend({},values,'transport');
      if(!stats)continue;
      const wins=values.reduce((sum,r)=>sum+r.wins,0),arrivals=stats.arrivals;
      const winRate=wins/plan.samples,arrivalRate=arrivals/plan.samples;
      const {encounterRisk,comparisons,...original}=plan;
      const value=cargo(row,{...original,name:'transport',winRate,arrivalRate,progress:progress.rates({progress:stats}),
        ...(basis.probability===1?{wins,arrivals}:{})});
      if(value)field.push({...row,questPlan:{...value,comparisons:[...(comparisons||[]),{...value,ships:row.scheme.ships}]}});
    }
    [best]=selectTransport([field]);
    if(prior===best)break;
  }
  return best;
}
module.exports={applies,alternate,fits,capacity,expectedTP,alternatives,reviewTransport,selectTransport};
