'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {sortBases}=require('../../src/recommendation/land_base_order');
const land=require('../../src/recommendation/land_base');
const {planLandBases,assertExecutable}=require('../../src/domain/fleet/land_base_execution_plan');
const ids=base=>base.slots.map(slot=>slot.itemId);

function setup(){
  const masters={11:{api_type:[0,0,47],api_sortno:20},12:{api_type:[0,0,49],api_sortno:80},
    13:{api_type:[0,0,48],api_sortno:40},14:{api_type:[0,0,47],api_sortno:10}};
  const equips=Object.fromEntries([1,2,3,4].map(id=>[id,{api_slotitem_id:id+10,api_level:0,api_alv:7}]));
  const planes=[1,2,3,4].map((id,i)=>({api_squadron_id:i+1,api_slotid:id,api_count:18-i,api_max_count:18,api_state:1}));
  const store={info:{equips,airbase:[{api_area_id:6,api_rid:1,api_plane_info:planes}]},const:{$equips:masters}};
  const bases=[{areaId:6,rid:1,slots:planes.map(row=>({slotId:row.api_squadron_id,itemId:row.api_slotid,
    count:row.api_count,maxCount:row.api_max_count,state:row.api_state,locked:false}))}];
  return {store,bases};
}
test('sort places bombers before fighters and scouts without altering the observed inventory',()=>{
  const {store,bases}=setup(),before=JSON.stringify({store,bases}),sorted=sortBases(store,bases);
  assert.deepEqual(ids(sorted[0]),[1,4,3,2]);
  assert.deepEqual(sorted[0].slots.map(slot=>slot.slotId),[1,2,3,4]);
  assert.deepEqual(sorted[0].slots.map(slot=>slot.count),[18,15,16,17]);
  for(const i of [0,2])assert.equal(sorted[0].slots[i].planned,false);
  for(const i of [1,3])assert(sorted[0].slots[i].planned&&sorted[0].slots[i].withinBase);
  assert.equal(JSON.stringify({store,bases}),before);
  assert.strictEqual(sortBases(store,sorted),sorted,'sorting is stable and idempotent');
});
test('slot locks take priority over category order; only the remaining slots are sorted',()=>{
  const {store,bases}=setup();bases[0].slots[1].locked=true;
  const held=sortBases(store,bases);
  assert.deepEqual(ids(held[0]),[1,2,4,3]);
  assert.strictEqual(held[0].slots[1],bases[0].slots[1]);
  assert.strictEqual(sortBases(store,bases,[{rid:1,slotId:4}]),bases,'a separate lock also keeps the last bomber in place');
});
test('without observed owners the original deterministic catalog order breaks category ties',()=>{
  const {store,bases}=setup();store.info.airbase=[];
  assert.deepEqual(ids(sortBases(store,bases)[0]),[4,1,3,2]);
});
function strikeFixture(){
  const {store,option,report}=require('../helpers/air_support_fixture')();
  store.airbaseSync.relocationsComplete=true;store.info.airbaseRelocations=[];
  for(const i of [0,2])store.info.airbase[1].api_plane_info[i].api_count=17;
  store.info.equips[500]={api_id:500,api_slotitem_id:500,api_level:0,api_alv:7};
  store.const.$equips[500]={...store.const.$equips[120],api_id:500,api_sortno:1,api_name:'D',api_raig:16};
  const area='6-5',bases=land.sourceBases(store,area);
  for(const base of bases){base.targetsLocked=true;base.targets=base.rid===1?['M','M']:['I','I'];}
  for(const slot of bases[0].slots)slot.locked=true;
  const shifted=[bases[0],{...bases[1],range:null,slots:[{slotId:1,itemId:500,count:18,maxCount:18,planned:true},
    ...bases[1].slots.slice(0,3).map((slot,i)=>({...slot,slotId:i+2,planned:true,withinBase:true}))]}];
  return {store,option,report,shifted,args:{area,bases,scheme:report.scheme,routeNodes:option.nodes}};
}
test('6-5: the automatic four-bomber fit replaces only the fighter; an explicit rotation still requires three swaps',()=>{
  const {store,shifted,args}=strikeFixture(),before=JSON.stringify({store,shifted,args});
  const plan=bases=>planLandBases(store,{area:args.area,bases});
  const original=plan(shifted).bases[1];
  assert.deepEqual(original.desired,[500,120,121,122]);
  assert.deepEqual(original.operations.map(op=>op.kind),['swap','swap','swap','set']);
  const proposal=land.recommendLandBases(store,args),sorted=sortBases(store,shifted);
  for(const bases of [sorted,proposal.bases]){
    const team=bases[1],preview=plan(bases);
    assert.deepEqual(ids(team),[120,121,122,500]);
    assert.deepEqual(team.slots.map(s=>s.count),[17,18,17,18]);
    assert.deepEqual(team.slots.map(s=>s.maxCount),[18,18,18,18]);
    assert.deepEqual(team.slots.map(s=>!!s.planned),[false,false,false,true]);
    assert(!team.slots.some(s=>s.withinBase));
    assert.deepEqual(team.targets,['I','I']);assert(team.targetsLocked);
    assert.deepEqual(land.validatePlan(store,{...args,bases}),{valid:true,issues:[]});
    assert.strictEqual(sortBases(store,bases),bases);
    assert.deepEqual(preview.bases[0].operations,[]);assert(!preview.crossOperations?.length);
    assert.deepEqual(preview.bases[1].operations,[{kind:'set',slotId:4,itemId:500,previousId:123}]);
    assert.equal(preview.bases[1].needsSupply,true);assert.doesNotThrow(()=>assertExecutable(preview));
  }
  assert(proposal.warnings.some(text=>text.includes('转场')));
  assert.equal(JSON.stringify({store,shifted,args}),before);
});
test('a held stock plane stays ahead of the displaced bomber even if returning it would save a swap',()=>{
  const {store,shifted,args}=strikeFixture(),held=[{rid:2,slotId:1}];
  const fixed=sortBases(store,shifted,held);
  shifted[1].slots[0].locked=true;
  for(const bases of [fixed,sortBases(store,shifted)]){
    assert.strictEqual(bases[1].slots[0],shifted[1].slots[0]);
    assert.deepEqual(ids(bases[1]),[500,121,122,120]);
    assert.deepEqual(bases[1].slots.map(s=>s.count),[18,18,17,17]);
    assert.deepEqual(planLandBases(store,{...args,bases}).bases[1].operations,[
      {kind:'swap',slotId:4,sourceSlotId:1,itemId:120},{kind:'set',slotId:1,itemId:500,previousId:123}]);
  }
  for(const slot of shifted[1].slots)slot.locked=true;
  assert.strictEqual(sortBases(store,shifted),shifted,'never reorder a fully held draft');
});
test('a reciprocal swap keeps both foreign instances and does not treat a donor slot as home',()=>{
  const {store,args}=strikeFixture();
  for(const slot of args.bases[0].slots)slot.locked=false;
  const swapped=require('../../src/ui/workbench/airbase_editor').replaceSlot(store,args.bases,1,1,122);
  assert.strictEqual(sortBases(store,swapped),swapped,'manual selection locks both ends');
  for(const base of swapped)for(const slot of base.slots)slot.locked=false;
  const sorted=sortBases(store,swapped),plan=planLandBases(store,{...args,bases:sorted});
  assert.deepEqual(sorted.map(ids),[[122,111,112,113],[120,121,110,123]]);
  assert.deepEqual(sorted.map(b=>b.slots.filter(s=>s.planned&&s.withinBase).map(s=>[s.itemId,s.count])),[[[122,17]],[[110,18]]]);
  assert(land.validatePlan(store,{...args,bases:sorted}).valid);
  assert.deepEqual(plan.crossOperations,[{kind:'crossSwap',areaId:6,base:1,slotId:1,itemId:122,previousId:110,sourceBase:2,sourceSlotId:3}]);
  assert(plan.bases.every(b=>!b.operations.length));
  assert.throws(()=>planLandBases(store,{...args,bases:sorted.slice(1)}),/双方航空队/);
  store.info.airbaseRelocations.push({itemId:122});
  assert.throws(()=>planLandBases(store,{...args,bases:sortBases(store,swapped)}),/已就绪/);
});
test('6-5 combat compares the retained slot order and returns the exact draft it assessed',()=>{
  const {store,option,report,args}=strikeFixture(),seen=new Map();
  // Exercise the real comparison without charging parallel test load to either clock.
  const now=()=>0,{evaluateRoute}=require('../../src/domain/combat/route_estimate');
  const assessCombat=require('../../src/application/combat_assessment').createCombatAssessment({
    plans:require('../../src/domain/routes/route_plans'),profileForRoute:require('../../src/domain/routes/sortie_profile').profileForRoute,
    evaluate:(store,scheme,profile,options)=>evaluateRoute(store,scheme,profile,{...options,now})});
  const select=require('../../src/application/land_base_combat_choice').createLandBaseCombatSelector({now,
    assess:input=>{const reading=assessCombat(input);seen.set(reading,input.landBases);return reading;}});
  const choice=select({store,option,report,proposal:{bases:args.bases}});
  const four=[...seen.values()].find(bases=>!ids(bases[1]).includes(123));
  assert(four,'the four-bomber alternative reaches combat comparison');
  assert.deepEqual(ids(four[1]),[120,121,122,500]);
  assert.equal(choice.assessment.status,'estimated');
  assert.strictEqual(choice.proposal.bases,seen.get(choice.assessment));
});
test('an unknown plane stays in its slot and does not fabricate ownership',()=>{
  const {store,bases}=setup();delete store.const.$equips[12];
  assert.equal(sortBases(store,bases)[0].slots[1].itemId,2);
  assert.equal(sortBases(store,[{areaId:6,rid:1,slots:[{itemId:null}]}])[0].slots[0].itemId,null);
});
