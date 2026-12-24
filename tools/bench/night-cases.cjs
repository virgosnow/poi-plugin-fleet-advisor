'use strict';
const {deriveOwnNight,prepareBattle}=require('../../src/domain/combat/combat_battle');
const {deriveFriendlyAir,deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');
const {projectedHull}=require('../../src/domain/combat/combat_projection');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const contact=require('../../src/domain/combat/practice_night_contact');

// Project a night attacker and two fighters for three conditional carrier CIs.
// The cruiser supplies both a surface double and a surviving-ship scout check.
function scenario(name,{stype=11,shipName='赤城改二戊',remaining,states,day=false,options={}}={}){
  const store={info:{ships:{},equips:{}},const:{$ships:{},$equips:{}}};
  function equip(id,type,icon,stats){
    store.const.$equips[id]={api_id:id,api_name:`合成装备${id}`,api_type:[0,0,type,icon],api_houg:0,api_raig:0,
      api_baku:0,api_souk:0,api_houk:0,api_houm:0,api_tais:0,api_saku:0,api_tyku:0,api_leng:0,...stats};
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0,api_alv:type===8?7:0};
    return id;
  }
  function ship(id,api_name,api_stype,slots,planes,hp,fire,torpedo){
    store.const.$ships[id]={api_id:id,api_name,api_stype,api_ctype:0,api_aftershipid:'0',api_leng:2,
      api_slot_num:slots.length,api_maxeq:planes,api_houg:[fire,fire],api_raig:[torpedo,torpedo]};
    store.info.ships[id]={api_id:id,api_ship_id:id,api_slot:slots,api_slot_ex:0,api_onslot:planes.slice(),
      api_nowhp:hp,api_maxhp:hp,api_cond:49,api_lv:95,api_lucky:[25,99],api_sakuteki:[60,90],
      api_karyoku:[fire,fire],api_raisou:[torpedo,torpedo],api_soukou:[65,65],api_kaihi:[55,90],api_kyouka:[0,0,0,0,0]};
    return {id,slots,ex:0};
  }
  const ships=[ship(1,shipName,stype,[equip(101,8,46,{api_raig:12}),equip(102,6,45,{api_tyku:9}),
    equip(103,6,45,{api_tyku:9})],[24,18,12],90,62,0),
    ship(2,'合成重巡',5,[equip(201,2,2),equip(202,2,2),equip(203,10,50,{api_saku:3,api_houm:2})],[0,0,4],60,63,52)];
  const [area,nodeId]=day?['3-1','F']:['5-3','I'];
  const node=require(`../../data/sortie/encounters/${area}.json`).nodes[nodeId];
  const enemy=formationRecords(node).formations.find(row=>row.pattern===(day?4:1));
  const ownNight=[deriveOwnNight(store,ships[0],{flagship:true,slotRemaining:remaining})];
  const ownAir=day?ships.map(e=>deriveFriendlyAir(store,e,{nodeKind:node.kind,slotRemaining:store.info.ships[e.id].api_onslot})):undefined;
  const enemyAir=enemy.ships.map(s=>deriveEnemyAir(store,s,{nodeKind:node.kind}));
  const prepared=prepareBattle(ships.map(e=>projectedHull(store,e)),enemy.ships,{area,nodeId,kind:node.kind,
    includeNight:day,ownNight,ownAir,enemyAir,enemyFormation:enemy.formation[0],hitModel:'route'});
  if(states){
    const scout=(level,api_houm)=>({level,master:{api_maxeq:[4]},slots:[{slot:0,master:{api_type:[0,0,10,50],api_saku:3,api_houm}}]});
    prepared.practiceNightContact={states,own:contact.friendly(store,{ships}),
      enemy:contact.opposing({ships:[scout(50,1),scout(90,3)]})};
  }
  return {name,prepared,options:{conditions:[55,28],...options}};
}

function nightCases(){
  const full=[24,18,12],range=[[4,24],[3,18],[2,12]];
  return [
    scenario('carrier-night',{remaining:full,states:['openingNight']}),
    scenario('carrier-night-range',{remaining:range,states:['parity','superiority','supremacy','loss','disadvantage','noAirBattle'],
      options:{fuelByShip:[.6,.8],ammoByShip:[.7,.9]}}),
    scenario('carrier-night-uncertain'),
    scenario('carrier-night-medium',{remaining:full,options:{initialHp:[45,30]}}),
    scenario('armored-carrier-night-medium',{stype:18,remaining:range,states:['openingNight'],options:{initialHp:[45,30]}}),
    scenario('carrier-night-surface',{shipName:'Graf Zeppelin改',states:['openingNight'],options:{initialHp:[45,60]}}),
    scenario('carrier-night-followup',{day:true,remaining:range,states:['superiority'],options:{engagement:.8}})
  ];
}
module.exports={nightCases};
