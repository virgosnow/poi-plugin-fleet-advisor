'use strict';
// Attack power before armor, and hit chance conditional on support arriving.
// References: wikiwiki.jp/kancolle/支援艦隊 and 命中と回避について#supporthit.
const {cap}=require('../combat/attack_power');
const {evadeTerm}=require('../combat/combat_hit');
const {combatBonuses}=require('../combat/equipment_bonuses');
const {projectPanel}=require('../combat/panel_projection');
const {projectShip}=require('../fleet/fleet_metrics');
const {ownedShipMaster}=require('../fleet/owned_ship_master');
const {aviationHulls,strikePlane,patrolPlane,aircraftCount,supportGoalRule,supportLabels,supportArrivalPercent,supportType}=require('./support');
const carriers=[7,11,18];
const shellingCap=170;
// At 171 the square-root soft cap still preserves the last full point.
const shellingTarget=shellingCap+1;
// Both fleets line ahead, full fuel. Unknown defenses are omitted.
const evasion=require('../../../data/sortie/enemy_evasion.json').enemies;
const {getEncounter}=require('../../shared/route_data');
const targets=new Map();
function avoidance(target){
  if(targets.has(target))return targets.get(target);
  const ids=new Set();
  for(let n=1;n<=6;n++){
    const area=getEncounter('5-'+n);
    for(const node of Object.values(area.nodes)){
      if(node.kind!=='battle'||area.bossNodes.includes(node.node)!==(target==='boss'))continue;
      for(const phase of Object.values(node.phases))for(const form of phase.patterns)
        for(const ref of form.enemyShips)if(/^verified/.test(ref.apiIdStatus))ids.add(ref.apiId);
    }
  }
  const subs=new Set(require('../../../data/sortie/enemy_catalog.json').enemies.filter(m=>/潜水/.test(m.shipType)).map(m=>m.apiId));
  const pool=[...ids].filter(id=>!subs.has(id)).map(id=>evadeTerm(evasion[id]?.evasion,evasion[id]?.luck))
    .filter(Number.isFinite).sort((a,b)=>a-b);
  targets.set(target,pool);
  return pool;
}
const referenceHit=(accuracy,avoid)=>Math.min(96,Math.max(10,Math.floor(accuracy)-avoid))+1;
// No selected destination here. Use distinct verified targets, not encounter frequencies.
function hitRange(term,pool){
  if(!pool.length||!Number.isFinite(term))return null;
  const mid=Math.floor(pool.length/2);
  return {min:referenceHit(term,pool.at(-1)),max:referenceHit(term,pool[0]),
    median:(referenceHit(term,pool[mid])+referenceHit(term,pool[pool.length-1-mid]))/2,count:pool.length};
}
function aircraftPowers(goal,master,count){
  if(count<=0)return [];
  if(goal==='asw'){
    const base=cap(Math.floor(Math.floor(.6*master.api_tais)*Math.sqrt(count)+3),170);
    return [1.2,1.5,2].map(mod=>base*1.75*mod);
  }
  const type=master.api_type[2],torpedo=type===8;
  // Jet participation in support remains uncertain.
  if(type===57)return [];
  const base=(Number(master[torpedo?'api_raig':'api_baku'])||0)*Math.sqrt(count)+3;
  return (torpedo?[.8,1.5]:[1]).map(mod=>Math.floor(1.35*cap(base*mod,170)));
}
// Fitted ship power before engagement, formation and the soft cap.
function basePower(carrier,fire,torpedo=0,bomb=0){
  return carrier?Math.floor((fire+torpedo+Math.floor(bomb*1.3)-1)*1.5)+55:fire+4;
}
function projectedPower(store,target){
  const original=projectShip(store,target.id),carrier=carriers.includes(target.master.api_stype);
  const before=combatBonuses(store,original),after=combatBonuses(store,target);
  const known=before.known&&after.known;
  const project=(field,panel,oldBonus,newBonus)=>projectPanel({observed:target.ship[panel]?.[0],worn:original.items,fitted:target.items,
    field,oldBonus,newBonus,bonusKnown:known}).value;
  const fire=project('api_houg','api_karyoku',before.firePower,after.firePower);
  if(fire===null||!carrier)return {power:fire===null?null:basePower(false,fire),known};
  const bonus=key=>after.matches.filter(row=>(key==='torpedo'&&row.fromType===8)||row.fromType===35).reduce((sum,row)=>sum+row[key],0);
  const torpedo=project('api_raig','api_raisou',before.torpedo,bonus('torpedo'));
  if(torpedo===null)return {power:null,known};
  const bomb=target.items.reduce((sum,item)=>sum+(item.master?.api_baku||0),0)+(known?bonus('bomber'):0);
  return {power:basePower(true,fire,torpedo,bomb),known};
}
function shellPower(store,target){
  const {power,known}=projectedPower(store,target);
  return {power:cap(power,shellingCap),known};
}
function supportMorale(condition){
  return condition<20?.5:condition<30?.8:condition>=50?1.2:1;
}
// Battleships and carriers share the line-ahead, parallel engagement target
// before formation and engagement. See THIRD_PARTY.md for class parameters.
// Apply morale once to the neutral accuracy term, independently of the map.
function standardFleet(target){
  const battleship={stype:9,power:shellingTarget,accuracy:101};
  const carrier={stype:11,power:shellingTarget,accuracy:106};
  const destroyer={stype:2,power:basePower(false,70),accuracy:108};
  const fleet=[battleship,battleship,battleship,carrier,destroyer,destroyer];
  const shots=Object.freeze(fleet.map(({stype,power,accuracy},index)=>{
    const condition=index===0?60:49;
    return Object.freeze({stype,power,condition,sparkled:condition>=50,moraleKnown:true,
      term:Math.round(accuracy*supportMorale(condition))});
  }));
  return Object.freeze({target,type:supportType(shots.map(s=>s.stype)),
    arrivalPercent:supportArrivalPercent(target,shots),shots});
}
const standardBossSupport=standardFleet('boss'),standardRouteSupport=standardFleet('route');
function shellingTerm({ship,items}){
  const level=ship.api_lv,luck=ship.api_lucky?.[0],condition=ship.api_cond;
  if(![level,luck,condition].every(n=>Number.isFinite(n)&&n>=0)||items.some(item=>!item.master))return null;
  const equipmentAccuracy=items.reduce((sum,item)=>sum+(item.master.api_houm??0),0);
  return (64+2*Math.sqrt(level)+1.5*Math.sqrt(luck)+equipmentAccuracy)*supportMorale(condition);
}
function forecastSupport(store,scheme,goal,support){
  const rule=supportGoalRule(goal),selected=Object.hasOwn(supportLabels,goal)?goal:'shelling';
  const rows=[];
  let partialBonuses=false;
  if(!support||support.type!==rule.formation||rule.armed&&!rule.armed(support))return {rows};
  if(selected==='torpedo')return {rows,torpedo:true};
  if(scheme.ships.some(({id})=>!Array.isArray(store.info.ships[id]?.api_slot)||!store.const.$ships[store.info.ships[id].api_ship_id]))
    return {rows,unavailable:true};
  const ranges=[],pool=avoidance(support.target);
  for(const entry of scheme.ships){
    ranges.push(null);
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship),type=master.api_stype;
    const slots=entry.slots??ship.api_slot,ex=entry.ex??ship.api_slot_ex;
    const planes=slots.map((id,slot)=>{
      const gear=store.const.$equips[store.info.equips[id]?.api_slotitem_id];
      return {gear,slot,count:aircraftCount(ship,master,slot,id)};
    });
    if(selected==='shelling'){
      if([13,14].includes(type)||carriers.includes(type)&&!planes.some(p=>p.count>0&&[7,8,57].includes(p.gear?.api_type?.[2]))){
        rows.push({name:master.api_name,powers:[0],hitPercent:null});
        continue;
      }
      const target=projectShip(store,entry.id,{slots,ex});
      const {power,known}=shellPower(store,target);
      if(!known&&power!==null)partialBonuses=true;
      const term=shellingTerm(target);
      ranges[rows.length]=hitRange(term,pool);
      rows.push({name:master.api_name,powers:power===null?[]:[power],hitPercent:ranges[rows.length]?.median??null});
    }else{
      const attacks=planes.filter(({gear,count})=>count>0&&(selected==='asw'?patrolPlane(gear):aviationHulls.includes(type)&&strikePlane(gear)))
        .map(({gear,slot,count})=>({slot:slot+1,name:gear.api_name,count,powers:aircraftPowers(selected,gear,count).map(Math.floor)}));
      let powers=[];
      if(!attacks.length)powers=[0];
      else if(attacks.every(attack=>attack.powers.length)){
        // Each surviving slot rolls a separate attack against its own target.
        const low=Math.min(...attacks.map(attack=>attack.powers[0]));
        const high=Math.max(...attacks.map(attack=>attack.powers.at(-1)));
        powers=low===high?[low]:[low,high];
      }
      // ASW has a measured reference against Yo-class flagship, not a general hit formula.
      if(selected==='aviation'&&attacks.length&&powers.length)ranges[rows.length]=hitRange(85,pool);
      const hitPercent=attacks.length&&powers.length?(selected==='asw'?25.5:ranges[rows.length]?.median??null):null;
      rows.push({name:master.api_name,powers,attacks,hitPercent});
    }
  }
  return {rows,partialBonuses,ranges};
}
module.exports={aircraftPowers,forecastSupport,shellPower,shellingCap,shellingTarget,standardBossSupport,standardRouteSupport,projectedPower,shellingTerm};
