'use strict';
const {cases}=require('./combat-cases.cjs');
const {prepareBattle}=require('../../src/domain/combat/combat_battle');
const {deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {formationSlots}=require('../../src/domain/combat/enemy_land_air');
const {antiAirEnvelope}=require('../../src/domain/routes/route_air');
const land=require('../../src/domain/combat/land_base');

// Use the ordinary 6-4 A formation (the cruisers have capacity, not planes).
// Smaller detachments and the high-AA profile are synthetic boundary cases.
function baseCases(){
  const fleet=cases()[0].prepared.allies;
  const node=require('../../data/sortie/encounters/6-4.json').nodes.A;
  const enemy=formationRecords(node).formations.find(row=>row.pattern===4);
  function scenario(name,rid,concentrate,planes,ships=enemy.ships,strongAA=false){
    const store={info:{equips:{}},const:{$equips:{}}};
    const slots=planes.map(([slotId,count,torpedo,rank,stars,aa],i)=>{
      const itemId=101+i,master=201+i;
      store.info.equips[itemId]={api_slotitem_id:master,api_level:stars,api_alv:rank};
      store.const.$equips[master]={api_type:[0,0,47],api_distance:7,api_tyku:aa,api_raig:torpedo};
      return {itemId,slotId,state:1,count,maxCount:18};
    });
    const targets=concentrate?['A','A']:['A'];
    const base=land.prepare(store,[{areaId:6,rid,slots,targets}],
      {area:'6-4',nodeId:'A',nodeKind:'battle',enemyAirPower:0});
    const formation={enemyShips:ships,formation:enemy.formation};
    const enemySlots=formationSlots(formation),antiAir=antiAirEnvelope([formation]);
    if(strongAA)antiAir.profiles[0]={weighted:96,defense:12,combinedFactor:1};
    const enemyAir=ships.map(s=>deriveEnemyAir(store,s,{nodeKind:'battle'}));
    const prepared=prepareBattle(fleet,ships,{area:'6-4',nodeId:'A',kind:'battle',enemyAir,
      enemyFormation:enemy.formation[0],hitModel:'route'});
    prepared.landBase={...base,enemySlots,antiAir};
    prepared.enemyDay={slots:enemySlots,ownAir:0};
    return {name,prepared,options:{conditions:[55,49],ammoByShip:[.6,.8]}};
  }
  // Slot array order is deliberately independent of squadron slot IDs.
  const bombers=[[1,18,11,7,4,3],[4,13,8,3,0,2],[2,6,5,2,2,1],[3,1,7,0,0,0]];
  return [
    scenario('lbas-single',1,false,bombers.slice(0,2)),
    scenario('lbas-concentrated',2,true,bombers,enemy.ships,true),
    scenario('lbas-overkill',3,true,bombers,enemy.ships.slice(-1)),
    scenario('lbas-zero-air',1,false,[[3,18,2,0,0,0],[2,1,1,0,0,0]],enemy.ships.slice(1,3),true)
  ];
}
module.exports={baseCases};
