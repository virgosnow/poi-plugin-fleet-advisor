'use strict';
const plans=require('../domain/routes/route_plans');
const {FINAL,EXTENDED}=require('../domain/combat/forecast_samples');
const {encounterStage}=require('../domain/combat/encounter_stage');
const {aircraftCapacity}=require('../domain/combat/ship_mechanisms');
const {ownedShipMaster}=require('../domain/fleet/owned_ship_master');
const {sourceBases}=require('../recommendation/land_base');
const baseAreas=new Set(require('../../data/sortie/land_base/maps.json').maps.filter(m=>m.available).map(m=>m.id));
const {importFleet,scheme}=require('./draft_fleet');

const MODEL=`normal-route-v2@${require('../../package.json').version}`,TTL=15*60*1000;
const formal=n=>n===FINAL||n===EXTENDED;
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-8;
const count=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
const positive=n=>Number.isSafeInteger(n)&&n>0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const changed=reason=>({match:'changed',forecast:null,reason});
const reasonOf=error=>['fleet','shipState','equipment','supply','aircraft','landBases','stage'].includes(error?.message)?error.message:'unverified';

// The simulator uses observed counts for retained aircraft, capacity for a
// newly fitted plane. Save this before an application can refill a depleted slot.
function departureAircraft(store,plan){
  return plan.ships.map(({id,slots})=>{
    const ship=store.info.ships[id],master=ownedShipMaster(store,ship);
    return slots.map((item,i)=>{
      const equipment=store.const.$equips?.[store.info.equips?.[item]?.api_slotitem_id];
      const capacity=aircraftCapacity(master,equipment,i);
      if(capacity!==undefined&&ship.api_slot[i]!==item)return equipment.api_type[2]===41?1:capacity;
      return ship.api_onslot?.[i];
    });
  });
}

// Only compare the selected instances. Do not retain a store, a recommendation
// row, a worker response, or equipment from unrelated ships in the session.
function signature(store,plan,bases,area,phase){
  const {info}=store,seen=new Set();
  const equipment=id=>{
    if(id===-1)return -1;
    const item=info.equips?.[id],star=item?.api_level??0,rank=item?.api_alv??0;
    if(!positive(id)||seen.has(id)||item?.api_id!==id||!positive(item.api_slotitem_id)||
      !store.const.$equips?.[item.api_slotitem_id]||!count(star,10)||!count(rank,7))throw Error('equipment');
    seen.add(id);return [id,item.api_slotitem_id,star,rank];
  };
  const fleet=plan.ships.map(row=>row.id),shipState=[],panels={},supply=[],gear=[];
  if(!fleet.length||fleet.length>6||new Set(fleet).size!==fleet.length)throw Error('fleet');
  for(const {id,slots,ex} of plan.ships){
    const ship=info.ships?.[id],master=ownedShipMaster(store,ship);
    if(!positive(id)||ship?.api_id!==id||!master||!positive(ship.api_lv)||!positive(ship.api_maxhp)||
      !positive(ship.api_nowhp)||ship.api_nowhp>ship.api_maxhp||!count(ship.api_cond,100)||
      !Number.isInteger(ship.api_slot_ex)||ship.api_slot_ex< -1||!Array.isArray(slots)||slots.length!==master.api_slot_num||
      info.repairs?.some(r=>(r?.api_ship_id??r)===id))throw Error('shipState');
    shipState.push([ship.api_ship_id,ship.api_lv,ship.api_nowhp,ship.api_maxhp,ship.api_cond,ship.api_slot_ex!==0,
      ship.api_lucky,ship.api_kyouka,ship.api_sp_effect_items,master.api_maxeq]);
    // Panel totals legitimately change when fitting a manual draft. A hull
    // already wearing this exact loadout, however, must keep its observed stats.
    if(slots.every((item,i)=>ship.api_slot?.[i]===item)&&(ship.api_slot_ex||-1)===ex)
      panels[id]=JSON.stringify([ship.api_karyoku,ship.api_raisou,ship.api_soukou,ship.api_taiku,ship.api_taisen,
        ship.api_sakuteki,ship.api_kaihi,ship.api_soku,ship.api_leng]);
    gear.push([slots.map(equipment),equipment(ex)]);
    if(!positive(master.api_fuel_max)||!positive(master.api_bull_max)||ship.api_fuel!==master.api_fuel_max||
      ship.api_bull!==master.api_bull_max)throw Error('supply');
    supply.push([ship.api_fuel,ship.api_bull]);
  }
  const aircraft=departureAircraft(store,plan);
  if(aircraft.some(row=>row.some(n=>!count(n,999))))throw Error('aircraft');
  const landBases=bases.map(base=>{
    if(!positive(base.rid)||!positive(base.areaId)||!Number.isInteger(base.mode)||base.slots?.length!==4||
      base.targets?.some(Boolean)&&base.mode!==1)throw Error('landBases');
    const slots=base.slots.slice().sort((a,b)=>a.slotId-b.slotId).map((s,i)=>{
      if(s.slotId!==i+1)throw Error('landBases');
      if(s.itemId===0&&(!s.state||s.planned))return 0;
      if(!positive(s.itemId)||!positive(s.maxCount)||!count(s.count,s.maxCount)||
        (!s.planned&&s.state!==1)||base.targets?.some(Boolean)&&!s.count)throw Error('landBases');
      return [equipment(s.itemId),s.count,s.maxCount];
    });
    return [base.areaId,base.rid,base.mode,slots];
  }).sort((a,b)=>a[1]-b[1]);
  const stage=[info.basic?.api_level,encounterStage(store,area,phase),info.maps?.[Number(area.replace('-',''))]?.api_gauge_num];
  return {panels,fleet:JSON.stringify(fleet),shipState:JSON.stringify(shipState),equipment:JSON.stringify(gear),
    supply:JSON.stringify(supply),aircraft:JSON.stringify(aircraft),landBases:JSON.stringify(landBases),stage:JSON.stringify(stage)};
}

