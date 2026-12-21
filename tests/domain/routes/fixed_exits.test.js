'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../../helpers/workbench_fixture');
const {evaluateNormalRoute,bossArrivalChance}=require('../../../src/domain/routes/normal_routes');
const {planningPath}=require('../../../src/domain/routes/route_plans');
const {previewForMap}=require('../../../src/domain/routes/sortie_profile');

function fleet(types){
  const store=fixture();
  store.info.fleets[0].api_ship=types.map((type,i)=>{
    store.const.$ships[i+1].api_stype=type;
    return i+1;
  });
  return store;
}
function paths(area,target='boss'){
  return previewForMap(area,{target}).routePaths.map(p=>p.nodes.join(''));
}
function odds(actual,expected){
  assert(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-9,`${actual} != ${expected}`);
}

// Each prefix reaches a selectable target. The former next hop must fail even
// when another route to that same node still exists elsewhere on the map.
for(const [area,prefix,next] of [
  ['3-2','CED','F'],['3-3','ABD','F'],['3-3','ABFJKL','M'],['3-4','ACFMK','P'],
  ['4-3','ABEGJ','L'],['4-5','ADHKL','M'],['5-3','DGJM','O'],
])test(`${area} ${prefix} ends the sortie; no onward edge to ${next}`,()=>{
  const end=prefix.at(-1),map=require(`../../../data/normal_routes/${area}.json`);
  assert(map.deadEnds.includes(end));
  assert.equal(map.fixedEdges[end],undefined);
  assert(paths(area,end).includes(prefix));
  assert(!paths(area,next).some(path=>path.includes(end)));
  assert(!paths(area).some(path=>path.includes(end)));
});

test('3-2 only the 45% C→E roll followed by 17% E→D misses F and Boss',()=>{
  const store=fleet([3,22,2,2,2,2]);
  store.const.$equips[12]={api_name:'雷达',api_type:[0,0,12,12],api_saku:5};
  store.info.equips[101]={api_slotitem_id:12,api_level:0,api_alv:0};
  store.info.ships[1].api_slot[0]=101;
  const chance=target=>evaluateNormalRoute(store,{area:'3-2',target}).probability;
  odds(chance('D'),.45*.17);
  odds(chance('F'),1-.45*.17);
  odds(chance('boss'),1-.45*.17);
});

for(const [area,types,end,loss] of [
  ['3-3',[9,9,9,3,2,2],'D',.5],
  ['3-3',[9,9,3,2,2,2],'L',.25],
  ['3-4',[9,9,9,2,2,2],'K',.55*.35],
])test(`${area} the ${end} branch is not counted toward Boss arrival`,()=>{
  const store=fleet(types);
  odds(evaluateNormalRoute(store,{area,target:end}).probability,loss);
  odds(evaluateNormalRoute(store,{area}).probability,1-loss);
});

test('4-3 E goes through G to terminal J, not directly to H or onward to L',()=>{
  const store=fleet([10,9,9,3,2,2]);
  const chance=target=>evaluateNormalRoute(store,{area:'4-3',target}).probability;
  for(const target of ['E','G','J'])assert.equal(chance(target),1);
  for(const target of ['H','L','boss'])assert.equal(chance(target),0);
});

test('4-5 choosing D from either start loses the K→L roll, with no recovery via M',()=>{
  const route=evaluateNormalRoute(fleet([9,9,3,5,2,2]),{area:'4-5'});
  const choices=[[...'ADHKT'],[...'CDHKT']];
  for(const [score,expected] of [[59,0],[65,.5],[70,1]]){
    const lineOfSight={status:'computed',rawScoresByCoefficient:{2:score},thresholdMargin:0};
    const chance=target=>bossArrivalChance({...route,lineOfSight,targetNodes:[target]},choices).probability;
    assert.equal(chance('L'),1-expected);
    assert.equal(chance('M'),0);
    assert.equal(chance('T'),expected);
  }
});

test('5-2 both G exits converge at L; low LoS adds M before K without opening N',()=>{
  const store=fleet([7,3,5,5,2,2]);
  store.const.$ships[1].api_name='祥鳳改';
  store.const.$ships[2].api_name='夕張改二';
  const route=evaluateNormalRoute(store,{area:'5-2'});
  for(const path of ['BCDGLMKO','BCDGJLMKO']){
    assert(paths('5-2').includes(path));
    assert.equal(planningPath(route,[...path]).chance.probability,.5);
  }
  assert.equal(route.probability,1);
  assert.deepEqual([route.reachableHops.minimum,route.reachableHops.maximum],[8,9]);
  assert.equal(evaluateNormalRoute(store,{area:'5-2',target:'N'}).probability,0);
});

test('5-3 a fleet carrier forces J→M and blocks O and Boss',()=>{
  const store=fleet([11,3,2,2,2,2]);
  const chance=target=>evaluateNormalRoute(store,{area:'5-3',target}).probability;
  assert.equal(chance('M'),1);
  assert.equal(chance('O'),0);
  assert.equal(chance('boss'),0);
});

for(const [types,path,shortcut] of [
  [[5,5,5,5,2,2],'AEGDCFN','AEGN'],
  [[11,2,2,2,2,2],'MKJLIN','MKJLN'],
])test(`6-4 requires ${path} instead of ${shortcut}`,()=>{
  const route=evaluateNormalRoute(fleet(types),{area:'6-4'});
  assert.equal(route.probability,1);
  assert.equal(planningPath(route,[...path]).chance.probability,1);
  assert.equal(planningPath(route,[...shortcut]).chance.probability,0);
  assert.equal(route.reachableHops.minimum,path.length);
  assert.equal(route.reachableHops.maximum,path.length);
});
