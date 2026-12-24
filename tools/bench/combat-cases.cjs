'use strict';
const {prepareBattle}=require('../../src/domain/combat/combat_battle');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {projectedHull}=require('../../src/domain/combat/combat_projection');
const {deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');

// Low firepower keeps the single 1-1 A target in play through closing torpedoes.
// Only the designated ASW ships carry sonar and reach the opening threshold.
function destroyers(count,{fire=10,sonars=0,medium=[],nightPair=false}={}){
  const ships={},masters={},equips={};
  const sonar={api_id:47,api_name:'三式水中探信儀',api_type:[0,0,14,18],api_tais:10,
    api_houm:2,api_houg:0,api_raig:0,api_souk:0,api_houk:0,api_leng:0};
  const store={info:{ships,equips},const:{$ships:masters,$equips:{47:sonar}}};
  for(let id=1;id<=count;id++){
    const equipped=id<=sonars,slot=equipped?100+id:-1;
    if(equipped)equips[slot]={api_id:slot,api_slotitem_id:47,api_level:0};
    masters[id]={api_id:id,api_name:`合成駆逐艦${id}`,api_stype:2,api_ctype:0,api_aftershipid:'0',
      api_slot_num:2,api_maxeq:[0,0],api_leng:medium.includes(id)?2:1,api_houg:[fire,fire],api_raig:[42,42]};
    ships[id]={api_id:id,api_ship_id:id,api_lv:equipped?99:30+id,api_cond:49,api_maxhp:30,api_nowhp:30,
      api_slot:[slot,-1],api_slot_ex:0,api_onslot:[0,0],api_kyouka:[0,0,0,0,0],api_soukou:[16,16],
      api_karyoku:[fire,fire],api_raisou:[42,42],api_taisen:[equipped?100:45,100],api_kaihi:[48+id,90],api_lucky:[12,50]};
  }
  const fits={};
  if(nightPair){
    // Project a two-slot refit: flagship torpedo CI and Lv80+ gun doubles.
    const gear={api_houm:0,api_souk:0,api_houk:0,api_tais:0};
    store.const.$equips[14]={...gear,api_id:14,api_name:'61cm四連装魚雷',api_type:[2,3,5,5],api_houg:0,api_raig:7,api_leng:0};
    store.const.$equips[2]={...gear,api_id:2,api_name:'12.7cm連装砲',api_type:[1,1,1,1],api_houg:2,api_raig:0,api_leng:1};
    ships[1].api_lucky=[50,60];
    for(const [id,item] of [[1,14],[2,2]]){
      ships[id].api_lv=90;
      fits[id]=[id*10,id*10+1];
      for(const slot of fits[id])equips[slot]={api_id:slot,api_slotitem_id:item,api_level:0};
    }
  }
  return Object.values(ships).map(ship=>projectedHull(store,{id:ship.api_id,slots:fits[ship.api_id]||ship.api_slot,ex:-1}));
}

function scenario(name,area,pattern,fleet,options={},nodeId='A',includeNight=false){
  const node=require(`../../data/sortie/encounters/${area}.json`).nodes[nodeId];
  const enemy=formationRecords(node).formations.find(row=>row.pattern===pattern);
  // The cruisers carry scouts, not strike aircraft. Resolve their slots via
  // the catalogue rather than treating total hangar capacity as an air raid.
  const store={const:{$equips:{}}};
  const enemyAir=enemy.ships.some(s=>s.aircraft?.max>0)?
    enemy.ships.map(s=>deriveEnemyAir(store,s,{nodeKind:node.kind})):undefined;
  // Preserve 1-1 A's nonblocking opening-torpedo uncertainty: preparation is
  // partial for those destroyers, while runScenario returns estimated.
  const prepared=prepareBattle(fleet,enemy.ships,{area,nodeId,kind:node.kind,includeNight,enemyAir,
    enemyFormation:enemy.formation[0],hitModel:'route'});
  return {name,prepared,options};
}

function cases(){
  return [
    scenario('surface-pair','1-1',3,destroyers(2)),
    scenario('asw-patrol','1-5',6,destroyers(4,{sonars:1})),
    scenario('surface-solo','1-1',1,destroyers(1),{engagement:1.2,conditions:[65]}),
    scenario('surface-damaged','1-1',2,destroyers(3),{
      engagement:.8,conditions:[49,25,18],initialHp:[30,15,20],fuel:.45,ammo:.6}),
    scenario('surface-range-shuffle','1-1',3,destroyers(6,{fire:6,medium:[2,5]}),{
      engagement:.6,conditions:[53,49,29,19,50,60],initialHp:[30,24,21,14,30,18],
      fuelByShip:[1,.8,.6,.4,.5,.7],ammoByShip:[1,.8,.6,.4,.6,.8]}),
    scenario('asw-enemy-opener','1-5',4,destroyers(3),{engagement:.8,fuel:.5}),
    scenario('asw-no-openers','1-5',5,destroyers(4),{engagement:1.2}),
    scenario('asw-range-shuffle','1-5',6,destroyers(5,{sonars:4,medium:[2,4]}),{
      engagement:.6,conditions:[55,49,28,18,40],initialHp:[15,30,24,12,30],ammo:.8})
  ];
}

function extraCases(){
  return [
    scenario('mixed-7-4-j','7-4',3,destroyers(6,{sonars:3,medium:[2,4]}),{
      conditions:[55,49,32,25,49,60]},'J'),
    scenario('mixed-7-2-g','7-2',1,destroyers(5,{sonars:3}),{
      conditions:[49,60,48,27,49]},'G'),
    scenario('night-start-5-3-i','5-3',1,destroyers(4,{nightPair:true,fire:32}),{
      conditions:[60,49,28,49]},'I'),
    scenario('night-followup-1-1-c','1-1',3,destroyers(2,{nightPair:true}),{
      conditions:[49,55],engagement:.8},'C',true),
    // No sonar: surviving submarines divert the DDs to scratch-only night ASW.
    scenario('mixed-night-scratch-7-2-g','7-2',3,destroyers(4),{
      conditions:[55,49,49,32],engagement:.6},'G',true)
  ];
}

module.exports={cases,extraCases};
