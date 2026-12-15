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