// Branch weights sum to one *inside* the forecast, not over all departures.
// Reconcile the absolute path mass with the route graph before counting an
// off-route exit as a miss. A representative branch is not a distribution.
function probabilities(route,option,combat,paths){
  const d=combat.diagnostics,rows=d.branches||[{...d,path:combat.path}];
  if(d.branchUncertain||!paths.length||rows.length!==paths.length||d.journeys?.samples!==combat.samples||
    !paths.some(path=>same(path,combat.path))||paths.some(path=>!route.targetNodes?.includes(path.at(-1))))return null;
  const branches=plans.optionPlanning(route,option).branches.filter(b=>b.chance.max>0);
  const expected=new Map(branches.map(b=>[b.nodes.join('>'),b.chance.probability]));
  const total=branches.reduce((sum,b)=>sum+b.chance.probability,0);
  if(expected.size!==paths.length||!paths.every(p=>expected.has(p.join('>')))||!(total>0&&total<=1+1e-8)||
    branches.some(b=>!Number.isFinite(b.chance.probability)||b.chance.probability<=0||
      b.pointAssessments.some(p=>p.assessment.referencePathProbability))||
    total<1-1e-8&&!close(total,plans.bossArrivalChance(route,option).probability))return null;
  const pathProbabilities=paths.map(path=>expected.get(path.join('>')));
  const transport=route.area==='1-6'&&route.target==='N'&&paths.every(path=>path.at(-1)==='N')&&rows.every(row=>row.target==null);
  let arrival=0,sVictory=0,aOrBetter=0,flagship=0,complete=true;
  const nodes=new Map();
  for(const row of rows){
    const {path,journeys,target}=row,key=path?.join('>'),p=expected.get(key),samples=journeys?.samples;
    if(!expected.delete(key)||!formal(samples)||!count(journeys.completed,samples)||
      journeys.stoppedBeforeTarget!==samples-journeys.completed||
      d.branches&&(!close(p,row.probability)||!close(p/total,row.weight)))return null;
    const scale=p/samples,visits=journeys.completed;
    arrival+=scale*visits;
    const raid=row.nodes?.some(node=>node.id===path.at(-1)&&node.kind==='aerialRaid');
    if(!target||target.id!==path.at(-1)||target.visits!==visits||!count(target.sVictories,visits)||
      !count(target.flagshipSunk,visits)||!raid&&target.flagshipSunk<target.sVictories)complete=false;
    else{
      sVictory+=scale*target.sVictories;flagship+=scale*target.flagshipSunk;
      // Combined fleets have no A threshold in the simulator.
      if(target.aOrBetter==null)aOrBetter=null;
      else if(!count(target.aOrBetter,visits)||target.aOrBetter<target.sVictories)complete=false;
      else if(aOrBetter!==null)aOrBetter+=scale*target.aOrBetter;
    }
    for(const node of row.nodes||[]){
      if(!path.includes(node.id)||!count(node.visits,samples)||!count(node.severe,node.visits))return null;
      const order=row.formations?.find(f=>f.id===node.id)||node,formation=order.ownFormation??null;
      const entry=nodes.get(node.id)||{id:node.id,arrival:0,severe:0,formation,smoke:!!order.smoke};
      entry.arrival+=scale*node.visits;entry.severe+=scale*node.severe;
      if(entry.formation!==formation)entry.formation=null;
      if(entry.smoke!==!!order.smoke)entry.smoke=null;
      nodes.set(node.id,entry);
    }
  }
  return {pathProbabilities,routeProbability:Math.min(1,total),
    arrival:Math.min(1,arrival),sVictory:complete?Math.min(1,sVictory):null,aOrBetter:complete&&aOrBetter!==null?Math.min(1,aOrBetter):null,
    bossS:complete&&arrival?sVictory/arrival:null,flagship:complete&&arrival?flagship/arrival:null,
    eligible:(complete||transport)&&!combat.uncertain&&!combat.refinementTimedOut,
    nodes:[...nodes.values()].map(node=>({...node,severe:node.arrival?node.severe/node.arrival:null,arrival:Math.min(1,node.arrival)}))};
}

