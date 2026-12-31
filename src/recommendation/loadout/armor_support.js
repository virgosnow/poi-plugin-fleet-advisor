'use strict';
const {projectShip,airPower}=require('../../domain/fleet/fleet_metrics');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {estimateRouteAir}=require('../../domain/routes/route_air');
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');

// These are challengers, not mandatory replacements. All variants still go
// through the same full route, quest, equipment and combat comparison.
function supportFits(store,row,stock,{node,heldSlots=[]}){
  const {scheme,scores}=row,original=scheme.ships;
  const holds=new Map(heldSlots.filter(Boolean).map(h=>[h.id,h.keep]));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const type=m=>Number(m?.api_type?.[2]),scout=m=>type(m)===10&&m.api_type[3]===50;
  const radar=m=>[12,13,93].includes(type(m))&&m.api_saku>=5;
  const range=m=>radar(m)&&/^15m二重測距儀(?:改)?[＋+]/.test(m.api_name);
  const stars=id=>store.info.equips[id]?.api_level||0;
  const out=[],ships=original.map(h=>({...h,slots:h.slots.slice()}));
  const occupied=new Set(ships.flatMap(h=>h.slots.concat(h.ex)));
  const slots=[];
  for(const h of ships){
    const hull=ownedShipMaster(store,store.info.ships[h.id]);
    for(const [k,id] of h.slots.entries())if(!holds.get(h.id)?.[k])
      slots.push({h,k,capacity:hull?.api_maxeq?.[k]||0,stype:hull?.api_stype});
  }
  const gear=p=>master(p.h.slots[p.k]);
  const pool=stock.filter(i=>!occupied.has(i.id));
  function pick(p,filter,score){
    let best=null,value=-Infinity;
    for(const item of pool){
      const {id,master:m}=item;
      if(occupied.has(id)||!filter(m))continue;
      const v=score(m,id);
      if(v<value||v===value&&best?.id<id)continue;
      try{
        if(!canEquip(store,p.h.id,id,p.k)||item.sourceShipId&&item.sourceShipId!==p.h.id&&!acceptsOtherSlot(store,p.h.id,id,p.k))continue;
      }catch(_){continue;}
      best=item;value=v;
    }
    return best?.id;
  }
  function put(p,id){occupied.add(id);p.h.slots[p.k]=id;}
  function save(name){
    out.push({name,scheme:{...scheme,ships:ships.map(h=>({...h,slots:h.slots.slice()}))}});
  }
  const has=(h,test)=>h.slots.concat(h.ex).some(id=>test(master(id)));
  const ref=scores.routeAirReference;
  const reachesAir=scores.airGoalTier===3||scores.routeAirEstimate?.margins?.superiority?.min>=0;
  let changed=false;
  if(scores.specialAttack?.bonus>0){
    for(const h of ships.slice(0,3)){
      if(!has(h,m=>type(m)===19)||has(h,range))continue;
      const p=slots.find(p=>p.h===h&&[8,9,10].includes(p.stype)&&radar(gear(p)))||
        (!reachesAir&&!has(h,radar)&&slots.find(p=>p.h===h&&[8,9,10].includes(p.stype)&&
          [10,11].includes(type(gear(p)))&&!scout(gear(p))));
      if(!p)continue;
      const id=pick(p,radar(gear(p))?range:radar,m=>100*Number(range(m))+(m.api_houm||0)+(m.api_houg||0));
      if(id){put(p,id);changed=true;}
    }
  }
  if(changed)save('salvo-radar');
  let night=ships.some(h=>has(h,scout)),support=false;
  if(!night){
    const possible=slots.filter(p=>p.capacity>0&&[10,11].includes(type(gear(p))))
      .sort((a,b)=>type(gear(a))-type(gear(b))||b.capacity-a.capacity);
    for(const p of possible){
      const id=pick(p,scout,m=>10*(m.api_houm||0)+(m.api_saku||0));
      if(id){put(p,id);night=support=true;break;}
    }
  }
  // A spare third torpedo or utility slot can provide a flare for the
  // entire fleet. Do not break a two-torpedo recipe or an AA radar set.
  if(!ships.some(h=>has(h,m=>type(m)===33))){
    const p=slots.find(p=>[2,3,4,5,6,21].includes(p.stype)&&
      (p.h.slots[p.k]<=0||type(gear(p))===5&&p.h.slots.filter(id=>type(master(id))===5).length>=3));
    const id=p&&pick(p,m=>type(m)===33,()=>1);
    if(id){put(p,id);support=true;}
  }
  if(night&&!reachesAir&&ref?.status==='known'){
    // Use the same route loss model as the battle. Check only the best
    // spare fighter for each slot and at most two reinforcement steps.
    const cost=()=>{
      const power=airPower(store,ships.map(h=>projectShip(store,h.id,h)));
      const paths=estimateRouteAir(power,ref).paths;
      if(!paths?.length)return Infinity;
      let gap=0;
      for(const path of paths){
        const step=path.steps?.find(s=>s.node===node&&s.round===1);
        if(!step?.before||!step.required?.supremacy)return Infinity;
        const high=step.enemyAirPowerRange?.max??step.required.supremacy/3;
        const low=step.enemyAirPowerRange?.min??high;
        if(step.before.min>=step.required.superiority)continue;
        gap=Math.max(gap,Math.floor(high/3)+1-step.before.min,step.before.max-Math.floor(low*2/3));
      }
      return gap;
    };
    let gap=cost();
    for(let pass=0;pass<2&&gap>0&&Number.isFinite(gap);pass++){
      let best;
      for(const p of slots){
        if(!p.capacity||![7,8,11,45,6].includes(type(gear(p)))||scout(gear(p)))continue;
        if([7,8].includes(type(gear(p)))&&p.h.slots.filter(id=>[7,8].includes(type(master(id)))).length<2)continue;
        const id=pick(p,m=>type(m)===([11,45].includes(type(gear(p)))?45:6),
          (m,id)=>(m.api_tyku||0)+.2*stars(id)+2*(store.info.equips[id]?.api_alv||0));
        if(!id)continue;
        const old=p.h.slots[p.k];p.h.slots[p.k]=id;
        const value=cost();p.h.slots[p.k]=old;
        if(value<gap&&(!best||value<best.value||value===best.value&&p.capacity<best.p.capacity))best={p,id,value};
      }
      if(!best)break;
      put(best.p,best.id);gap=best.value;support=true;
    }
  }
  if(support)save('night-support');
  return out;
}
// Try the combined outfit even when a single change lost its comparison.
// Build the second CI from the first proposal so an owned torpedo is never
// allocated twice. Keep the two existing attacks as the default comparator.
function armoredNightFits(store,base,stock,config,validate){
  const {nightSupportFits}=require('./night_equipment');
  const {torpedoFits}=require('./armor_finishers');
  const {surfaceModes}=require('../../domain/combat/night_cutin');
  const count=scheme=>scheme.ships.filter(h=>surfaceModes(projectShip(store,h.id,h))
    .some(mode=>mode.id==='torpedoDouble')).length;
  const fits=[];
  function exchanges(scheme,prefix){
    const proposals=nightSupportFits(store,{...base,scheme},stock,config.heldSlots,
      next=>validate(next,{exchange:true}),config.node,{exchange:true});
    for(const {name,row} of proposals)fits.push({name:prefix+name,row});
  }
  exchanges(base.scheme,'opening-');
  let scheme=base.scheme;
  for(let n=count(scheme);n<2;n++){
    const [next]=torpedoFits(store,scheme,stock,{...config,gunPairs:true});
    if(!next||count(next)<=n)return fits;
    scheme=next;
  }
  if(scheme!==base.scheme){
    const row=validate(scheme);
    if(row)fits.push({name:'paired-ci',row});
    exchanges(scheme,'paired-ci-');
  }
  return fits;
}
module.exports={supportFits,armoredNightFits};
