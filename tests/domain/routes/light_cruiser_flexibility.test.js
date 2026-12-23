'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../../../src/domain/routes/route_plans');
const {predicate}=require('../../../src/domain/routes/normal_routes');
const {guideHull}=require('../../../src/recommendation/strategies');
const guides=require('../../../data/normal_route_guides.json').maps;
const witnesses=require('../../fixtures/route_catalog_witnesses.json');

// The slot is a role, not a forced fleet position. Test each replacement on
// the same speed, LoS, names and ordered paths, including random branches.
const replacements=[
  [[3,4,5,6,21],`1-3-water 1-4-01 1-4-02 1-4-06 1-4-light 1-4-heavy 2-1-03 2-1-05
    3-1-01 3-1-04 3-1-03 3-1-06 3-3-01 4-1-04 4-2-06 4-5-01 5-1-heavy-cvl 5-3-05
    5-4-01 5-4-03 5-5-surface-center 5-5-03 5-5-upper-cruisers 5-6-07 5-6-14 5-6-15
    5-6-17 6-2-03 6-5-06 7-2-07 7-2-08 7-3-07 7-4-01`],
  [[3,4,21],'1-5-04 4-1-02 5-6-01 5-6-02 5-6-06 7-1-02 7-2-04 7-4-02'],
  [[3,21],'2-4-01 3-4-02 3-5-01 6-3-01 6-3-04 6-3-training 6-3-cruisers 6-3-resource-recon'],
  [[3,5,6,21],'1-1-02'],[[3,6,21],'1-6-upper-carriers'],[[3,5,6],'4-4-01 4-4-02 5-3-03'],
  [[3,6],'6-4-04'],[[3,4,5,21],'6-4-03'],[[3,4,5,6],'7-3-09'],[[3,4,16,21],'7-3-06']
];
const extra=[
  {id:'1-6-upper-carriers',catalog:'1-6',types:[7,7,3,2,2,2],paths:[['C','H','K','M','J','D','N']],los:30,speed:'fast',probability:1},
  {id:'6-3-resource-recon',catalog:'6-3:R1',types:[16,3,2,2,2,2],paths:[['A','C','E','G','H','J']],los:38,speed:'slow',probability:1}
];
function sample(id){
  const w=[...witnesses,...extra].find(v=>v.id===id),area=w.catalog.slice(0,3),m=guides[w.catalog];
  const option=P.routeOptions(area,m.target,m.phase||undefined).find(o=>o.id===id);
  const gate=require('../../../data/normal_routes/'+area+'.json').sortieRequirement;
  function check(types,speed=w.speed){
    const ships=types.map((stype,i)=>({stype,instanceId:i+1,name:w.names?.[i]||'sample'+i,radarEquipped:i<w.radars}));
    const route={area,ships,phase:m.phase,targetNodes:[w.paths[0].at(-1)],
      speed:{status:'observed',fleetSpeed:speed,ships:ships.map(s=>({shipId:s.instanceId,speed,status:'observed'}))},
      lineOfSight:{status:'computed',rawScoresByCoefficient:{1:w.los,2:w.los,3:w.los,4:w.los},thresholdMargin:0}};
    const plan=P.optionPlanning(route,option);
    return {template:guideHull(option,ships),eligible:P.fleetRequirementAssessment(route,option).eligible,
      strategy:!option.strategy||P.strategyAssessment(route,option).eligible,sortie:!gate||predicate(gate,ships,route),
      odds:plan.branches.map(b=>b.chance.probability),arrival:plan.chance.probability};
  }
  return {w,option,check};
}
for(const [choices,ids] of replacements)for(const id of ids.split(/\s+/))test(`${id} admits the reviewed cruiser roles without changing the journey`,()=>{
  const {w,option,check}=sample(id),baseline=check(w.types);
  assert.deepEqual(P.optionPaths(option),w.paths);assert.equal(baseline.arrival,w.probability);
  assert(baseline.eligible&&baseline.strategy&&baseline.template&&baseline.sortie);
  for(const type of choices){
    const trial=w.types.slice();trial[id==='5-5-03'?3:trial.lastIndexOf(3)]=type;
    assert.deepEqual(check(trial),baseline,`${id} with type ${type}`);
  }
});
test('separate true CL counts from broad cruiser groups and from hard sortie restrictions',()=>{
  for(const id of ['2-5-04','3-2-01','3-4-01','4-5-05','5-4-04','6-4-01','6-5-01','6-5-02','6-5-04','7-1-01']){
    const {w,check}=sample(id),next=w.types.map(t=>t===3?4:t),result=check(next);
    assert(!result.template&&!result.eligible,id);assert(result.arrival<w.probability,id);
  }
  for(const id of ['1-6-upper-carriers','6-3-01','6-3-resource-recon']){
    const {w,check}=sample(id),result=check(w.types.map(t=>t===3?4:t));
    assert(!result.sortie&&!result.eligible&&!result.template,id);
  }
  for(const [id,types] of [['3-4-02',[21,21,2,2,2,2]],['5-5-surface-center',[9,9,4,4,2,2]],
    ['6-4-03',[9,16,5,4,2,2]],['6-4-03',[9,16,6,6,2,2]],['7-4-02',[6,7,5,2,2,2]]]){
    const result=sample(id).check(types);assert(!result.template&&!result.eligible,id);assert(result.arrival<1,id);
  }
  assert.equal(sample('4-5-01').check([8,11,11,6,6,4],'fast').strategy,false);
  assert.equal(sample('7-4-01').check([1,10,7,4,2,2]).arrival,1);
});
test('multi-cruiser swaps respect intermediate exits, not just overall arrival',()=>{
  const random=sample('6-3-02').check;
  assert.deepEqual(random([16,3,3,2,2,2]).odds,[.6,.4]);
  const short=random([16,3,21,2,2,2]);assert.equal(short.arrival,1);assert.deepEqual(short.odds,[0,1]);assert(!short.eligible);
  for(const types of [[16,16,21,3,21,2],[16,16,21,21,21,2]]){
    const x=sample('6-3-cruisers').check(types);assert(x.eligible&&x.sortie&&x.template);assert.deepEqual(x.odds,[1]);
  }
  const detour=sample('3-5-03').check;
  for(const type of [3,21]){
    const x=detour([type,type,2,2,2,2]);assert(x.template&&x.eligible);assert.deepEqual(x.odds,[.75,.25]);
  }
  const mixed=detour([3,21,2,2,2,2]);assert(!mixed.template&&!mixed.eligible);assert.notDeepEqual(mixed.odds,[.75,.25]);
});
