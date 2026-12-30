'use strict';
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {itemTP,isTransportGauge}=require('../../domain/combat/transport_points');
const {isPT}=require('../../domain/combat/pt_boats');
const {equipmentForFleet}=require('./equipment_borrowing');

function applies(map,goal,profile){
  return goal?.rank==='S'&&!goal.code&&isTransportGauge(map,goal.destination,profile.encounterStage)&&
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
function fits(store,base,inventory,heldSlots,validate,limit=5){
  const {scheme,profile}=base;
  const held=new Map(heldSlots?.filter(Boolean).map(s=>[s.id,s.keep]));
  const nodes=new Set(profile.routePaths.flatMap(p=>p.nodes));
  const pt=profile.mapPreview?.nodes?.some(n=>nodes.has(n.id)&&n.enemies?.some(e=>isPT(e.apiId)));
  const used=new Set(scheme.ships.flatMap(s=>s.slots.concat(s.ex)));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const type=id=>Number(master(id)?.api_type?.[2]);
  const priority=i=>pt&&[408,409].includes(i.master.api_id)?0:i.master.api_id===68?1:2;
  const cargo=inventory.filter(i=>!used.has(i.id)&&[24,30].includes(category(i)))
    .sort((a,b)=>itemTP[category(b)]-itemTP[category(a)]||priority(a)-priority(b)||
      Number(!!a.sourceShipId)-Number(!!b.sourceShipId)||a.id-b.id);
  if(!cargo.length)return [];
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
    used.add(gear.id);
    current=next;
    chain.push({name:'transport',row});
  }
  if(chain.length<=limit)return chain;
  return Array.from({length:limit},(_,i)=>chain[Math.round(i*(chain.length-1)/(limit-1))]);
}
module.exports={applies,alternate,fits};
