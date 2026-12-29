'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const plans=require('../../domain/routes/route_plans');
const {routeAirReference}=require('../../domain/routes/route_air');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {runAssessmentBatch}=require('../assessment_groups');
const {outcomes,preservesRouting}=require('../../application/joint_fitting_comparison');

function passesScoutGates(route,paths){
  return paths.length>0&&paths.every(nodes=>{
    const gates=plans.losGates(route.area,nodes,route.phase);
    if(!gates.length)return true;
    const {pointAssessments}=plans.planningPath(route,nodes,{allowTentative:false});
    return gates.every(({from,to})=>{
      const point=pointAssessments.find(p=>p.from===from)?.assessment;
      return point?.status==='fixed'&&point.destinations.length===1&&point.destinations[0]===to;
    });
  });
}

function scoutComparisonBoss(base,option){
  const {route,profile}=base;
  if(!route?.area||!(option?.arrivalMode==='boss'||option?.fallback&&route.target==='boss'))return null;
  const paths=plans.fleetPaths(route,option);
  const destination=paths[0]?.at(-1);
  if(!destination||paths.some(nodes=>nodes.at(-1)!==destination)||!passesScoutGates(route,paths))return null;
  const boss=routeAirReference(route,route.area,profile).nodes.find(node=>node.id===destination);
  const air=route.airControl?.fleetAirPower;
  // Even the upper bound at departure must miss the weakest known formation.
  return air?.status==='range'&&Number.isFinite(air.max)&&boss?.boss&&boss.issues?.length===0&&
    boss.airFormations?.length>0&&boss.airFormations.every(f=>Number.isFinite(f.enemyAirPower)&&
      f.enemyAirPower>0&&air.max<Math.ceil(f.enemyAirPower*1.5))?destination:null;
}

const roles=new Map([[45,'fighter'],[11,'bomber'],[19,'shell'],[12,'radar'],[13,'radar'],[5,'torpedo']]);
function rankedEquipment(store,items){
  const rank=item=>{
    const m=item.master,role=roles.get(m.api_type[2]),owned=store.info.equips[item.id];
    if(role==='fighter'||role==='bomber')return (m.api_tyku||0)*4+(owned.api_alv||0)*2+
      (role==='bomber'?m.api_baku||0:0)+(owned.api_level||0)*0.5;
    if(role==='torpedo')return (m.api_raig||0)*3+Math.sqrt(owned.api_level||0);
    return (m.api_houg||0)*2+(m.api_houm||0)*2+(owned.api_level||0)+(m.api_tyku||0)*0.3;
  };
  return items.sort((a,b)=>rank(b)-rank(a)||Number(!!a.sourceShipId)-Number(!!b.sourceShipId)||a.id-b.id);
}

// Compare an owned night scout with a radar and a floatplane fighter on the
// same hull and slot. Prefer slots that carry more planes. Each sibling
// leaves every other equipment instance (including expansions) in place.
function* nightScoutSlotGroups(store,scheme,inventory,heldSlots){
  const used=new Set(scheme.ships.flatMap(s=>s.slots.concat(s.ex)));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  const role=m=>m?.api_type[3]===50?'night-scout':roles.get(m?.api_type[2]);
  const slots=[];
  for(const ship of scheme.ships){
    const owned=store.info.ships[ship.id],scouts=owned?.api_slot?.filter(id=>role(master(id))==='night-scout');
    if(!scouts?.length)continue;
    const capacity=ownedShipMaster(store,owned)?.api_maxeq,keep=heldSlots.find(h=>h?.id===ship.id)?.keep;
    for(const [k,id] of ship.slots.entries()){
      if(capacity?.[k]>0&&!keep?.[k]&&['radar','fighter','night-scout'].includes(role(master(id))))
        slots.push({ship,k,id,scouts,capacity:capacity[k]});
    }
  }
  if(!slots.length)return;
  const pool=rankedEquipment(store,inventory.filter(item=>['radar','fighter','night-scout'].includes(role(item.master))));
  for(const {ship,k,id,scouts} of slots.sort((a,b)=>b.capacity-a.capacity)){
    const choices=new Map([[role(master(id)),id]]);
    for(const item of pool){
      const name=role(item.master);
      if(choices.has(name)||used.has(item.id)||name==='night-scout'&&!scouts.includes(item.id)||
        !canEquip(store,ship.id,item.id,k)||item.sourceShipId&&item.sourceShipId!==ship.id&&!acceptsOtherSlot(store,ship.id,item.id,k))continue;
      choices.set(name,item.id);
      if(choices.size===3)break;
    }
    if(choices.size!==3)continue;
    yield [...choices].map(([name,replacement])=>{
      if(replacement===id)return {name,scheme};
      const fitted={...ship,slots:ship.slots.slice()};fitted.slots[k]=replacement;
      return {name,scheme:{...scheme,ships:scheme.ships.map(s=>s===ship?fitted:s)}};
    });
  }
}

