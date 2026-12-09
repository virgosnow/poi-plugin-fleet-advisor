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
  const air=routeAirReference({},'6-4',{routePaths:[{nodes:['K']}],encounterStage:'after'});
  assert.equal(air.nodes[0].enemyAirPower,132);
});
