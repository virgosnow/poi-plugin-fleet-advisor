'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../../helpers/workbench_fixture');
const plans=require('../../../src/domain/routes/route_plans');
const {evaluateNormalRoute,evaluatePoint}=require('../../../src/domain/routes/normal_routes');
function check(area,target,key,types){
  const store=fixture();types.forEach((type,i)=>{store.const.$ships[i+1].api_stype=type;});
  const route=evaluateNormalRoute(store,{area,target,scheme:{fleet:1,ships:types.map((_,i)=>i+1)}});
  const option=plans.recommendedOptions(area,target).find(row=>row.key===key);assert(option,key);
  const plan=plans.optionPlanning(route,option);return {route,option,plan};
}
test('resource objectives retain real ending points and both safe return branches',()=>{
  const burner=check('2-1','R1','guide:2-1-resource-torpedo',[16,4,4]);
  assert.deepEqual(burner.route.targetNodes,['D','F']);
  assert.equal(burner.plan.chance.probability,1);
  const nails=check('2-4','R1','guide:2-4-resource-nails',[22,7,7,16,3,4]);
  assert.deepEqual(nails.route.targetNodes,['A','I']);
  assert.equal(nails.plan.chance.probability,1);
  const both=check('2-4','R1','guide:2-4-resource-both',[11,11,18,3,13,14]);
  assert.equal(both.plan.chance.probability,1);
  assert.equal(both.plan.branches.length,2);
  assert.deepEqual(both.plan.branches.map(row=>row.nodes.at(-1)).sort(),['A','I']);
  for(const branch of both.plan.branches)assert(Math.abs(branch.chance.probability-.5)<1e-9);
});
test('7-4 resource preset uses active branch J and reaches the real O node',()=>{
  const option=plans.recommendedOptions('7-4','O').find(row=>row.key==='guide:7-4-resource-submarines');
  assert(option);assert.deepEqual(option.nodes,['C','D','F','J','K','M','O']);
  assert.deepEqual(option.fleetRequirement,{allStypes:[13,14]});
});
test('an unknown condition is fixed only when both outcomes prove the same destination',()=>{
  const first={when:{speedAtLeast:'fast'},to:'O'};
  const metrics={speed:{status:'unknown'}};
  assert.equal(evaluatePoint([first,{when:true,to:'O'}],[],metrics).status,'fixed');
  assert.equal(evaluatePoint([first,{when:true,to:'P'}],[],metrics).status,'unknown');
  assert.equal(evaluatePoint([{...first,conditionUnknown:true},{when:true,to:'O'}],[],metrics).status,'unknown');
});