function* scoutAlternatives(store,scheme,inventory,heldSlots,onlyShipId){
  const held=new Map(heldSlots.filter(Boolean).map(h=>[h.id,h.keep||{}]));
  const used=new Set(scheme.ships.flatMap(s=>s.slots.concat(s.ex)));
  const master=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id];
  // One legal representative per role and slot bounds the combat comparisons.
  const pool=rankedEquipment(store,inventory.filter(item=>!used.has(item.id)&&roles.has(item.master.api_type[2])));
  for(const ship of scheme.ships){
    if(onlyShipId!==undefined&&ship.id!==onlyShipId)continue;
    const hull=ownedShipMaster(store,store.info.ships[ship.id]);
    if(![3,4,5,6,8,9,10].includes(hull?.api_stype)||!ship.slots.some(id=>[1,2,3,38].includes(master(id)?.api_type[2])))continue;
    const hasShell=ship.slots.concat(ship.ex).some(id=>master(id)?.api_type[2]===19);
    for(const [k,id] of ship.slots.entries()){
      const type=master(id)?.api_type;
      if(type?.[2]!==10||!Number.isInteger(type[3])||type[3]===50||held.get(ship.id)?.[k])continue;
      const tried=new Set();
      for(const item of pool){
        const role=roles.get(item.master.api_type[2]);
        const key=role==='shell'?item.master.api_id:role;
        if(tried.has(key)||role==='shell'&&hasShell||
          (role==='fighter'||role==='bomber')&&!(hull.api_maxeq?.[k]>0)||!canEquip(store,ship.id,item.id,k)||
          item.sourceShipId&&item.sourceShipId!==ship.id&&!acceptsOtherSlot(store,ship.id,item.id,k))continue;
        tried.add(key);
        const slots=ship.slots.slice();slots[k]=item.id;
        yield {...scheme,ships:scheme.ships.map(s=>s===ship?{...ship,slots}:s)};
      }
    }
  }
}

// A small AP-shell advantage can disappear in a single 32/64-sortie UI batch.
// Compare complete victories per departure over matched independent batches.
function* compareBossScoutSteps({store,base,option,inventory,heldSlots=[],landBases,makeTrial}){
  const destination=scoutComparisonBoss(base,option);
  if(!destination)return base;
  const seeds=Array.from({length:16},(_,batch)=>Math.imul(batch,0x9e3779b1)>>>0);
  function job(row){
    const report={valid:true,route:row.route,scheme:row.scheme,metrics:{airPower:row.route.airControl?.fleetAirPower}};
    return {kind:'assessment',args:{area:row.route.area},input:{report,option,landBases,samples:64,timeBudgetMs:1200},items:seeds};
  }
  function reading(readings){
    if(readings?.length!==seeds.length)return null;
    let score=0,arrivals=0,key;
    for(const [batch,ref] of readings.entries()){
      const value=outcomes(ref);
      if(!value||ref.diagnostics.branchUncertain||ref.diagnostics.journeys.samples!==64||
        ref.diagnostics.target.id!==destination||batch&&value.key!==key)return null;
      key=value.key;score+=value.sVictory;arrivals+=value.arrivals;
    }
    return {key,score,arrivals};
  }
  let best=base,reference;
  for(;;){
    const previous=best,trials=[];
    for(const scheme of scoutAlternatives(store,previous.scheme,inventory,heldSlots)){
      const trial=makeTrial(scheme);
      if(!trial||!preservesRouting(previous,trial,option,landBases)||
        !passesScoutGates(trial.route,plans.fleetPaths(trial.route,option)))continue;
      trials.push(trial);
    }
    if(!trials.length)return best;
    const items=(reference?trials:[previous,...trials]).map(job);
    const results=yield {kind:'assessment',grouped:true,args:items[0].args,items};
    let index=0;
    reference??=reading(results[index++]);
    if(!reference)return previous;
    for(const trial of trials){
      const current=reading(results[index++]);
      if(current&&current.key===reference.key&&current.score>reference.score&&current.arrivals>=reference.arrivals){
        best=trial;reference=current;
      }
    }
    // Each accepted substitution removes one ordinary recon; repeat with the remaining stock.
    if(best===previous)return best;
  }
}
function compareBossScout(args){
  const steps=compareBossScoutSteps(args);
  let step=steps.next();
  while(!step.done){
    const results=args.assess?step.value.items.map(job=>job.items.map(seed=>
      args.assess({store:args.store,...job.input,seed}))):runAssessmentBatch(args.store,step.value);
    step=steps.next(results);
  }
  return step.value;
}
module.exports={compareBossScout,compareBossScoutSteps,scoutAlternatives,nightScoutSlotGroups};
