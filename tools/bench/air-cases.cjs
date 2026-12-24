'use strict';
const {prepareBattle}=require('../../src/domain/combat/combat_battle');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');

// Synthetic masters and AA inputs from fleet_air_defense.test.js; 1-6 uses
// the basic bomb/torpedo stats from combat_threat.test.js. No live store.
const $equips=[
  ['深海猫艦戦',6,0],['深海地獄艦爆',7,11],['深海復讐艦攻',8,11],
  ['深海猫艦戦改',6,0],['深海地獄艦爆改',7,12],['深海復讐艦攻改',8,12],
  ['深海対空レーダ―',13,0],['深海ソナー Mk.II',14,0],['深海棲艦偵察機',10,0],
  ['深海棲艦戦 Mark.II',6,0],['深海棲艦爆',7,3],['深海棲艦攻',8,4]
].map(([name,type,stat],i)=>({api_id:1100+i,api_name:name,api_type:[0,0,type],api_baku:stat,api_raig:stat}));
const store={const:{$equips}};

function scenario(name,area,nodeId,{roll,barrage=false}={}){
  const node=require(`../../data/sortie/encounters/${area}.json`).nodes[nodeId];
  const enemy=formationRecords(node).formations.find(row=>row.pattern===1);
  const enemyAir=enemy.ships.map(ship=>deriveEnemyAir(store,ship,{nodeKind:node.kind}));
  if(enemyAir.some(row=>row.unresolvedAttack)||!enemyAir.some(row=>row.attacks.length))
    throw Error(`${name}: incomplete enemy aircraft`);
  const friendly=Array.from({length:6},(_,i)=>({status:'known',stype:barrage&&i===0?6:2,
    hp:30,initialHp:30,armor:16,evasion:49+i,luck:12,fire:10,torpedo:42,range:1,condition:49}));
  const prepared=prepareBattle(friendly,enemy.ships,{area,nodeId,kind:node.kind,enemyAir,
    ownFormation:'diamond',enemyFormation:enemy.formation[0],hitModel:'route'});
  // Fixed air states exercise interception, not a computed air-power contest.
  prepared.fleetAirDefense={weights:[224,40,40,40,40,40],defense:38.46,
    states:node.kind==='aerialCombat'?['loss','loss']:['superiority'],
    cutins:roll?[{id:1,position:0,roll,fixed:7,multiplier:1.7}]:[],
    barrages:barrage?[{position:0,rate:.5}]:[]};
  return {name,prepared,options:{}};
}

// Enemy air only. Preparation can be partial (prior losses unknown). Pass a
// fresh trace to runScenario: airDefense rows carry stage, enemy, slot, before,
// remaining and cutin; air2 reuses air's remaining count per (enemy,slot).
// HP/damage are returned separately; rocketBarrage.active is per ship/wave.
function airCases(){
  return [
    scenario('air-5-2-C-wipeout','5-2','C',{roll:1}), // guaranteed kill of the five-plane slot
    scenario('air-6-5-G','6-5','G'),
    scenario('air-6-5-G-cutin','6-5','G',{roll:.4}),
    scenario('air-1-6-D','1-6','D'),
    scenario('air-1-6-D-barrage','1-6','D',{barrage:true}) // synthetic aviation cruiser flagship
  ];
}

module.exports={airCases};
