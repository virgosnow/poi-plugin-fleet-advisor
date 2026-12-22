'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {enemyAswHit,enemyTorpedoBonus,referenceHit,friendlySurfaceHit}=require('../../../src/domain/combat/combat_hit');
const {prepareBattle,runScenario}=require('../../../src/domain/combat/combat_battle');
const {enemyRecord}=require('../../../src/domain/combat/combat_encounters');
const {enemyAswPower,deriveFriendlyAir}=require('../../../src/domain/combat/combat_air_asw');
const fixture=require('../../helpers/workbench_fixture');
const enemy=apiId=>enemyRecord({apiId,apiIdStatus:'verified'});
const sub={status:'known',stype:13,level:64,luck:8,condition:49,hp:100,armor:0,evasion:40,
  fire:0,torpedo:0,intrinsicTorpedo:0,range:1,submarine:true};
const prep=id=>prepareBattle([sub],[enemy(id)],{hitModel:'route'});

test('1576 uses provisional total evasion 52, distinct from 48 and the missing-target fallback',()=>{
  const foe=prep(1576).foes[0],shot=target=>friendlySurfaceHit({level:64,luck:16,condition:49,stype:3,
    accuracy:{fit:0,shelling:0}},target,{phase:'shelling'});
  assert.equal(foe.evasion,52);assert.equal(foe.luck,36);
  assert.equal(shot(foe),.60);assert.equal(shot({...foe,evasion:48}),.61);
  assert.equal(shot({...foe,evasion:null}),null);
});

test('enemy ASW counts small sonar only, never a recon, projector, accuracy stat or torpedo bonus',()=>{
  const basic=prep(1501).foes[0],strong=prep(1575).foes[0];
  assert.equal(enemyAswPower(enemy(1505)).smallSonar,0);
  assert.equal(enemyAswPower(enemy(1577)).smallSonar,0);
  assert.equal(enemyAswPower(enemy(1555)).smallSonar,9);
  assert.equal(strong.enemyAsw.smallSonar,16);
  assert.equal(enemyAswHit(basic,sub),.38);assert.equal(enemyAswHit(strong,sub),.77);
  assert.equal(enemyAswHit({...basic,torpedoAccuracyBonus:70,torpedoReferenceStats:{level:1,luck:1,equipmentAccuracy:99}},sub,{smokeLevel:3}),.38);
  assert.equal(enemyAswHit(basic,sub,{attackerFormation:'doubleLine'}),.54);
  assert.equal(enemyAswHit(basic,sub,{attackerFormation:'doubleLine',defenderFormation:'lineAbreast'}),.36);
  for(const opts of [{combined:true},{phase:'nightAsw'},{condition:null},{fuel:null}])assert.equal(enemyAswHit(basic,sub,opts),null);
  assert.equal(enemyAswHit({...basic,enemyAsw:{...basic.enemyAsw,smallSonar:null}},sub),null);
  assert.equal(enemyAswHit({...basic,torpedoReferenceStats:null},sub),null);
  assert.equal(enemyAswHit({...basic,enemyAsw:{mode:'air',eligible:true}},sub),null);
});

test('each target uses its own pre-battle fuel and condition, with no leakage between replays',()=>{
  const bare=prep(1501),strong=prep(1575),run=(p,options)=>runScenario(p,()=>.6,options).ownHp[0];
  assert.equal(run(bare,{fuel:1,fuelByShip:[.2]}),88);assert.equal(run(bare,{fuel:.2,fuelByShip:[1]}),100);
  assert.equal(run(strong,{conditions:[53]}),100);assert.equal(run(strong,{conditions:[49]}),57);
  assert.equal(run(strong),57);assert.equal(strong.allies[0].condition,49);
  assert.deepEqual([28,29,32,33,52,53].map(condition=>enemyAswHit(bare.foes[0],sub,{condition})),[.52,.45,.45,.38,.38,.26]);
});

test('ordinary enemy echelon uses the reviewed alternative, not a blanket line-abreast exception',()=>{
  const torp={side:'enemy',torpedoAccuracyBonus:0,torpedoReferenceStats:{level:1,luck:1,equipmentAccuracy:0}};
  const ship={side:'own',evasion:10,luck:0,condition:49};
  const opts={phase:'torpedo',attackPower:51,attackerFormation:'echelon'};
  // floor(85+2+1.5+10)=98, floor(98 × .75)=73, then subtract avoidance.
  assert.equal(referenceHit(torp,ship,opts),.64);
  assert.equal(referenceHit(torp,ship,{...opts,defenderFormation:'lineAbreast'}),.60);
  assert.equal(enemyTorpedoBonus('PT小鬼群'),null);
  for(const [id,expected] of [[1637,null],[1638,80],[1639,90],[1640,null]])assert.equal(prep(id).foes[0].torpedoAccuracyBonus,expected);
});

test('aviation ASW proficiency counts surviving eligible slots, not the first surviving slot as flagship',()=>{
  const store=fixture(),master=store.const.$ships[1];Object.assign(master,{api_stype:7,api_name:'大鷹改',api_maxeq:[8,6,4],api_slot_num:3});
  const entry={id:1,slots:[101,102,103],ex:-1};
  for(const [i,type] of [8,11,25].entries()){
    store.const.$equips[21+i]={api_id:21+i,api_type:[0,0,type,0],api_name:'試験機',api_tais:8,api_baku:4,api_raig:8};
    store.info.equips[101+i]={api_id:101+i,api_slotitem_id:21+i,api_level:0,api_alv:7};
  }
  const read=slotRemaining=>deriveFriendlyAir(store,entry,{aviationAsw:true,slotRemaining}).aswCriticalDamage||0;
  assert(Math.abs(read({0:8,1:6,2:4})-.3)<1e-9);assert.equal(read({0:0,1:1,2:4}),.1);
  assert.equal(read({0:0,1:0,2:4}),0);master.api_name='速吸改';assert.equal(read({0:8,1:6,2:4}),0);
});

test('only normal air ASW critical damage benefits, not opening ASW or normal hit damage',()=>{
  const ally={...sub,submarine:false,stype:7,asw:{mode:'air',status:'known',normal:true,opening:true,hull:40,power:100,
    accuracy:{smallSonar:0,improvement:0}}};
  const run=(bonus,roll)=>runScenario(prepareBattle([ally],[{...enemy(1532),hp:1000,armor:0,torpedo:0}],
    {kind:'asw',hitModel:'route',ownAir:[{status:'known',attacks:[],aswCriticalDamage:bonus}]}),()=>roll).enemyHp[0];
  assert.equal(run(0,.01)-run(.2,.01),18);
  assert.equal(run(0,.3),run(.2,.3));
});
