'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const rules=require('../../../src/domain/combat/surface_rules');
const {equipment}=require('../../../src/domain/combat/night_surface');
const {prepareBattle}=require('../../../src/domain/combat/combat_battle');
const {enemyRecord}=require('../../../src/domain/combat/combat_encounters');
const {friendlySurfaceHit}=require('../../../src/domain/combat/combat_hit');

test('AP shell damage and hit modifiers have different equipment priorities and only affect day shelling',()=>{
  const bonus=(types,phase='shelling',apTarget=true)=>rules.shellBonus(
    {penetration:rules.penetration(types.map(type=>({type})))},{apTarget},phase);
  assert.deepEqual(bonus([3,19]),{power:108,hit:1.1});
  assert.deepEqual(bonus([38,19,13]),{power:110,hit:1.25});
  assert.deepEqual(bonus([3,4,19]),{power:115,hit:1.2});
  assert.deepEqual(bonus([3,4,19,12,13]),{power:115,hit:1.3});
  assert.equal(bonus([4,19]),null);
  assert.equal(bonus([3,19],'night'),null);
  assert.equal(bonus([3,19],'shelling',false),null);
});

test('flagship protection uses only eligible targets above 75% HP, once per attack',()=>{
  const ships=[{hp:80},{hp:80},{hp:80,submarine:true},{hp:80},{hp:80,installation:true},{hp:80}];
  function choose(formation,hp,rolls){
    return rules.protect(0,ships,[20,60,80,hp,80,80],[0,1,2,3,4],5,formation,()=>{
      assert.ok(rolls.length);
      return rolls.shift();
    });
  }
  assert.equal(choose('lineAhead',60,[]),0);
  assert.equal(choose('lineAhead',61,[.45]),0);
  assert.equal(choose('doubleLine',61,[.45,.2]),3);
  assert.equal(choose('diamond',61,[.74,.99]),3);
  ships[0].installation=true;
  assert.equal(choose('diamond',80,[]),0);
});

test('night cruiser gun bonus is per eligible hull, independent of number of guns',()=>{
  const gun={type:2,master:{api_name:'20.3cm（3号）連装砲'}};
  assert.equal(equipment([gun,gun],{api_stype:6}).gunHit,10);
  assert.equal(equipment([gun],{api_stype:3}).gunHit,undefined);
  assert.equal(equipment([gun],{api_stype:16,api_name:'三隈改二特'}).gunHit,10);
});

test('unknown carrier evasion uses a separate class estimate and preserves the source',()=>{
  const own={status:'known',side:'own',stype:9,level:98,luck:18,condition:49,hp:100,armor:100,evasion:60,
    fire:95,torpedo:0,intrinsicTorpedo:0,range:1,accuracy:{shelling:3.75,torpedo:6.25,fit:-2},penetration:2};
  const enemy=enemyRecord({apiId:1974,apiIdStatus:'verified'}),before=JSON.stringify(enemy);
  const {foes:[target]}=prepareBattle([own],[enemy],{hitModel:'route'});
  assert.equal(target.apTarget,true);
  assert.equal(target.referenceEvasion,47.5);
  assert.ok(target.evasion==null);
  const hit=defender=>friendlySurfaceHit(own,defender,{phase:'shelling'});
  assert.ok(hit(target)>0);
  assert.equal(hit(target),hit({...target,evasion:47.5}));
  assert.equal(hit({...target,evasion:90}),hit({...target,evasion:90,referenceEvasion:1}));
  assert.equal(JSON.stringify(enemy),before);
});
