'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../../src/domain/routes/route_plans');
const {evaluateNormalRoute}=require('../../../src/domain/routes/normal_routes');
const fixture=require('../../helpers/workbench_fixture');
function setup(area,types=[],phase){
  const store=fixture();
  types.forEach((type,i)=>store.const.$ships[i+1].api_stype=type);
  const route=evaluateNormalRoute(store,{area,phase,scheme:{fleet:1,ships:[1,2,3,4,5,6]}});
  return {route,option:plans.recommendedOptions(area,'boss',phase).find(o=>o.fallback)};
}
function selected(option,summary){
  return {...option,nodes:summary.best.nodes,adaptivePlan:{playerChoices:summary.playerChoices,
    paths:summary.branches.map(b=>b.nodes),probability:summary.arrival.probability}};
}

test('2-3 selected adaptive policy closes all eight branches, not just the representative 43.425%',()=>{
  const {route,option}=setup('2-3',[3,18,18,2,1,1]);
  const summary=plans.adaptiveArrival(route,option),policy=selected(option,summary);
  assert(summary.closed);
  assert(Math.abs(plans.optionPlanning(route,option).chance.probability-.43425)<1e-9);
  assert.equal(plans.fleetPaths(route,option).length,1,'ordinary fallback search is unchanged');
  const planned=plans.optionPlanning(route,policy),paths=plans.fleetPaths(route,policy);
  assert.equal(paths.length,8);assert.equal(planned.branches.length,8);
  assert(Math.abs(planned.chance.probability-.9787375)<1e-9);
  assert.equal(planned.chance.probability,plans.bossArrivalChance(route,policy).probability);
  assert.deepEqual(paths,plans.optionPaths(policy));assert.deepEqual(paths,plans.displayFleetPaths(route,policy));
  assert.deepEqual(planned.nodes,summary.best.nodes);
  assert.deepEqual(plans.routeDiagnostics(route,policy).chance,planned.chance);
  assert.equal(policy.paths,option.paths);
  // Editing the fleet invalidates its old probability and recovers paths
  // outside its previous selection from the full, untouched catalogue.
  const edited=setup('2-3',Array(6).fill(13)).route;
  assert.deepEqual(plans.fleetPaths(edited,policy),plans.displayFleetPaths(edited,option));
  assert(plans.fleetPaths(edited,policy).every(path=>path[0]==='C'));
  assert.equal(plans.optionPlanning(edited,policy).chance.probability,edited.probability);
});

test('4-5 fixes both independent exits and a nested fork before summing random branches',()=>{
  const {route,option}=setup('4-5');
  const choices=[{from:'A',to:'B'},{from:'C',to:'F'},{from:'I',to:'J'}];
  const summary=plans.adaptiveArrival(route,option,choices),policy=selected(option,summary);
  assert(summary.closed);assert.equal(summary.arrival.probability,1);
  assert.deepEqual(plans.bossArrivalChance(route,policy).playerChoices,choices);
  assert.deepEqual(plans.adaptiveArrival(route,structuredClone(policy)).playerChoices,choices);
  assert.deepEqual(plans.optionPlanning(route,policy).branches.map(b=>b.chance.probability),[.5,.5]);
  assert.deepEqual(plans.fleetPathOption(route,policy).displayPaths,[[...'ABEMNT'],[...'CFIJHT']]);
  assert.deepEqual(plans.fleetPaths(route,policy),plans.displayFleetPaths(route,policy));
  assert.notDeepEqual(plans.optionPaths(policy),plans.optionPaths(selected(option,plans.adaptiveArrival(route,option))));
});

test('prescribed manual exits can settle an otherwise unknown whole-map verdict',()=>{
  const {route,option}=setup('7-5',[],'gauge1');
  assert.equal(route.probability,null);
  const summary=plans.adaptiveArrival(route,option);
  assert(summary.closed);assert.equal(summary.arrival.probability,1);
  assert.equal(plans.optionPlanning(route,selected(option,summary)).chance.probability,1);
});

test('missing random journeys, unknown totals and non-normalized three-way rolls cannot close',()=>{
  const {route,option}=setup('2-3',[3,18,18,2,1,1]);
  const short={...option,paths:[plans.optionPlanning(route,option).nodes]};
  for(const [current,catalog] of [[route,short],[{...route,probability:null,chanceRange:[0,1]},option],
    [{...route,probability:1,chanceRange:[1,1]},option]]){
    const summary=plans.adaptiveArrival(current,catalog);
    assert.equal(summary.closed,false);
    assert.deepEqual(plans.fleetPaths(current,selected(catalog,summary)),[]);
  }
  const unknown=setup('5-3',Array(6).fill(13)),summary=plans.adaptiveArrival(unknown.route,unknown.option);
  assert.equal(summary.arrival.probability,null);
  assert.deepEqual([summary.arrival.min,summary.arrival.max],[0,.5]);
  assert(summary.branches.every(b=>!b.nodes.includes('M')));
  assert(summary.branches.some(b=>b.pointAssessments.some(p=>p.assessment.referencePathProbability)));
  assert.equal(summary.closed,false);
});
