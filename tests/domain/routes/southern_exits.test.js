'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {evaluateNormalRoute}=require('../../../src/domain/routes/normal_routes');
const {profileForRoute,previewForMap}=require('../../../src/domain/routes/sortie_profile');
const fixture=require('../../helpers/workbench_fixture');

function sail(area,types,phase,target='boss',highLoS=false){
  const store=fixture();
  const ships=types.map((type,i)=>{
    const id=i+1;
    store.const.$ships[id].api_stype=type;
    if(highLoS)store.info.ships[id].api_sakuteki=[1000,1000];
    return id;
  });
  return evaluateNormalRoute(store,{area,phase,target,scheme:{fleet:1,ships}});
}
function expectPath(route,path){
  const profile=profileForRoute(route.area,route);
  assert.deepEqual(profile.routePaths?.map(p=>p.nodes.join('')),[path],`${route.area} ${route.phase} ${route.target}`);
  assert.equal(route.reachableHops.minimum,path.length);
}

test('7-1 a battleship takes B→A and rejoins at C before the fixed CL + 4DD boss exit',()=>{
  const route=sail('7-1',[9,3,2,2,2,2]);
  assert.equal(route.probability,1);
  expectPath(route,'BACEGHK');
});

test('7-2 a supply ship stops at D in gauge1 and follows J to the fuel endpoint K in gauge2',()=>{
  const types=[22,2,2,2],map=require('../../../data/normal_routes/7-2.json');
  assert(map.deadEnds.includes('D#gauge1')&&map.deadEnds.includes('K'));
  expectPath(sail('7-2',types,'gauge1','D'),'CD');
  const fuel=sail('7-2',types,'gauge2','K');
  assert.equal(fuel.probability,1);
  expectPath(fuel,'CDIJK');
  const blocked=sail('7-2',types,'gauge1','K');
  assert.equal(blocked.verdict,'unreachable');
  assert.deepEqual(previewForMap('7-2',{phase:'gauge1',target:'K'}).routePaths,[]);
  assert.equal(blocked.reachableHops,null);
});

const carriers=[11,11,3,2,2,2];
test('7-5 C and E rejoin in gauge1, but neither I nor J continues yet',()=>{
  const map=require('../../../data/normal_routes/7-5.json');
  assert(map.deadEnds.includes('I#gauge1')&&map.deadEnds.includes('J#gauge1'));
  expectPath(sail('7-5',carriers,'gauge1','I'),'ABCDEFGHI');
  expectPath(sail('7-5',carriers,'gauge1','J'),'ABCDEFJ');
  expectPath(sail('7-5',carriers,'gauge1'),'ABCDEFGHK');
  for(const target of 'LMNOPQRST')assert.deepEqual(previewForMap('7-5',{phase:'gauge1',target}).routePaths,[],target);
});

for(const phase of ['gauge2','gimmick'])test(`7-5 ${phase} opens N→O but P stops even with high LoS`,()=>{
  const map=require('../../../data/normal_routes/7-5.json');
  assert(map.deadEnds.includes(`P#${phase}`));
  expectPath(sail('7-5',carriers,phase,'M'),'ABCDEFGHILM');
  expectPath(sail('7-5',carriers,phase,'Q'),'ABCDEFJNOQ');
  expectPath(sail('7-5',carriers,phase,'P'),'ABCDEFJNOP');
  for(const target of 'RST'){
    assert(map.unavailableByPhase[phase].includes(target));
    assert(!map.uncertainAvailabilityByPhase?.[phase]?.includes(target));
    assert.equal(sail('7-5',carriers,phase,target,target!=='S').verdict,'unreachable',target);
    assert.deepEqual(previewForMap('7-5',{phase,target}).routePaths,[],target);
  }
});

test('7-5 gauge3 restores both the low-LoS S exit and the carrier detour through R to T',()=>{
  expectPath(sail('7-5',carriers,'gauge3','S'),'ABCDEFJNOPS');
  expectPath(sail('7-5',carriers,'gauge3','boss',true),'ABCDEFJNOPRT');
});
