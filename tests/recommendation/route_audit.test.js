'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {audit,coverage,summarize,stages}=require('../../tools/dev/audit-routes.cjs');
const fixture=require('../helpers/workbench_fixture');
const {recommendedOptions}=require('../../src/domain/routes/route_plans');
const {recommendNormalFleetParallel}=require('../../src/recommendation/normal');

test('offline audit distinguishes an omitted branch, missing hull mix and an existing guide',()=>{
  const paths=[[...'CEG']],row={route:{ships:[7,7,1,1,1].map(stype=>({stype}))}};
  const guides=recommendedOptions('7-2','boss','gauge1').filter(o=>!o.fallback);
  assert.deepEqual(coverage(guides,row,paths),{kind:'covered',guides:['guide:7-2-dual-light']});
  assert.equal(coverage(guides.filter(o=>o.id!=='7-2-dual-light'),row,paths).kind,'composition');
  assert.equal(coverage(guides,row,[...paths,[...'BCEG']]).kind,'path');
});

test('audit requires the whole paired sample and keeps departure weights and arrival objectives',()=>{
  const sample={arrivals:40,wins:18,progress:{samples:64,arrivals:40,kills:24,damage:30,fleetDamage:36,a:32}};
  const rows=Array(64).fill(sample),balanced=summarize(rows,'balanced');
  assert.equal(balanced.samples,4096);
  assert.equal(balanced.arrivalRate,40/64);
  assert.equal(balanced.score,.25*40/64+.75*18/40);
  assert.equal(summarize(rows,'arrival').score,40/64);
  assert.equal(summarize(rows.slice(1),'balanced'),null);
  for(const change of [{incomplete:true},{unmatched:true},{progress:null},{wins:NaN}])
    assert.equal(summarize([{...sample,...change},...rows.slice(1)],'balanced'),null);
});

test('audit compares on an immutable inventory without enabling fallback in normal queries',async()=>{
  assert.equal(stages.length,42);
  assert(stages.includes('5-6:gauge2')&&!stages.includes('1-6'));
  const store=fixture(),before=structuredClone(store);
  const args={area:'1-1',airGoal:'superiority',comparePasses:true};
  let fallback=false;
  const normal=await recommendNormalFleetParallel(store,args,(batch,local)=>{
    if(batch.routes?.some(o=>o.fallback))fallback=true;
    return local();
  });
  assert(!fallback);
  const row=await audit({store},args.area);
  assert.equal(row.needed,false);
  assert.equal(row.preset.key,normal.recommendations[0].routeKey);
  assert.match(row.adaptive.key,/^fallback:/);
  // This minimal inventory has no HP or combat masters. Neither side can
  // claim a win just because both searches produced legal fleets.
  assert.equal(row.status,'incomplete');
  assert.equal(row.deltaPoints,undefined);
  assert.equal(typeof row.sameHulls,'boolean');
  assert(!row.sameOrder||row.sameHulls);
  assert(!/instanceId|ship_id|scheme|api_/.test(JSON.stringify(row)));
  assert.deepEqual(store,before);
});

test('a missing preset still triggers the normal adaptive fallback',async()=>{
  const row=await audit({store:fixture()},'2-4');
  assert.equal(row.needed,true);
  assert.equal(row.status,'noPreset');
  assert.equal(row.preset,null);
  assert.match(row.adaptive.key,/^fallback:/);
});
