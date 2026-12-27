'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {distribution,choose}=require('../../../src/domain/combat/encounter_distribution');
const store=level=>({info:{basic:{api_level:level}}});

test('documented post-clear samples are scoped by map, stage and headquarters level',()=>{
  const node={id:'J',kind:'battle'},d=distribution(store(112),'6-4',node,'after');
  assert(d&&d.total===19888);assert.equal(d.rows.reduce((s,r)=>s+r.count,0),d.total);
  assert.equal(distribution(store(112),'6-4',node,'after','K').total,374);
  assert.equal(distribution(store(115),'6-4',node,'after','K').total,19743);
  assert.equal(distribution(store(112),'6-4',{id:'N',kind:'battle'},'after','J').total,115);
  assert(d.rows.some(r=>r.formation.ships[0].apiId===1620));
  assert(d.rows.some(r=>r.formation.ships[0].apiId!==1620));
  assert.equal(distribution(store(109),'6-4',node,'after'),null);
  assert.equal(distribution(store(112),'6-4',node,'final'),null);
  assert.equal(distribution(store(112),'6-5',node,'after'),null);
  assert.equal(choose(d,()=>0),d.rows[0].formation);
  assert.equal(choose(d,()=>.999999),d.rows.at(-1).formation);
});
test('recorded K variants include the separately observed red aircraft fleet',()=>{
  const d=distribution(store(112),'6-4',{id:'K',kind:'battle'},'after');
  assert(d.rows.some(r=>r.formation.ships[0].apiId===1618));
  const {routeAirReference}=require('../../../src/domain/routes/route_air');
  for(const encounterStage of ['unknown','before','final','after']){
    const air=routeAirReference({},'6-4',{routePaths:[{nodes:['K']}],encounterStage});
    assert.deepEqual([air.enemyAirPower,air.superiority,air.supremacy],[132,198,396]);
    const observed=air.nodes[0].airFormations.filter(r=>r.stageUncertain);
    assert.deepEqual(observed.map(row=>row.enemyShips.map(s=>s.apiId)),[
      [1618,1543,1527,1554,1576,1576],[1614,1542,1527,1554,1575,1575]
    ]);
    assert(observed.every(r=>r.finalForm===null&&r.appearanceRate===null));
    if(encounterStage!=='after')assert.equal(distribution(store(112),'6-4',{id:'K',kind:'battle'},encounterStage),null);
    else {
      const keys=air.nodes[0].airFormations.map(row=>row.enemyShips.map(s=>s.apiId).join(','));
      assert.equal(keys.length,new Set(keys).size,'do not double-weight observed fleets in the reference pool');
      assert.equal(d.rows.find(r=>r.formation.ships[0].apiId===1618).count,70,'HQ 112 still uses the observed sub-sample');
    }
  }
});

test('armored Boss reports match the entire active ordered main and escort pool at the given HQ',()=>{
  const {previewForMap}=require('../../../src/domain/routes/sortie_profile');
  const {routeEncounters}=require('../../../src/domain/combat/combat_encounters');
  const data=require('../../../data/sortie/armored_distributions.json');
  for(const [key,groups] of Object.entries(data.groups)){
    const [area,id,stage]=key.split(':');
    const profile=previewForMap(area,{phase:id==='Z'?'gauge3':undefined});
    const node=routeEncounters({...profile,routePaths:[{nodes:[id]}],encounterStage:stage,incomplete:false,truncated:false}).nodes[0];
    for(const g of groups){
      const d=distribution(store(g.min),area,node,stage);
      assert.equal(d?.total,g.total,key);
      assert.ok(d.total>=100);
      assert.equal(distribution(store(g.max),area,node,stage).total,g.total);
      assert.equal(distribution(store(g.min),area,{...node,formations:node.formations.slice(1)},stage),null);
      assert.equal(distribution(store(g.min),area,{...node,target:false},stage),null);
    }
    if(key==='5-6:Z:final'){
      const d=distribution(store(112),area,node,stage);
      assert.equal(d.total,111);
      assert.deepEqual(d.rows.map(r=>[r.formation.pattern,r.count]),[[6,33],[5,31],[4,47]]);
      assert.equal(choose(d,()=>.99).pattern,4);
      assert.equal(distribution(store(109),area,node,stage),null);
      assert.equal(distribution(store(112),area,node,'before'),null);
    }
  }
});
