'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fixture=require('../helpers/land_base_economy_fixture');
const land=require('../../src/recommendation/land_base');
const economy=require('../../src/recommendation/land_base_economy');

function setup(){
  const f=fixture();
  for(const id of [1,2,3,4,5,6,7,8]){
    const master=1000+id;
    f.store.info.equips[id].api_slotitem_id=master;
    f.store.const.$equips[master]={api_id:master,api_name:'陆攻',api_type:[0,0,47,47],api_distance:8,
      api_tyku:3,api_houk:0,api_raig:id<=4?1:20,api_baku:id<=4?1:20,api_tais:0};
  }
  const bases=economy.existingDispatches(f.store,'6-4',f.bases)[0];
  return {...f,args:{area:'6-4',routeNodes:['N'],bases,scheme:{ships:[]}}};
}
test('single-team maps compare multiple reciprocal swaps after resupply',()=>{
  const {store,args}=setup(),before=JSON.stringify(store);
  const variants=land.concentratedExistingAircraft(store,args);
  assert(variants.some(plan=>plan[0].slots.filter(slot=>slot.itemId>=5).length>=2));
  for(const plan of variants){
    assert(land.validatePlan(store,{...args,bases:plan}).valid);
    assert.equal(economy.estimate(store,'6-4',plan).assignmentBauxite,0);
    assert.deepEqual(plan.flatMap(base=>base.slots.map(slot=>slot.itemId)).sort((a,b)=>a-b),[1,2,3,4,5,6,7,8]);
  }
  assert.equal(JSON.stringify(store),before);
});
test('concentration preserves held aircraft and refuses invented source aircraft',()=>{
  const {store,args}=setup();
  args.bases[0].slots[0].locked=true;
  args.bases[1].slots[0].locked=true;
  const variants=land.concentratedExistingAircraft(store,args);
  assert(variants.length);
  assert(variants.every(plan=>plan[0].slots[0].itemId===1&&plan[1].slots[0].itemId===5));
  args.bases[1].slots[1].itemId=999;
  assert.deepEqual(land.concentratedExistingAircraft(store,args),[]);
});

test('an existing sortie squadron can keep its strong planes and combine stock with another team',()=>{
  const {store,args}=setup();
  for(const id of [1,2,11]){
    const master=1000+id;store.info.equips[id].api_slotitem_id=master;
    store.const.$equips[master]={api_id:master,api_name:'陆攻',api_type:[0,0,47,47],api_distance:8,
      api_tyku:3,api_houk:0,api_raig:30,api_baku:30,api_tais:0};
  }
  const plans=land.existingAircraftCandidates(store,args);
  const mixed=plans.filter(plan=>plan[0].slots.some(slot=>slot.planned&&!slot.withinBase));
  assert(mixed.some(plan=>[1,2].every(id=>plan[0].slots.some(slot=>slot.itemId===id))));
  assert(mixed.some(plan=>plan[0].slots.some(slot=>slot.withinBase&&slot.itemId>=5&&slot.itemId<=8)));
  assert(plans.every(plan=>land.validatePlan(store,{...args,bases:plan}).valid));
});

test('initial fitting treats ready depleted planes as full without changing observed counts',()=>{
  const {store}=setup();
  store.info.airbase[0].api_plane_info[0].api_count=0;
  const before=JSON.stringify(store.info.airbase),draft=land.sourceBases(store,'6-4');
  draft[0].targets=['N','N'];draft[0].targetsLocked=true;draft[0].slots[0].locked=true;
  const plan=land.recommendLandBases(store,{area:'6-4',routeNodes:['N'],scheme:{ships:[]},bases:draft});
  const slot=plan.bases.flatMap(base=>base.slots).find(slot=>slot.itemId===1);
  assert(slot);assert.equal(slot.count,0);assert.equal(slot.assumeResupply,true);
  assert.equal(JSON.stringify(store.info.airbase),before);
});
