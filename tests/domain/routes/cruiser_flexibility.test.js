'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../../../src/domain/routes/route_plans');
const {guideHull}=require('../../../src/recommendation/strategies');
const witnesses=require('../../fixtures/route_catalog_witnesses.json');
const catalog=require('../../../data/normal_route_guides.json').maps;

const cruiser=t=>t===5||t===6;
// Cover alternate hull families not exercised by the single catalog witness.
// In particular the original heavy-cvl witness uses a torpedo cruiser instead.
const alternatives={
  '5-1-heavy-cvl':[[7,7,3,6,2,2]],
  '5-5-surface-center':[[9,9,6,6,2,2]],
  '5-5-upper-cruisers':[[10,9,11,18,6,6],[10,9,8,18,6,6],[9,11,11,18,6,6]],
  '5-5-03':[[8,11,18,6,2,2]],
  '6-5-06':[[11,11,6,8,2,2],[11,11,6,9,2,2],[11,11,6,10,2,2]]
};
function* combinations(types){
  const count=types.filter(cruiser).length;
  for(let mask=0;mask<2**count;mask++){
    let bit=0;
    yield types.map(t=>cruiser(t)?5+((mask>>bit++)&1):t);
  }
}
function sample(w,types,drums=w.drums){
  // These two transport fixtures use DD/CAV carriers. Never leave a drum on
  // an incoming CA or infer that every hull in the template can equip one.
  const ships=types.map((stype,i)=>({instanceId:i+1,stype,
    name:(stype===w.types[i]&&w.names[i])||'测试舰'+i,
    openingTorpedo:[3,4,13,14,16].includes(stype),radarEquipped:i<w.radars,
    drumEquipped:false,landingCraftEquipped:false}));
  for(const ship of ships.filter(s=>[2,6].includes(s.stype)).slice(0,drums))ship.drumEquipped=true;
  return {area:w.catalog.split(':')[0],phase:catalog[w.catalog].phase,targetNodes:[w.paths[0].at(-1)],ships,
    speed:{status:'observed',fleetSpeed:w.speed,ships:ships.map(s=>({shipId:s.instanceId,speed:w.speed,status:'observed'}))},
    lineOfSight:{status:'computed',rawScoresByCoefficient:Object.fromEntries([1,2,3,4].map(c=>[c,w.los])),thresholdMargin:0}};
}

const cases=witnesses.filter(w=>w.types.some(cruiser)||alternatives[w.id]);
const restricted=w=>['1-3-04','1-3-05','4-3-07','6-2-four-carriers'].includes(w.id)||w.catalog.startsWith('7-3:');
test('cruiser coverage includes the flexible guides and the route-specific exceptions',()=>{
  assert.equal(cases.filter(w=>!restricted(w)).length,79);
  assert(cases.some(w=>w.id==='5-2-03'&&!restricted(w)));
  assert.equal(cases.filter(restricted).length,12);
});
for(const w of cases)test(`${w.id} CA/CAV combinations respect templates, equipment and actual branch odds`,()=>{
  const guide=catalog[w.catalog],original=sample(w,w.types);
  const option=P.routeOptions(original.area,guide.target,guide.phase||undefined).find(o=>o.id===w.id);
  assert(option,w.id);
  assert.deepEqual(P.optionPaths(option),w.paths);
  const branchOdds=plan=>plan.branches.map(b=>b.chance.probability);
  const expectedBranches=branchOdds(P.optionPlanning(original,option));
  for(const shape of [w.types,...(alternatives[w.id]||[])])for(const types of combinations(shape)){
    const route=sample(w,types),label=`${w.id} [${types}]`;
    const tender=w.id==='7-3-cruiser-tender';
    const excluded=tender?!types.includes(5)||!types.includes(6):restricted(w)&&types.some((t,i)=>t!==w.types[i]);
    const equipped=route.ships.filter(s=>s.drumEquipped).length===w.drums;
    assert.equal(guideHull(option,route.ships),!excluded,`${label} template`);
    if(w.drums){
      // Check the hull predicate independently even when this mix cannot
      // actually fit enough drums. The full requirement below still applies.
      const all=option.fleetRequirement.all.filter(rule=>!rule.drumCarriers);
      assert(P.fleetRequirementAssessment(route,{fleetRequirement:{all}}).eligible,`${label} hulls`);
    }
    assert.equal(P.fleetRequirementAssessment(route,option).eligible,!excluded&&equipped,`${label} eligibility`);
    const plan=P.optionPlanning(route,option);
    if(tender&&!types.includes(6)){
      // Two CAs still take this path but do not fill the aviation cruiser role.
      assert.equal(plan.chance.probability,1,label);
    }else if(excluded){
      assert(plan.chance.max<w.probability,`${label} must lose arrival probability`);
    }else if(!equipped){
      assert.equal(plan.chance.max,0,`${label} short of drums`);
    }else{
      assert.equal(plan.chance.probability,w.probability,`${label} arrival`);
      assert.deepEqual(branchOdds(plan),expectedBranches,`${label} individual branches`);
    }
  }
  if(w.drums){
    const short=sample(w,w.types,w.drums-1);
    assert(!P.fleetRequirementAssessment(short,option).eligible,'one fewer drum carrier must fail');
    assert.equal(P.optionPlanning(short,option).chance.max,0);
  }
});
