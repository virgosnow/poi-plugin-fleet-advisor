'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const land=require('../../src/recommendation/land_base');
const templates=require('../../src/recommendation/land_base_templates');
const fixture=require('../helpers/land_base_economy_fixture');

function setup(){
  const {store}=fixture(),area='6-4';
  store.info.airbase.length=1;
  for(const s of store.info.airbase[0].api_plane_info)Object.assign(s,{api_slotid:0,api_count:0,api_state:0});
  store.info.equips={};
  function add(id,type,stats={}){
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0,api_alv:0};
    store.const.$equips[id]={api_id:id,api_name:'plane'+id,api_type:[0,0,type],api_distance:8,
      api_baku:0,api_raig:0,api_tyku:3,api_saku:8,...stats};
  }
  for(let i=1;i<=4;i++)add(100+i,47,{api_baku:10+i,api_raig:10+i});
  add(105,48);add(106,48);add(311,49);
  add(107,8,{api_raig:100});add(108,7,{api_baku:100});
  const bases=land.sourceBases(store,area),scheme={ships:[]};
  function fits(id){
    const available=land.inventory(store,{area,bases,scheme,baseRid:1});
    return templates.candidates(store,available,bases[0],land.nodesFor(area,[id],store))
      .map(options=>options[0].rows.map(r=>r.itemId));
  }
  return {store,area,bases,scheme,add,fits};
}
test('fixed strike shapes prioritize native aircraft over even stronger carrier stock',()=>{
  const {fits}=setup(),ids=fits('J');
  assert.deepEqual(ids,[[104,103,102,101],[104,103,102,105],[311,104,103,102],[311,104,103,105],[104,103,105,106]]);
});
test('route, transfer and fleet reservations are checked after ranking each profile',()=>{
  const {store,fits,scheme}=setup();
  store.const.$equips[104].api_distance=5;
  assert.deepEqual(fits('J')[0],[103,102,101,107]);
  assert.deepEqual(fits('N')[0],[104,103,102,101]);
  store.info.airbaseRelocations=[{itemId:104}];
  assert.deepEqual(fits('N')[0],[103,102,101,108]);
  scheme.ships.push({slots:[108]});
  assert(fits('N').every(row=>!row.includes(108)&&!row.includes(104)&&!row.includes(107)));
  store.info.equips[204]={...store.info.equips[104],api_id:204};
  assert.deepEqual(fits('N')[0],[204,103,102,101]);
});
test('pure ASW keeps four patrol planes available and excludes surface-only aircraft',()=>{
  const {fits,add}=setup();
  for(let id=201;id<=204;id++)add(id,47,{api_tais:11});
  add(205,8,{api_tais:20});
  assert.deepEqual(fits('M'),[[201,202,203,204],[311,201,202,203]]);
});
test('a locked empty slot and a locked dispatch survive the constrained fallback',()=>{
  const {store,bases,area,scheme}=setup();
  bases[0].slots[1].locked=true;
  Object.assign(bases[0],{targets:['J','N'],targetsLocked:true});
  const args={area,bases,scheme,routeNodes:['J','N'],useTemplates:true};
  const before=structuredClone(bases),plan=land.recommendLandBases(store,args);
  assert.deepEqual(bases,before);
  assert.deepEqual(plan.bases[0].targets,['J','N']);
  assert.equal(plan.bases[0].slots[1].itemId,0);
  assert(plan.bases[0].slots.some(s=>s.itemId>0));
  assert(land.validatePlan(store,{...args,bases:plan.bases}).valid);
});
test('a shortage of aircraft still allows a legal partial dispatch',()=>{
  const {store,area,bases,scheme}=setup();
  store.info.equips={101:store.info.equips[101]};
  const args={area,routeNodes:['N'],scheme,bases,useTemplates:true};
  const plan=land.recommendLandBases(store,args);
  assert.deepEqual(plan.bases[0].targets,['N','N']);
  assert.deepEqual(plan.bases[0].slots.map(s=>s.itemId).filter(Boolean),[101]);
  assert(land.validatePlan(store,{...args,bases:plan.bases}).valid);
});
test('a mixed wave can carry a patrol plane without assigning a multi-role plane twice',()=>{
  const {store,fits,add}=setup();
  store.const.$equips[104].api_tais=11;
  add(201,47,{api_tais:10});
  const rows=fits('J');
  assert(rows.every(row=>!row.includes(201)));
  const bases=land.sourceBases(store,'6-4');
  const available=land.inventory(store,{area:'6-4',bases,baseRid:1});
  const mixed=templates.candidates(store,available,bases[0],land.nodesFor('6-4',['J','M'],store))
    .flat().map(o=>o.rows.map(r=>r.itemId));
  assert(mixed.some(row=>row.includes(201)&&row.includes(104)));
  assert(mixed.every(row=>new Set(row).size===4));
});
test('automatic dispatch never enters the parallel fleet ranking batches',async()=>{
  const {store,landBases}=require('../helpers/air_support_fixture')();
  const {recommendNormalFleetParallel}=require('../../src/recommendation/normal');
  const batches=[];
  const result=await recommendNormalFleetParallel(store,{area:'6-5',target:'boss',landBases},(batch,local)=>{
    batches.push(batch.kind);
    assert.notEqual(batch.kind,'base-plans');
    assert(!batch.args?.landBases?.length);
    for(const item of batch.items)assert(!item.landBases?.length);
    return local();
  });
  assert(result.recommendations.length>0);
  assert(result.recommendations.every(r=>!r.questPlan?.proposal));
  assert(batches.some(k=>k.startsWith('boss')),JSON.stringify(batches));
  assert.equal(batches.filter(k=>k==='seeds').length,1,'do not retry fleet-only scores before dispatch');
});
