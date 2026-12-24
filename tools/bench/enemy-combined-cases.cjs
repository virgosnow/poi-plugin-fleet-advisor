'use strict';
const {prepareBattle}=require('../../src/domain/combat/combat_battle');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');
const {resolve}=require('../../src/domain/combat/enemy_equipment');
const catalog=new Map(require('../../data/sortie/enemy_catalog.json').enemies.map(s=>[s.apiId,s]));

// Synthetic surface hulls. No LBAS, contact, spotting or special salvo.
function hull(stype,hp,armor,fire,torpedo,range){
  return {status:'known',stype,hp,armor,fire,torpedo,intrinsicTorpedo:torpedo,range,
    level:99,condition:49,luck:25,evasion:65,nightModes:[{id:'doubleAttack',multiplier:1.2,hits:2}],
    asw:{status:'known',normal:stype<=4,opening:stype===2,hull:65,power:80,penetration:1.5,
      mode:'depth',accuracy:{smallSonar:10,improvement:0}}};
}
const bb=hull(9,96,95,148,0,3),ca=hull(5,61,78,88,80,2),dd=hull(2,33,45,58,80,1);
const clt={...hull(4,44,63,68,145,2),openingTorpedo:true,
  nightModes:[{id:'torpedo',multiplier:1.5,hits:2,coefficient:122}],nightFixed:{term:60}};

// Resolve full-capacity enemy strike slots from the catalogue's equipment
// anchors, including the two carrier loadouts of 6-5 M pattern 1.
function reading(ship){
  const equipment=catalog.get(ship.apiId).equipment;
  const $equips=equipment.filter(e=>!e.notEquippable).map((ref,i)=>{
    const {equipmentTypeId,stats}=resolve(ref);
    return {api_id:1000+i,api_name:ref.name,api_type:[0,0,equipmentTypeId],api_baku:stats.bomber,api_raig:stats.torpedo};
  });
  const air=deriveEnemyAir({const:{$equips}},ship,{nodeKind:'battle',slotRemaining:equipment.map(e=>e.slotCapacity)});
  if(air.status!=='known'||air.unresolvedAttack)throw Error(`Incomplete enemy air data: ${ship.apiId}`);
  return air;
}
function enemyCombinedCases(){
  const rows=formationRecords(require('../../data/sortie/encounters/6-5.json').nodes.M).formations;
  function scenario(name,row,fleet,options,includeNight=true,ownAir){
    const enemyAir=row.ships.concat(row.escort).map(reading);
    const prepared=prepareBattle(fleet,row.ships,{kind:'battle',hitModel:'route',escort:row.escort,
      enemyFormation:row.formation[0],includeNight,ownAir,enemyAir,area:'6-5',nodeId:'M'});
    return {name,prepared,options};
  }
  const first=rows.find(r=>r.pattern===1),last=rows.find(r=>r.pattern===3);
  const fleet=[bb,bb,ca,clt,dd,dd],conditions=[55,49,50,29,19,60];
  // Synthetic mixed component: swap a DD for a real 1-5 A Ka-class sub.
  const sub=formationRecords(require('../../data/sortie/encounters/1-5.json').nodes.A).formations[0].ships[0];
  const mixed={...first,ships:first.ships.slice(2),escort:[...first.escort.slice(0,5),sub]};
  return [
    scenario('enemy-union',first,fleet,{conditions}),
    scenario('enemy-union-day',last,[ca,clt,dd,dd],{smokeLevel:2,ammo:.8,fuel:.6},false),
    scenario('enemy-union-damaged',last,fleet,{conditions,initialHp:[48,49,31,22,9,17],
      ammoByShip:[.7,.6,.9,.8,1,.75],fuelByShip:[.4,.5,.6,.7,.8,.9]}),
    scenario('enemy-union-asw',mixed,[bb,clt,dd,dd],{conditions:[55,49,49,32]}),
    scenario('enemy-union-air',first,[{...ca,stype:6,hasAircraft:true},bb,clt,dd],{conditions:[50,49,49,60]},true,
      [{status:'known',attacks:[{slot:0,powerMin:30,powerMax:90,referencePowers:[30,90],proficiencyRank:7}]}])
  ];
}
module.exports={enemyCombinedCases};
