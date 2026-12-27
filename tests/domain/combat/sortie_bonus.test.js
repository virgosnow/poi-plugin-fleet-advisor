'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {sortieMultiplier}=require('../../../src/domain/combat/sortie_bonus');
const {prepareBattle,runScenario}=require('../../../src/domain/combat/combat_battle');
const {enemyRecord}=require('../../../src/domain/combat/combat_encounters');

test('5-6 named and class bonuses respect node boundaries without stacking',()=>{
  const at=(node,api_name,api_stype=2)=>sortieMultiplier('5-6',node,{api_name,api_stype});
  assert.equal(at('C2','敷波改二'),1.13);
  assert.equal(at('G','朝潮改二丁'),1.16);
  assert.equal(at('N','玉波改'),1.15);
  assert.equal(at('Z','藤波改'),1.18);
  assert.equal(at('Z','島風改'),1.12);
  assert.equal(at('N','最上改二特',6),1.1);
  assert.equal(at('Z','夕立改二'),1.1);
  assert.equal(at('Z','香取改',21),1.1);
  assert.equal(at('X','島風改'),1);
  assert.equal(at('Z','大井改二',4),1);
  assert.equal(at('Z','鈴谷航改二',7),1);
  assert.equal(sortieMultiplier('6-5','Z',{api_name:'島風改',api_stype:2}),1);
});

test('5-6 multiplier actually reaches friendly shelling before armor and does not change enemy fire',()=>{
  const ship={status:'known',stype:2,hp:1000,initialHp:1000,armor:0,fire:95,torpedo:0,
    intrinsicTorpedo:0,openingTorpedo:false,range:1,condition:49,submarine:false,hasAircraft:false,
    nightBase:95,asw:{status:'known',normal:false,opening:false,power:0,penetration:0}};
  const foe={...enemyRecord({apiId:1501,apiIdStatus:'verified'}),hp:10000,armor:0,fire:30,torpedo:0};
  const run=nodeId=>runScenario(prepareBattle([ship],[foe],{area:'5-6',nodeId,
    projected:[{master:{api_name:'島風改',api_stype:2},items:[]}]}),()=>.3);
  const normal=run('X'),bonus=run('Z');
  assert.equal(10000-normal.enemyHp[0],100);
  assert.equal(10000-bonus.enemyHp[0],112);
  assert.deepEqual(bonus.ownHp,normal.ownHp);
});
