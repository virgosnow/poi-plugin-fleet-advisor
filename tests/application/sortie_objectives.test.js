'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {assessCombat}=require('../../src/application/combat_assessment');
const {routeNeighbor}=require('../../src/application/route_ranking');
const {key}=require('../../src/application/workbench_combat_cache');

test('completed forecasts override a different pilot ordering only within the same objective',()=>{
  const options=[.8,.6].map((s,index)=>({key:String(index),row:{questPlan:{objectiveKey:'same',winRate:s,arrivalRate:1,
    progress:{mode:'balanced',s,arrivals:1}}},combat:{status:'estimated',sortieScore:{value:1-s}}}));
  assert.equal(routeNeighbor(options,'','',1),'1');
  options[1].combat.refinementTimedOut=true;
  assert.equal(routeNeighbor(options,'','',1),'0');
});

test('sortie badge follows the same 442 formula for a sinking gauge and quest on identical combat samples, including the cache key',()=>{
  const input={...require('../helpers/air_support_fixture')(),samples:256,timeBudgetMs:2500};
  input.report.route.encounterStage='before';
  const quest={...input,option:{...input.option,questRank:'S'}};
  assert.notEqual(key(input),key(quest));
  const a=assessCombat(input),b=assessCombat(quest);
  assert.equal(a.status,'estimated');assert.equal(b.status,'estimated');
  assert.deepEqual(a.diagnostics.target,b.diagnostics.target);
  assert.deepEqual(a.sortieScore,b.sortieScore);
  for(const r of [a,b]){
    const {visits,sVictories}=r.diagnostics.target;
    const p=require('../../src/domain/combat/sortie_summary').balancedScore(visits/r.samples,sVictories/visits,r.sortieScore.cost);
    assert(Math.abs(r.balance.ratio-(p+.05)/(1.05-p))<1e-9);
  }
});