class BattlePrediction{
  constructor({now=Date.now}={}){this.now=now;this.resetSession();}
  resetSession(){this.pending=null;}
  invalidate(fleet){if(this.pending?.fleet===fleet)this.pending={fleet,reason:'invalidated'};}
  remember({store,report,option,combat,landBases,questCodes=[],applied=false,appliedScheme,aircraft,recommended=false,at=this.now()}){
    const {route,scheme:draft}=report||{},fleet=draft?.fleet,area=route?.area;
    this.resetSession();
    // Hypothetical route support must not enter fleet-only calibration.
    if(combat?.fleetOnly)combat={...combat,...combat.fleetOnly};
    if(!report?.valid||report.planningOnly||!area||!count(fleet,4)||!fleet||!option?.key||
      route.fleet!==fleet||option.phase&&option.phase!==route.phase||combat?.status!=='estimated'||!formal(combat.samples)||
      !combat.diagnostics||combat.conditionalTarget||!Number.isFinite(at))return false;
    this.pending={fleet,reason:'unverified'};
    try{
      const plan=applied&&appliedScheme||draft,bases=landBases||[];
      if(!same(route.ships?.map(s=>s.instanceId),draft.ships.map(s=>s.id)))throw Error('fleet');
      if(route.encounterStage!==encounterStage(store,area,route.phase)||
        route.target==='boss'&&route.phase&&route.phase!==plans.currentPhase(area,store))throw Error('stage');
      if(applied){
        const live=importFleet(store,fleet);
        if(live.status!=='ready'||!same(scheme(live.slots,fleet),scheme(plan.ships,fleet)))throw Error('equipment');
      }
      const keys=signature(store,plan,bases,area,route.phase);
      if(plan!==draft){
        const original=signature(store,draft,bases,area,route.phase);
        const effects=key=>JSON.parse(key).map(([slots,ex])=>[...slots,ex].map(item=>item===-1?-1:item.slice(1)));
        if(plan.fleet!==fleet||keys.fleet!==original.fleet||!same(effects(keys.equipment),effects(original.equipment)))throw Error('equipment');
      }
      if(aircraft!==undefined&&keys.aircraft!==JSON.stringify(aircraft))throw Error('aircraft');
      const paths=plans.fleetPaths(route,option).map(path=>path.slice());
      const target=route.target||'boss',targetNodes=[...new Set(paths.map(p=>p.at(-1)))];
      const rates=probabilities(route,option,combat,paths);
      const forecast={model:MODEL,at,area,fleet,routeKey:option.key,phase:route.phase,target,applicable:target,targetNodes,paths,
        samples:combat.samples,questCodes:questCodes.slice(),provenance:recommended?'recommendation':'manual',support:false,
        landBases:bases.filter(b=>b.targets?.some(Boolean)).map(({areaId,rid,targets})=>({areaId,rid,targets:targets.slice()})),
        pathProbabilities:[],routeProbability:null,arrival:null,sVictory:null,aOrBetter:null,bossS:null,flagship:null,nodes:[],eligible:false,...rates};
      this.pending={fleet,keys,forecast,applied:applied===true};return true;
    }catch(error){this.pending.reason=reasonOf(error);return false;}
  }
  take(store,{area,fleet,at=this.now()}){
    const record=this.pending;this.resetSession();
    if(!record)return {match:'none',forecast:null};
    if(record.fleet!==fleet)return changed('fleet');
    if(!record.forecast)return changed(record.reason);
    const {forecast,keys}=record;
    if(area!==forecast.area)return changed('area');
    if(!Number.isFinite(at)||at<forecast.at||at-forecast.at>TTL)return changed('expired');
    try{
      const actual=importFleet(store,fleet);
      if(actual.status!=='ready'||store.info.fleets[fleet-1].api_mission?.[0]!==0)return changed('fleet');
      const bases=sourceBases(store,area);
      if(baseAreas.has(area)&&(!store.airbaseSync?.complete||!Array.isArray(store.info.airbase)))return changed('landBases');
      const current=signature(store,scheme(actual.slots,fleet),bases,area,forecast.phase);
      const {panels,...state}=keys;
      for(const key of Object.keys(state))if(state[key]!==current[key])return changed(key);
      if(Object.keys(panels).some(id=>panels[id]!==current.panels[id]))return changed('shipState');
      // The route forecast assumes repairs before departure. Keep the
      // matching battle record, but exclude damaged starts from calibration.
      if(actual.slots.some(slot=>slot&&store.info.ships[slot.id].api_nowhp!==store.info.ships[slot.id].api_maxhp))
        forecast.eligible=false;
      if(area.startsWith('5-')&&store.info.fleets.some(f=>f.api_mission?.[0]>0&&[33,34].includes(f.api_mission[1])))forecast.eligible=false;
      return {match:record.applied?'applied':'manual',forecast};
    }catch(error){return changed(reasonOf(error));}
  }
}
module.exports={BattlePrediction,departureAircraft,probabilities};
