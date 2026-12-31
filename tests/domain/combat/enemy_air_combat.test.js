'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {enemyCapability,enemyAirCombat,modes,loadout}=require('../../../src/domain/combat/enemy_air_combat');
const {routeAirReference}=require('../../../src/domain/routes/route_air');
const data=require('../../../data/sortie/enemy_air_combat.json');
test('structured enemy air-combat annotations match the current catalog',()=>{
 for(const id of Object.keys(data.ships)){
  const value=enemyCapability(id),row=data.ships[id];
  assert.equal(loadout(id),row,`stale aircraft signature: ${id}`);
  if(row.spotting===true||row.carrierCutin===true&&row.carrierCiConfirmed===true)assert.equal(value,true,id);
  else if(row.carrierCutin===true)assert.equal(value,null,id);
  else if(row.spotting===false&&row.carrierCutin===false)assert.equal(value,false,id);
  else assert.equal(value,null,id);
 }
 assert.equal(enemyCapability(-1),null);
});
test('observed carrier cut-ins require the matching variant, air state and live aircraft',()=>{
 for(const id of [1616,1617,1971,1974]){
  assert.equal(enemyCapability(id),true);
  assert.ok(modes(id,0,new Map(),'loss').some(m=>m.id==='FBA'));
  assert.deepEqual(modes(id,0,new Map(),'parity'),[]);
  assert.deepEqual(modes(id,0,new Map([['0:1',0],['0:2',0],['0:3',0]]),'loss'),[]);
 }
});
test('day attack modes use this ship, air state and surviving equipment slots',()=>{
 const remaining=new Map();
 assert.deepEqual(modes(1527,0,remaining,'parity'),[]);
 assert.deepEqual(modes(1527,0,remaining,'superiority'),[]);
 assert.deepEqual(modes(1527,0,remaining,'disadvantage').map(mode=>mode.id),['doubleAttack']);
 remaining.set('0:3',0);
 assert.deepEqual(modes(1527,0,remaining,'loss'),[],'lost reconnaissance suppresses spotting');
 remaining.clear();
 assert.equal(modes(1512,0,remaining,'loss'),null,'aircraft alone do not prove an enemy can use CI');
 assert.deepEqual(modes(1618,0,remaining,'loss').map(mode=>mode.id),['FBA','BA']);
 remaining.set('0:0',0);
 assert.deepEqual(modes(1618,0,remaining,'loss').map(mode=>mode.id),['BA']);
 remaining.set('0:1',0);
 assert.deepEqual(modes(1618,0,remaining,'loss'),[],'lost bomber suppresses carrier CI');
 assert.equal(modes(-1,0,remaining,'loss'),null,'unknown loadout is not a verified negative');
});
test('all catalogued normal-map surface encounters have an explicit annotation or unknown',()=>{
 const fs=require('node:fs'),path=require('node:path'),dir=path.resolve(__dirname,'../../../data/sortie/encounters');
 const catalog=new Set(require('../../../data/sortie/enemy_catalog.json').enemies.map(enemy=>enemy.apiId));
 for(const file of fs.readdirSync(dir).filter(name=>/^\d-\d+\.json$/.test(name))){
  const nodes=require(path.join(dir,file)).nodes;
  for(const node of Object.values(nodes))if(['battle','aerialCombat'].includes(node.kind))
   for(const phase of Object.values(node.phases||{}))for(const formation of phase.patterns||[])
    for(const ship of [...(formation.enemyShips||[]),...(formation.escortFleet?.enemyShips||[])])
     if(catalog.has(ship.apiId))assert(data.ships[ship.apiId],`${file}: ${ship.apiId}`);
 }
});
test('7-4 identifies shelling threats by formation, not air power alone',()=>{
 const ref=routeAirReference({},'7-4',{routePaths:[{nodes:['A','B','E','J','L','P']}],encounterStage:'before'});
 const read=id=>ref.nodes.find(node=>node.id===id).enemyAirCombat;
 assert.equal(read('E').potential,false,'air raids have no shelling');
 assert.equal(read('J').potential,true,'the heavy cruiser can perform spotting');
 assert.equal(read('L').potential,false,'destroyers and submarines have no listed daytime cut-in');
 assert.equal(read('P').potential,true,'another Boss formation contains a verified spotting-capable escort');
 assert.equal(enemyCapability(2059),null,'Boss carrier equipment alone does not prove its CI capability');
 assert.deepEqual(enemyAirCombat([{enemyShips:[{apiId:-1}]}],'battle'),{status:'partial',potential:null,maxShips:null});
});
