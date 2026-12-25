'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const balloon=require('../../../src/domain/combat/balloon');
const {prepareBattle,runScenario}=require('../../../src/domain/combat/combat_battle');
const {enemyRecord}=require('../../../src/domain/combat/combat_encounters');
const item=(id=513)=>({instance:{api_slotitem_id:id},master:{api_id:id}});
const carrier=(...items)=>({items});
const ship={status:'known',stype:2,hp:1000,initialHp:1000,armor:0,fire:95,torpedo:0,
  intrinsicTorpedo:0,openingTorpedo:false,range:1,condition:49,submarine:false,hasAircraft:false,
  nightBase:95,asw:{status:'known',normal:false,opening:false,power:0,penetration:0}};
const foe={...enemyRecord({apiId:1501,apiIdStatus:'verified'}),hp:10000,armor:0,fire:0,torpedo:0};
test('balloons count equipped ships including multiple items only once and cap at three',()=>{
  const fleet=[carrier(item(),item()),carrier(item()),carrier(item()),carrier(item())];
  assert.deepEqual(balloon.reading('6-4','N','battle',fleet),{status:'active',ships:4,multiplier:1.06});
  assert.equal(balloon.reading('3-5','H','battle',[carrier(item(),item())]).multiplier,1.02);
  for(const [area,node] of [['3-5','H'],['4-3','N'],['4-5','T'],['6-4','N']])
    assert.equal(balloon.reading(area,node,'battle',[carrier(item())]).status,'active');
  assert.equal(balloon.reading('7-5','Q','battle',[carrier(item())]).status,'inactive');
  assert.equal(balloon.reading('6-4','N','aerialRaid',[carrier(item())]).status,'inactive');
  assert.equal(balloon.reading('6-4','N','nightBattle',[carrier(item())]).status,'inactive');
  assert.equal(balloon.reading('6-4','A','battle',[carrier(item())]).status,'unknown');
  assert.equal(balloon.reading('6-4','N','battle',[carrier(item(999))]).multiplier,1);
  assert.equal(balloon.postCap(100,1.06),106);
});
test('balloon boosts daytime shelling after cap while night and unknown nodes stay unchanged',()=>{
  const prep=(node,items,includeNight=false)=>prepareBattle([ship],[foe],{area:'6-4',nodeId:node,projected:[carrier(...items)],includeNight});
  const damage=p=>10000-runScenario(p,()=>.3).enemyHp[0];
  assert.equal(damage(prep('N',[])),100);
  assert.equal(damage(prep('N',[item(),item()])),102);
  assert.equal(damage(prep('X',[item()])),100);
  assert.match(prep('X',[item()]).reasons.join('；'),/是否生效待确认/);
  assert.equal(damage(prep('N',[],true)),195);
  assert.equal(damage(prep('N',[item()],true)),197,'night power is unaffected');
  const heavy={...ship,fire:265};
  const capped=prepareBattle([heavy],[foe],{area:'6-4',nodeId:'N',projected:[carrier(item())]});
  assert.equal(damage(capped),Math.floor(Math.floor(220+Math.sqrt(50))*1.02),'the 2% is applied after the day cap');
});
test('balloon boosts friendly opening aviation but never the independent jet stage',()=>{
  const attack={status:'known',attacks:[{powerMin:100,powerMax:100,referencePowers:[100]}]};
  const prep=items=>prepareBattle([{...ship,hasAircraft:true}],[foe],{
    area:'6-4',nodeId:'N',projected:[carrier(...items)],ownAir:[attack]});
  const plain=prep([]),boosted=prep([item()]);
  assert.equal(runScenario(plain,()=>.3).enemyHp[0]-runScenario(boosted,()=>.3).enemyHp[0],4,
    'one air attack and one shelling attack each receive 2%');
  plain.ownJet=[attack];boosted.ownJet=[attack];
  assert.equal(runScenario(plain,()=>.3).enemyHp[0]-runScenario(boosted,()=>.3).enemyHp[0],4);
});
test('battle forwards the balloon multiplier to land-base waves',()=>{
  const prep=items=>prepareBattle([ship],[foe],{area:'6-4',nodeId:'N',projected:[carrier(...items)]});
  const plain=prep([]),boosted=prep([item()]);
  const slot={itemId:1,slotId:1,count:18,type:47,aa:0,proficiency:[0,0],torpedo:10,fire:10,asw:0,stars:0,rank:0};
  plain.landBase=boosted.landBase={waves:[{rid:1,slots:[slot],reconMultiplier:1}],enemyAirPower:0};
  assert(runScenario(plain,()=>.3).enemyHp[0]-runScenario(boosted,()=>.3).enemyHp[0]>2,
    'land-base and daytime shelling both receive the bonus');
});
