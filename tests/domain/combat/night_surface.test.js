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
test('only the first eligible largest searchlight attracts attacks, with one or two redraws',()=>{
  const gear=type=>({nightGear:night.equipment([{type}])});
  const actors=[gear(29),gear(42),gear(42),gear(29)];
  const large=night.illuminate(actors,[2,1,2,2],()=>0),normal=night.illuminate(actors,[2,1,1,2],()=>0);
  assert.equal(large.bearer,2);assert.equal(normal.bearer,0);
  const rolls=[0,.3,.6,.6,.7,.25,.8,0];
  const draw=(lights,count=4)=>night.selectTarget([0,1,2,3],count,()=>rolls.shift(),lights);
  assert.equal(draw(large),2);
  assert.equal(draw(large),2);
  assert.equal(draw(normal),1);
  assert.equal(draw(large,2),1,'stale target indices are excluded');
  assert.equal(draw(normal),0);
  assert.equal(rolls.length,0);
});
test('searchlight evasion applies to the actual night target before fuel, never to day attacks',()=>{
  const {evadeTerm,referenceHit}=require('../../../src/domain/combat/combat_hit');
  const base=evadeTerm(70,20,'lineAhead',1,'night');
  assert.equal(evadeTerm(70,20,'lineAhead',.65,'night',true,5),(base+5)*.2-10);
  const hit=(phase,lit)=>referenceHit({side:'enemy'},{side:'own',stype:6,evasion:70,luck:20,condition:49},{phase,lit});
  assert.equal(hit('shelling',true),hit('shelling',false));
  assert.ok(hit('night',true)>hit('night',false));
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
test('day pursuit needs 55 pre-battle morale and never charges the journey twice',t=>{
  const ally={status:'known',stype:2,hp:500,initialHp:500,armor:500,fire:40,torpedo:35,
    intrinsicTorpedo:30,openingTorpedo:false,range:1,condition:49,submarine:false,hasAircraft:false,
    nightBase:70,nightModes:[],nightGear:{accuracy:0},level:60,luck:20,evasion:50};
  const foe={...enemyRecord({apiId:1501,apiIdStatus:'verified'}),hp:1000,armor:900};
  const hit=t.mock.method(night,'hit');
  function read(value,kind='battle',practice=false){
    const prep=prepareBattle([ally],[foe],{kind,hitModel:'route',includeNight:true});
    const conditions=[value];
    const before=hit.mock.callCount();
    runScenario({...prep,practice},()=>.65,{conditions});
    assert.equal(hit.mock.callCount(),before+1);
    assert.deepEqual(conditions,[value]);
    return hit.mock.calls.at(-1);
  }
  const low=read(54),high=read(55);
  assert.equal(low.arguments[4],52);
  assert.equal(high.arguments[4],53);
  assert.ok(high.result>low.result);
  assert.equal(read(54,'nightBattle').arguments[4],54);
  assert.equal(read(54,'battle',true).arguments[4],54);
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
