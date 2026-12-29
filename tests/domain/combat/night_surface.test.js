'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {armoredFlagship,bossArmor}=require('../../../src/domain/combat/armored_boss');
const {previewForMap}=require('../../../src/domain/routes/sortie_profile');
const night=require('../../../src/domain/combat/night_surface');
const {prepareBattle,runScenario}=require('../../../src/domain/combat/combat_battle');
const {enemyRecord}=require('../../../src/domain/combat/combat_encounters');

test('armor search requires the surface flagship of an active boss, never a tough escort or installation',()=>{
  const high={kind:'surface',armor:{max:180}},low={kind:'surface',armor:{max:30}};
  const node=(...ships)=>({kind:'battle',target:true,formations:[{ships}]});
  assert.equal(armoredFlagship(node(low,high)),0);
  assert.equal(armoredFlagship(node({...high,kind:'installation'})),0);
  assert.equal(armoredFlagship({...node(high),target:false}),0);
  assert.equal(armoredFlagship(node(high)),180);
  for(const [area,id] of [['5-5','S'],['6-5','M']])
    assert.ok(bossArmor(previewForMap(area,{encounterStage:'before'}),id)>=150,area);
  assert.equal(bossArmor(previewForMap('2-2'),'K'),0);
});
test('night lighting uses surviving ships and rolls each flare until the first success',()=>{
  const info={nightGear:{light:true,flare:true}};
  let n=0;
  const lights=night.illuminate(Array(5).fill(info),[1,4,5,6,7],()=>++n===1?.9:.1);
  assert.equal(n,2);
  assert.equal(night.ciBonus(lights),11);
  assert.equal(night.ciBonus(lights,lights),-4);
  assert.equal(night.illuminate([info],[1],()=>0),null);
});
test('failed destroyer mode falls through to torpedo CI, damage, light and flagship bonuses are additive',()=>{
  const modes=[{id:'torpedoSkilledTorpedo',coefficient:126},{id:'torpedoDouble',coefficient:122}];
  const actor={nightModes:modes,nightFixed:{term:50},index:1,hp:40};
  const rolls=[.95,.38];
  assert.equal(night.chooseMode(actor,40,()=>rolls.shift()),modes[1]);
  assert.equal(night.chooseMode(actor,40,()=>.6),null);
  assert.equal(night.chooseMode(actor,20,()=>.6,11),modes[0]);
  assert.equal(night.chooseMode({...actor,index:0},40,()=>.5),modes[0]);
  assert.equal(night.chooseMode(actor,20,()=>.6,null),null);
});
test('night hit uses projected improvement, formation, CI, and only falls back to class evasion for missing data',()=>{
  const gear=night.equipment([{type:5,instance:{api_level:4},master:{api_houm:1}}]);
  assert.equal(gear.accuracy,3.6);
  const actor={level:90,luck:30,nightGear:gear};
  const hit=(target,mode,from='lineAhead')=>night.hit(actor,target,from,'lineAhead',49,0,null,mode);
  const foe={luck:20,evasion:60};
  assert.ok(hit(foe,'torpedoDouble')>hit(foe));
  assert.ok(hit(foe)>hit(foe,null,'diamond'));
  assert.equal(hit({luck:20}),null);
  assert.equal(hit({luck:20,nightEvasion:60}),hit(foe));
  assert.equal(hit({...foe,nightEvasion:10}),hit(foe));
});
test('a missed activated night double still scratches twice, unlike an ordinary miss',()=>{
  const ally={status:'known',stype:2,hp:30,initialHp:30,armor:10,fire:40,torpedo:35,
    intrinsicTorpedo:30,openingTorpedo:false,range:1,condition:49,submarine:false,hasAircraft:false,
    nightBase:70,nightModes:[{id:'doubleAttack',hits:2,multiplier:1.2}],level:99};
  const foe={...enemyRecord({apiId:1501,apiIdStatus:'verified'}),hp:1000,armor:900};
  const run=modes=>runScenario(prepareBattle([{...ally,nightModes:modes}],[foe],
    {kind:'nightBattle',hitModel:'route'}),()=>.85).enemyHp[0];
  assert.equal(run([]),1000);
  assert.ok(run(ally.nightModes)<880);
});

test('searchlight and flare penalties reach the enemy CI roll but not the normal double',()=>{
  const {scenarioPower}=require('../../../src/domain/combat/combat_battle');
  const ally={status:'known',stype:2,hp:30,initialHp:30,armor:10,fire:40,torpedo:35,range:1,condition:49};
  const actor=id=>prepareBattle([ally],[enemyRecord({apiId:id,apiIdStatus:'verified'})],{kind:'nightBattle',hitModel:'route'}).foes[0];
  // 1561: Lv1, luck 60, flagship. Term 83, reduced to 68 by lights.
  assert.equal(actor(1561).nightMode.rate,83/115);
  const attack=(foe,bonus)=>scenarioPower(foe,foe.hp,'night','lineAhead',()=>.65,0,0,1,bonus);
  assert.equal(attack(actor(1561),0).hits,2);
  assert.equal(attack(actor(1561),-15).hits,1);
  assert.equal(attack(actor(1562),-15).hits,2);
});
