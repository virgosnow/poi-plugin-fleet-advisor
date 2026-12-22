'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {evadeTerm,referenceHit,friendlyAswHit}=require('../../../src/domain/combat/combat_hit');
test('smoke scales the accuracy term before evasion; radar only mitigates shelling on its own ship',()=>{
  const {fallbackHit}=require('../../../src/domain/combat/combat_hit');
  const defender={side:'own',evasion:20,luck:0,condition:49,radar:true};
  const enemy={side:'enemy',torpedoAccuracyBonus:0},own={side:'own'};
  const values=fn=>[1,2,3].map(fn);
  const hit=(actor,phase)=>values(smokeLevel=>referenceHit(actor,defender,{phase,attackPower:50,smokeLevel}));
  assert.deepEqual(hit(enemy,'shelling'),[.5,.5,.5]);
  assert.deepEqual(hit({...enemy,radar:true},'shelling'),[.72,.64,.56]);
  for(const phase of ['torpedo','openingTorpedo']){
    assert.deepEqual(hit({...enemy,radar:true},phase),[.58,.47,.36]);
    assert.deepEqual(values(level=>fallbackHit(own,phase,level)),[.34,.32,.32]);
  }
  assert.deepEqual(values(level=>fallbackHit(own,'shelling',level)),[.19,.19,.19]);
  assert.deepEqual(values(level=>fallbackHit({...own,radar:true},'shelling',level)),[.26,.19,.19]);
  assert.deepEqual(hit(enemy,'night'),[.61,.61,.61]);assert.deepEqual(hit(enemy,'air'),[.76,.76,.76]);
  for(const phase of ['night','nightAsw','air'])assert.equal(fallbackHit(own,phase,3),.75);
  assert.equal(fallbackHit(enemy,'asw',3),.75);
  const sonar={...own,level:100,luck:0,radar:true,asw:{accuracy:{smallSonar:10,improvement:0}}};
  const sub={id:1572,torpedoReferenceStats:{luck:0}};
  assert.equal(friendlyAswHit(sonar,sub),.97);
  assert.deepEqual(values(smokeLevel=>friendlyAswHit(sonar,sub,{smokeLevel})),[.16,.16,.16]);
});
test('friendly ASW uses small sonar, improvement, morale and both formations',()=>{
  const attacker={level:50,luck:12,condition:49,asw:{accuracy:{smallSonar:0,improvement:0}}};
  const enemy={id:1572,torpedoReferenceStats:{luck:45}};
  const bare=friendlyAswHit(attacker,enemy,{attackerFormation:'lineAhead'});
  const sonar={...attacker,asw:{accuracy:{smallSonar:10,improvement:0}}};
  assert(friendlyAswHit(sonar,enemy,{attackerFormation:'lineAhead'})>bare);
  assert(friendlyAswHit(sonar,enemy,{attackerFormation:'lineAbreast'})>bare);
  assert(friendlyAswHit(sonar,enemy,{attackerFormation:'lineAbreast',defenderFormation:'echelon'})<
    friendlyAswHit(sonar,enemy,{attackerFormation:'lineAbreast',defenderFormation:'lineAhead'}));
  assert(friendlyAswHit({...sonar,condition:10},enemy)<friendlyAswHit(sonar,enemy));
  assert(friendlyAswHit({...attacker,asw:{accuracy:{smallSonar:0,improvement:4}}},enemy)>bare);
  assert.equal(friendlyAswHit({...attacker,level:null},enemy),null);
});
test('route reference uses the documented evasion cap, fuel and morale without inventing missing stats',()=>{
  assert.equal(evadeTerm(60,0,'lineAhead',1),53);
  assert.equal(evadeTerm(60,0,'lineAhead',.72),50);
  assert.equal(evadeTerm(null,0),null);
  const enemy={side:'enemy'},normal={side:'own',evasion:60,luck:0,condition:49};
  const air=referenceHit(enemy,normal,{phase:'air',fuel:1});
  assert.equal(air,.43);
  assert(referenceHit(enemy,{...normal,condition:60},{phase:'air'})<air);
  assert(referenceHit(enemy,normal,{phase:'air',fuel:.52})>air);
  assert(referenceHit(enemy,{...normal,stype:6},{phase:'night'})<referenceHit(enemy,normal,{phase:'night'}));
  assert.equal(referenceHit(enemy,{...normal,evasion:null},{phase:'air'}),null);
  assert.equal(referenceHit(normal,enemy,{phase:'air'}),null);
  assert.equal(referenceHit(enemy,normal,{phase:'torpedo'}),null,'attack power is required');
});
test('enemy torpedo hit uses attack and defense formations, evasion, fatigue and fuel',()=>{
  const enemy={side:'enemy',torpedoAccuracyBonus:70},ship={side:'own',evasion:60,luck:0,condition:49,torpedoEvasionBonus:0};
  const opts={phase:'openingTorpedo',attackPower:108,attackerFormation:'echelon',defenderFormation:'lineAbreast',fuel:1};
  assert.equal(evadeTerm(60,0,'lineAbreast',1,'torpedo'),63);
  assert.equal(referenceHit(enemy,ship,opts),.81);
  assert.equal(referenceHit(enemy,ship,{...opts,combined:true}),.75);
  assert.equal(referenceHit(enemy,ship,{...opts,attackerFormation:'lineAbreast'}),.11);
  assert(referenceHit(enemy,ship,{...opts,defenderFormation:'lineAhead'})>referenceHit(enemy,ship,opts));
  assert(referenceHit(enemy,{...ship,condition:60},opts)<referenceHit(enemy,ship,opts));
  assert(referenceHit(enemy,ship,{...opts,fuel:.52})>referenceHit(enemy,ship,opts));
  assert(referenceHit(enemy,{...ship,torpedoEvasionBonus:4.5},opts)<referenceHit(enemy,ship,opts));
  assert.equal(referenceHit(enemy,{...ship,evasion:null},opts),null);
  assert.equal(referenceHit(enemy,{...ship,torpedoEvasionBonus:null},opts),null);
});
test('known enemy torpedo accuracy bonuses are distinct from unknown ships',()=>{
  const {enemyTorpedoBonus}=require('../../../src/domain/combat/combat_hit');
  assert.equal(enemyTorpedoBonus('潜水ソ級elite'),60);assert.equal(enemyTorpedoBonus('潜水ソ級flagship'),70);
  assert.equal(enemyTorpedoBonus('未知の敵艦'),null);
});
test('enemy level, luck and equipment accuracy affect the torpedo reference',()=>{
  const {enemies}=require('../../../data/sortie/enemy_accuracy.json');
  assert.deepEqual(enemies['1571'],{level:50,luck:30,equipmentAccuracy:0});
  assert.deepEqual(enemies['1572'],{level:50,luck:45,equipmentAccuracy:0});
  // Adjacent equipment labels beginning with digits must not be concatenated
  // into a previous equipment's accuracy value during the Wiki import.
  assert.equal(enemies['1613'].equipmentAccuracy,15);
  assert.equal(enemies['1665'].equipmentAccuracy,22);
  const enemy={side:'enemy',torpedoAccuracyBonus:70,torpedoReferenceStats:enemies['1572']};
  const ship={side:'own',evasion:60,luck:0,condition:49,torpedoEvasionBonus:0};
  const options={phase:'openingTorpedo',attackPower:108,attackerFormation:'echelon',defenderFormation:'lineAbreast'};
  assert.equal(referenceHit(enemy,ship,options),.88);
  assert(referenceHit({...enemy,torpedoReferenceStats:{...enemy.torpedoReferenceStats,equipmentAccuracy:10}},ship,options)>.88);
  assert(referenceHit({...enemy,torpedoReferenceStats:{...enemy.torpedoReferenceStats,luck:0}},ship,options)<.88);
});
test('imported enemy references map to known identities and bounded numeric fields',()=>{
  const {enemies}=require('../../../data/sortie/enemy_accuracy.json');
  const catalog=new Set(require('../../../data/sortie/enemy_catalog.json').enemies.map(row=>String(row.apiId)));
  assert(Object.keys(enemies).length>=100);
  for(const [id,row] of Object.entries(enemies)){
    assert(catalog.has(id),id);
    assert(Number.isInteger(row.level)&&row.level>=1&&row.level<=999,id);
    assert(Number.isInteger(row.luck)&&row.luck>=0&&row.luck<=200,id);
    assert(Number.isInteger(row.equipmentAccuracy)&&Math.abs(row.equipmentAccuracy)<=200,id);
  }
});
