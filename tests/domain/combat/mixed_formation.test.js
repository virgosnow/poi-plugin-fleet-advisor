'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {prepareBattle}=require('../../../src/domain/combat/combat_battle');
const {enemyRecord}=require('../../../src/domain/combat/combat_encounters');
const {chooseMixedFormation}=require('../../../src/domain/combat/route_estimate');
const enemy=id=>enemyRecord({apiId:id,apiIdStatus:'verified'});
const ship={status:'known',stype:2,hp:30,initialHp:30,armor:20,fire:30,torpedo:0,
  intrinsicTorpedo:0,openingTorpedo:false,range:1,condition:49,submarine:false,hasAircraft:false};
test('mixed-node formation compares the actual fleet and is stable across route seeds',()=>{
  const fleet=power=>Array.from({length:6},()=>({...ship,asw:{status:'known',normal:true,opening:true,power,penetration:0}}));
  const prepare=power=>prepareBattle(fleet(power),[enemy(1527),enemy(1572),enemy(1572)],{kind:'battle'});
  const weak=chooseMixedFormation(prepare(0),{nodeId:'J'});
  const strong=chooseMixedFormation(prepare(100),{nodeId:'J'});
  assert.equal(weak.ownFormation,'doubleLine');
  assert.notEqual(chooseMixedFormation(prepare(0),{nodeId:'J',reservedFormation:'doubleLine'}).ownFormation,'doubleLine',
    'do not spend a reserved Nelson salvo on the mixed approach');
  assert.equal(strong.ownFormation,'lineAbreast');
  assert.equal(chooseMixedFormation(prepare(100),{nodeId:'J',seed:123}).ownFormation,strong.ownFormation);
  const pure=prepareBattle(fleet(100),[enemy(1572)],{kind:'asw'});
  assert.equal(chooseMixedFormation(pure,{nodeId:'J'}),pure);
  const short=prepareBattle(fleet(100).slice(0,3),[enemy(1527),enemy(1572)]);
  assert.equal(chooseMixedFormation(short,{nodeId:'J'}),short);
});
