'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {enemyAswPower}=require('../../../src/domain/combat/combat_air_asw');
const {prepareBattle,runScenario,random}=require('../../../src/domain/combat/combat_battle');
const {formationRecords}=require('../../../src/domain/combat/combat_encounters');
const {nodes}=require('../../../data/sortie/encounters/7-5.json');
const fleet=[2,2,2,3,14,7].map(stype=>({status:'known',stype,submarine:stype===14,
  hp:30,initialHp:30,armor:16,evasion:49,luck:12,fire:10,torpedo:42,range:1,condition:49}));
const enemy=apiId=>({apiId,status:'known'});
const formations=id=>formationRecords(nodes[id]).formations;
const prepare=(id,row,options={})=>prepareBattle(fleet,row.ships,{area:'7-5',nodeId:id,
  kind:nodes[id].kind,enemyFormation:row.formation[0],hitModel:'route',...options});

test('7-5 A and two-round aviation never require or execute enemy ASW turns',()=>{
  for(const row of formations('A')){
    const p=prepare('A',row);
    assert(p.foes.some(s=>s.aswCapable&&s.enemyAsw.status==='unknown'));
    assert.deepEqual(p.blockingReasonCodes,[]);
  }
  // The same enemy with unresolved depth power still blocks an ordinary battle.
  const row=formations('E').at(-1);
  for(const kind of ['aerialRaid','aerialCombat']){
    const enemyAir=[{status:'known',attacks:[{powerMin:50,powerMax:50}]}];
    const p=prepare('E',row,{kind,enemyAir}),trace=[];
    assert.deepEqual(p.blockingReasonCodes,[]);
    const result=runScenario(p,random(7),{trace});
    assert.equal(result.status,'estimated');
    assert.deepEqual(trace.map(a=>a.stage),kind==='aerialRaid'?['air']:['air','air2']);
    assert.equal(result.ownHp[4],fleet[4].hp);
  }
  for(const p of formations('E').map(r=>prepare('E',r)))assert(p.blockingReasonCodes.includes('enemyAswUnknown'));
});

test('7-5 C/J have checked Ro and Nu readings; unknown PT strength remains unresolved',()=>{
  for(const id of ['B','C','D','J','T'])for(const row of formations(id))
    assert.deepEqual(prepare(id,row).blockingReasonCodes,[],id);
  for(const id of [1637,1638,1639,1640])assert.equal(enemyAswPower(enemy(id)).status,'unknown');
  const ro=enemyAswPower(enemy(1622));
  assert.equal(ro.status,'known');assert.equal(ro.mode,'depth');assert.equal(ro.smallSonar,20);
  assert.equal(ro.powerMin,ro.powerMax);assert.equal(Math.floor(ro.powerMin),61);
  assert.equal(enemyAswPower(enemy(1622),{phase:'night',nightStart:false}).powerMax,0);
  const nu=slotRemaining=>enemyAswPower(enemy(1762),{slotRemaining});
  const full=nu({1:[23,23],2:[23,23]});
  assert.equal(full.status,'known');assert.equal(full.eligible,true);assert.equal(full.referencePower,21.5);
  const partial=nu({1:[1,23],2:[0,23]});
  assert.equal(partial.status,'partial');assert.equal(partial.powerMin,14);assert.equal(partial.referencePower,21.5);
  assert.equal(nu({1:[0,0],2:[1,23]}).powerMin,15.5);
  assert.equal(nu({1:[0,0],2:[0,0]}).eligible,false);
  assert.equal(nu({1:[0,24]}).status,'unknown');
  assert.equal(enemyAswPower(enemy(1762),{phase:'night',nightStart:true}).eligible,false);
  assert.equal(enemyAswPower(enemy(1523)).eligible,false);
});

test('7-5 ASW rules require the documented enemy loadout',()=>{
  const {enemies}=require('../../../data/sortie/enemy_catalog.json');
  for(const id of [1622,1762]){
    const slot=enemies.find(s=>s.apiId===id).equipment[2],name=slot.name;
    try{slot.name='unknown';assert.equal(enemyAswPower(enemy(id)).status,'unknown');}
    finally{slot.name=name;}
  }
});
