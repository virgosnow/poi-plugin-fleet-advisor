'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {friendlySurfaceHit,referenceHit}=require('../../../src/domain/combat/combat_hit');
const {chance}=require('../../../src/domain/combat/critical_reference');
const {enemyRecord}=require('../../../src/domain/combat/combat_encounters');
const {prepareBattle,runScenario}=require('../../../src/domain/combat/combat_battle');
const enemy=apiId=>enemyRecord({apiId,apiIdStatus:'verified'});
const own={status:'known',side:'own',stype:3,level:64,luck:16,condition:49,hp:100,armor:100,evasion:60,
  fire:95,torpedo:0,intrinsicTorpedo:0,range:1,accuracy:{shelling:3.75,torpedo:6.25,fit:-2}};
const target={side:'enemy',evasion:60,luck:0};

test('day shelling floors the equipment term before formation, then applies fit and target evasion',()=>{
  const calc=(attacker,other={})=>friendlySurfaceHit(attacker,target,{phase:'shelling',...other});
  // floor(90 + 16 + 6 + 3.75) - 2 fit - 53 avoidance + 1.
  assert.equal(calc(own),.61);assert.equal(calc({...own,stype:1}),.48);
  assert.equal(calc(own,{attackerFormation:'doubleLine'}),.84);
  assert.equal(calc(own,{attackerFormation:'echelon'}),.61);
  assert.equal(calc(own,{attackerFormation:'lineAbreast'}),.84);
  assert.deepEqual([28,29,32,33,52,53].map(condition=>calc({...own,condition})),[.11,.38,.38,.61,.61,.84]);
  assert.equal(calc({...own,accuracy:{shelling:-4,fit:0}}),.56);
  for(const prop of ['condition','luck','level','accuracy'])assert.equal(calc({...own,[prop]:null}),null);
  assert.equal(friendlySurfaceHit(own,{...target,installation:true},{phase:'shelling'}),.61);
  for(const other of [{evasion:null},{luck:null},{submarine:true}])
    assert.equal(friendlySurfaceHit(own,{...target,...other},{phase:'shelling'}),null);
  assert.equal(calc({...own,carrier:true}),.61);assert.equal(calc(own,{phase:'night'}),null);
});

test('both torpedo volleys use current power, not gun fit, enemy innate bonuses or shelling counters',()=>{
  for(const phase of ['openingTorpedo','torpedo']){
    const calc=(actor,opts={})=>friendlySurfaceHit(actor,target,{phase,attackPower:90,...opts});
    assert.equal(calc(own),.79);assert.equal(calc(own,{attackPower:89}),.78);
    assert.equal(calc(own,{attackPower:null}),null);assert.equal(calc(own,{attackPower:0}),.61);
    assert.equal(calc({...own,torpedoAccuracyBonus:50,accuracy:{torpedo:6.25,fit:25}}),.79);
    assert.equal(calc(own,{attackerFormation:'doubleLine'}),.52);
    assert.equal(calc(own,{attackerFormation:'echelon'}),.42);
    assert.deepEqual([28,29,32,33,52,53].map(condition=>calc({...own,condition})),[.11,.39,.39,.79,.79,.97]);
    assert.equal(calc({...own,accuracy:{torpedo:null}}),null);
    assert.deepEqual([0,1,2,3].map(smokeLevel=>friendlySurfaceHit(own,{evasion:14,luck:1},{phase,attackPower:90,smokeLevel})),[.97,.44,.41,.41]);
  }
});

test('enemy formation advantage applies only to normal shelling, with all three counter pairs',()=>{
  const hit=(attackerFormation,defenderFormation,opts={})=>referenceHit(target,own,{phase:'shelling',attackerFormation,defenderFormation,...opts});
  for(const [from,counter] of [['doubleLine','lineAbreast'],['echelon','lineAhead'],['lineAbreast','echelon']]){
    assert.equal(hit(from,counter),hit('lineAhead',counter));
    assert.equal(hit(from,'doubleLine'),hit('lineAhead','doubleLine')+.2);
  }
  for(const opts of [{special:true},{combined:true},{phase:'night'},{phase:'air'}])
    assert.equal(hit('doubleLine','lineAhead',opts),hit('lineAhead','lineAhead',opts));
  // floor(120 × .69) - 55 avoidance + 1.
  assert.equal(hit('doubleLine','lineAhead',{smokeLevel:1}),.28);
});

test('actual route fire uses reviewed target evasion, including explicit attacks and preserving missing-data fallback',()=>{
  const shot=(id,opts={},special=false)=>{
    const foe={...enemy(id),hp:1000,armor:0,torpedo:0,fire:0};
    const prep=prepareBattle([own],[foe],{hitModel:'route',...opts});
    if(special)prep.special={rate:1,hpLimits:[],attacks:[{index:0,power:200,hits:1}]};
    return runScenario(prep,()=>.8).enemyHp[0];
  };
  assert.equal(shot(1501),900);assert.equal(shot(1595),1000);
  assert.equal(shot(1598),1000);assert.equal(shot(1501,{hitModel:undefined}),1000);
  assert.equal(shot(1501,{},true),800);
  assert.equal(shot(1501,{ownSpotting:[[{id:'doubleAttack',chance:1,multiplier:1.2,hits:2}]]}),760);
});

test('route opening and closing torpedoes gain accuracy against a known low-evasion target',()=>{
  const foe={...enemy(1501),hp:1000,armor:0,torpedo:0,fire:0};
  const sub={...own,stype:13,submarine:true,torpedo:85,intrinsicTorpedo:85,openingTorpedo:true};
  const shot=hitModel=>runScenario(prepareBattle([sub],[foe],{hitModel}),()=>.8).enemyHp[0];
  assert.equal(shot('route'),820);assert.equal(shot(undefined),1000);
});

test('depth attacks use the ASW critical threshold without changing aviation or night attacks',()=>{
  for(const phase of ['openingAsw','asw']){
    assert.equal(chance(phase,.97,0,'depth'),.11);
    assert.equal(chance(phase,.97,0,'air'),.13);
    assert.equal(chance(phase,.97),.13);
  }
  assert.equal(chance('nightAsw',.97,0,'depth'),chance('nightAsw',.97));
  assert.equal(chance('torpedo',.11),.05);assert.equal(chance('shelling',.97),.13);
  const shot=mode=>{
    const attacker={...own,asw:{mode,status:'known',opening:true,normal:true,hull:50,power:100,accuracy:{smallSonar:12,improvement:0}}};
    const target={...enemy(1532),hp:1000,armor:0,torpedo:0};
    return runScenario(prepareBattle([attacker],[target],{kind:'asw',hitModel:'route'}),()=>.12).enemyHp[0];
  };
  // ASW retains minimum armour 1: two normal hits of 59 vs two criticals of 89.
  assert.equal(shot('depth'),882);assert.equal(shot('air'),822);
});

test('route AP bonus follows the firing hull and applies once on top of capped salvo power',()=>{
  const defender={...enemy(1974),hp:1000,armor:0,torpedo:0,fire:0};
  const shot=(penetration,roll,salvo=false)=>{
    const p=prepareBattle([{...own,penetration}],[defender],{hitModel:'route'});
    if(salvo)p.special={rate:1,hpLimits:[],attacks:[{index:0,power:200,hits:1}]};
    return runScenario(p,()=>roll).enemyHp[0];
  };
  assert.equal(shot(0,.5),900);
  assert.equal(shot(2,.5),890);
  assert.equal(shot(0,.8,true),1000);
  assert.equal(shot(2,.8,true),780);
  assert.equal(shot(2,.9,true),1000);
});
