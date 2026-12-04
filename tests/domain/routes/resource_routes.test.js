'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../../helpers/workbench_fixture');
const plans=require('../../../src/domain/routes/route_plans');
const {evaluateNormalRoute,evaluatePoint}=require('../../../src/domain/routes/normal_routes');
function check(area,target,key,types){
  const store=fixture();types.forEach((type,i)=>{store.const.$ships[i+1].api_stype=type;});
  if(area==='6-3'){store.info.basic.api_level=1;for(const ship of Object.values(store.info.ships))ship.api_sakuteki=[100,100];}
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
test('6-3 resource route passes both recon nodes and ends at the boss',()=>{
  const result=check('6-3','R1','guide:6-3-resource-recon',[16,3,2,2,2,2]);
  assert.deepEqual(result.route.targetNodes,['J']);
  assert.deepEqual(result.option.nodes,['A','C','E','G','H','J']);
  assert.equal(result.option.resourceGoal.kind,'reconNail');
  assert(result.plan.chance.max>0);
});
test('an unknown condition is fixed only when both outcomes prove the same destination',()=>{
  const first={when:{speedAtLeast:'fast'},to:'O'};
  const metrics={speed:{status:'unknown'}};
  assert.equal(evaluatePoint([first,{when:true,to:'O'}],[],metrics).status,'fixed');
  assert.equal(evaluatePoint([first,{when:true,to:'P'}],[],metrics).status,'unknown');
  assert.equal(evaluatePoint([{...first,conditionUnknown:true},{when:true,to:'O'}],[],metrics).status,'unknown');
});
test('6-3 aerial recon uses the visited node thresholds and remaining aircraft',()=>{
  const {routeReading}=require('../../../src/domain/routes/air_recon');
  const store={info:{equips:{1:{api_slotitem_id:100}},ships:{2:{api_ship_id:22,api_slot:[1],api_onslot:[1]}}},
    const:{$equips:{100:{api_type:[0,0,10],api_saku:0}},$ships:{22:{api_maxeq:[4]}}}};
  const scheme={fleet:1,ships:[{id:2,slots:[1],ex:-1}]};
  const paths=[['G','H','J'],['F','H','J']];
  const read=()=>routeReading('6-3',paths,store,scheme);
  for(const [node,limits] of [['G',[12,19.2,26.4]],['H',[16,25.6,35.2]]]){
    for(const [index,limit] of limits.entries()){
      const states=['failure','success','mixed','great'];
      for(const [score,result] of [[limit-.00001,states[index]],[limit,states[index+1]]]){
        store.const.$equips[100].api_saku=score;
        const branch=read().nodes.find(row=>row.node===node);
        assert.equal(branch.result,result);assert.equal(branch.optional,node==='G');
      }
    }
  }
  store.info.ships[2].api_onslot=[0];
  assert.deepEqual(read().nodes.map(row=>row.result),['noPlanes','noPlanes']);
  store.info.ships[2].api_onslot=[];
  assert.equal(read().score,null);
  assert.equal(routeReading('6-3',[['H','J']],store,null).nodes[0].result,'unknown');
  assert.equal(routeReading('6-3',[['A','C']],store,scheme),null);
  assert.equal(routeReading('2-3',paths,store,scheme),null);
});
