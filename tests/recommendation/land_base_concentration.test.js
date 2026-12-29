'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fixture=require('../helpers/land_base_economy_fixture');
const land=require('../../src/recommendation/land_base');
const economy=require('../../src/recommendation/land_base_economy');
const {withEquipmentIndexCache}=require('../../src/domain/fleet/equipment_planner');

test('6-4 keeps ordered target pairs, the original plan, unchanged aircraft and strong alternatives',()=>{
  const {store,bases}=fixture();
  function dispatch(id,targets){
    const plan=structuredClone(bases),master=5000+id;
    plan[1].targets=targets;
    store.const.$equips[master]={...store.const.$equips[169],api_id:master,api_baku:id};
    store.info.equips[master]={api_id:master,api_slotitem_id:master,api_level:0,api_alv:0};
    plan[1].slots[0].itemId=master;
    return {bases:plan};
  }
  const strike=[1,2,3,4,5,6,7].map(i=>dispatch(i,['N','N']));
  const forward=dispatch(8,['C','N']),concentrated=dispatch(9,['C','C']);
  const existing={bases:economy.existingDispatches(store,'6-4',bases)[0]};
  const field=[...strike,forward,concentrated,existing],before=structuredClone(field);
  const nodes=land.singleStrikeTargets(store,'6-4',['C','N'],'N',field);
  const kept=land.screenSingleSquadron(store,nodes,field);
  assert.deepEqual(kept,[strike[0],...strike.slice(-3),forward,concentrated,existing]);
  assert.deepEqual(field,before);
  assert(kept.every(d=>land.validatePlan(store,{area:'6-4',scheme:{ships:[]},bases:d.bases}).valid));
  forward.bases[0].mode=1;forward.bases[0].targets=['C','C'];
  assert.equal(land.singleStrikeTargets(store,'6-4',['C','N'],'N',field),null);
});

test('strike screening follows actual wave types and squadron constraints regardless of map id',()=>{
  const {store}=fixture();
  const targets=(area,...waves)=>land.singleStrikeTargets(store,area,waves,waves.at(-1),[{bases:[{mode:1,targets:waves}]}]);
  assert(targets('7-4','H','H'));
  assert.equal(targets('7-4','H','P'),null,'mixed surface and submarine targets');
  const support=targets('6-4','M','N');
  assert(support.has('N')&&!support.has('M'),'ASW support does not disable screening at the objective');
  const variants=Array.from({length:6},()=>({bases:[{mode:1,targets:['M','N'],slots:[{planned:true}]}]}));
  assert.deepEqual(land.screenSingleSquadron(store,support,variants),variants,'support plans bypass strike grouping');
  assert.equal(targets('6-4','N','M'),null,'ASW objective');
  assert.equal(targets('6-4','C','?'),null,'unknown wave');
  assert.equal(targets('6-5','M','M'),null,'two teams and base raids');
});

test('observed plane indexes never retain draft claims or survive a snapshot',()=>{
  const {store,bases}=fixture();
  const valid=ships=>land.validatePlan(store,{area:'6-4',bases,scheme:{ships}}).valid;
  withEquipmentIndexCache(store,()=>{
    assert(valid([]));
    assert(!valid([{slots:[11]}]));
    assert(!valid([{slots:[],ex:12}]));
    assert(valid([]));
  });
  store.info.ships[1].api_slot_ex=11;
  assert(!valid([]));
  withEquipmentIndexCache(store,()=>assert(!valid([])));
  store.info.ships[1].api_slot_ex=-1;
  assert(valid([]));
});

test('shared aircraft inventory respects each base, draft, fleet and live relocation',()=>{
  const {store,bases}=fixture();
  const ids=(area,baseRid,args={})=>land.inventory(store,{area,baseRid,...args}).map(row=>row.itemId);
  withEquipmentIndexCache(store,()=>{
    assert(ids('6-5',1).includes(1));
    assert(!ids('6-4',2).includes(1));
    assert(!ids('7-4',1).includes(1));
    assert(ids('7-4',1).includes(11));
    assert(!ids('6-5',1,{bases}).includes(11));
    assert(!ids('6-5',1,{scheme:{ships:[{ex:11}]}}).includes(11));
    assert(ids('6-5',1).includes(11));
  });
  store.info.airbaseRelocations=[{itemId:11}];
  assert(!ids('6-5',1).includes(11));
  withEquipmentIndexCache(store,()=>assert(!ids('7-4',1).includes(11)));
  store.info.airbaseRelocations=[];
  store.info.airbase[1].api_plane_info[0].api_slotid=1;
  withEquipmentIndexCache(store,()=>{
    assert(!ids('6-5',2).includes(1),'ambiguous owners cannot supply aircraft');
    assert(!land.validatePlan(store,{area:'6-4',scheme:{ships:[]},bases:land.sourceBases(store,'6-4')
      .map((b,i)=>i?b:{...b,targets:['N','N']})}).valid);
  });
});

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

test('stock-only passes retain the full filtered field, including locked and split-wave drafts',()=>{
  const {store,args}=setup();
  args.routeNodes=['C','N'];
  store.const.$equips[169]={...store.const.$equips[169],api_baku:40,api_raig:40};
  const stock=plan=>plan.some(b=>b.slots.some(s=>s.planned&&!s.withinBase));
  const full=bases=>land.aircraftAlternatives(store,{...args,bases,screen:true}).filter(stock);
  for(const locked of [false,true]){
    args.bases[0].targets=locked?['C','N']:['N','N'];
    args.bases[0].slots[0].locked=locked;
    const cross=land.concentratedExistingAircraft(store,args);
    const expected=[...full(args.bases).slice(0,4),...cross,
      ...cross.slice(0,2).flatMap(plan=>full(plan).slice(0,2))];
    const unique=[...new Map(expected.map(plan=>[JSON.stringify(plan),plan])).values()];
    assert(unique.some(stock));
    withEquipmentIndexCache(store,()=>{
      const plans=land.existingAircraftCandidates(store,args);
      assert.deepEqual(plans,unique);
      assert(plans.every(plan=>land.validatePlan(store,{...args,bases:plan}).valid));
      const reserved=land.existingAircraftCandidates(store,{...args,scheme:{ships:[{slots:[11]}]}});
      assert(reserved.every(plan=>plan.every(b=>b.slots.every(s=>s.itemId!==11))));
      assert.deepEqual(land.existingAircraftCandidates(store,args),unique);
    });
  }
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
