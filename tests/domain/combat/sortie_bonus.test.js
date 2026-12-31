'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {sortieMultiplier,applyMapBonus,sortieBonusBadge}=require('../../../src/domain/combat/sortie_bonus');
const {prepareBattle,runScenario,scenarioPower,hitDamage}=require('../../../src/domain/combat/combat_battle');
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

test('5-6 Z light cruiser double keeps the fractional map bonus up to critical or armor',()=>{
  const ship={status:'known',stype:3,hp:54,initialHp:34,armor:76,fire:101,torpedo:100,
    intrinsicTorpedo:88,openingTorpedo:true,range:2,condition:58,submarine:false,hasAircraft:false,
    nightBase:201+Math.SQRT2,nightFit:2*Math.SQRT2,nightModes:[{id:'doubleAttack',multiplier:1.2,hits:2}],
    asw:{status:'known',normal:true,opening:false,power:0,penetration:0}};
  // Keep the target alive to measure both hits, even if the first would sink it.
  const foe={...enemyRecord({apiId:1561,apiIdStatus:'verified'}),hp:10000,armor:110};
  const prepared=prepareBattle([ship],[foe],{area:'5-6',nodeId:'Z',kind:'nightBattle',hitModel:'route',
    projected:[{master:{api_name:'矢矧改二乙',api_stype:3},items:[]}]});
  const actor=prepared.allies[0],strike=scenarioPower(actor,34,'night','lineAhead',()=>0);
  assert.deepEqual(strike,{power:245,hits:2});
  const boosted=applyMapBonus(strike.power,actor.sortieBonus);
  assert.equal(boosted,269.5);
  assert.equal(hitDamage(boosted,foe,()=>2/110),191);
  const critical=Math.floor(boosted*1.5);
  assert.equal(critical,404);
  assert.equal(runScenario(prepared,()=>0).damageByOwn[0],2*(404-77));
  // One possible pair of armor rolls consistent with the observed overkill.
  assert.deepEqual([29,104].map(n=>hitDamage(critical,foe,()=>(n+.5)/110)),[309,264]);
  assert.equal(applyMapBonus(100,1.15),115);
});

test('7-4 ASW preview applies map bonus after cap rounding and keeps fractions for armor',()=>{
  const {aswDamage,mapBonus}=require('../../../src/domain/combat/asw_combat');
  const bonus=mapBonus('7-4','J',1);
  const result=aswDamage({power:106},{hp:100,armor:1},{formation:'lineAhead',bonus});
  assert.equal(result.power,78.75);
  assert.equal(result.max,78);
});

test('selected paths group identical bonuses once and ignore unselected nodes',()=>{
  const master={api_name:'藤波改',api_stype:2};
  const profile={area:'5-6',routePaths:[{nodes:['L','N','Z']},{nodes:['L','U','Z']}],examples:[['A']]};
  assert.deepEqual(sortieBonusBadge(profile,master).bonuses.map(b=>[b.nodes,b.rate]),[[['L','N','U'],1.15],[['Z'],1.18]]);
  assert.equal(sortieBonusBadge({area:'5-6',examples:[['X']]},master),null);
  assert.equal(sortieBonusBadge({area:'5-6'},master),null);
  assert.equal(sortieBonusBadge({...profile,area:'5-5'},master),null);
  assert.deepEqual(sortieBonusBadge({area:'7-4',examples:[['J','L','P']]},{api_stype:21}).bonuses,
    [{nodes:['J','L'],effect:'对潜',rate:1.15},{nodes:['P'],effect:'对潜',rate:1.23}]);
});
