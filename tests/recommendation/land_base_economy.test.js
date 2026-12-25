'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const setup=require('../helpers/land_base_economy_fixture');
const economy=require('../../src/recommendation/land_base_economy');
const land=require('../../src/recommendation/land_base');
const battle=require('../../src/domain/combat/land_base');
test('existing squadron remains an observed, refilled reference with explicit setup costs',()=>{
  const {store,bases}=setup(),before=JSON.stringify([store,bases]);
  const [candidate]=economy.existingDispatches(store,'6-4',bases);
  assert(candidate);assert.deepEqual(candidate[0].targets,['N','N']);assert.equal(candidate[1].targets.length,0);
  assert.deepEqual(candidate[0].slots.map(s=>s.count),[11,11,10,12]);
  assert(candidate[0].slots.every(s=>s.assumeResupply));
  assert(land.validatePlan(store,{area:'6-4',bases:candidate,scheme:{ships:[]}}).valid);
  const reading=battle.inspectSquadron(store,candidate[0]);
  assert.deepEqual(reading.slots.map(s=>s.count),[18,18,18,18]);
  assert(reading.reasons.some(s=>s.includes('补满后')));
  assert.deepEqual(candidate[0].slots.map(s=>s.count),[11,11,10,12]);
  assert.equal(economy.estimate(store,'6-4',candidate).bauxite,140);
  assert.equal(economy.estimate(store,'6-4',bases).assignmentBauxite,864);
  assert.equal(economy.estimate(store,'6-4',bases).bauxite,1004,'the full plan also replenishes the unchanged first team');
  assert(economy.cheaper(store,'6-4',candidate,bases));
  assert.equal(JSON.stringify([store,bases]),before);
  const moved={...candidate[0],slots:candidate[0].slots.map((s,i)=>i<2?
    {...candidate[0].slots[1-i],slotId:i+1,planned:true,withinBase:true}:s)};
  assert.deepEqual(battle.inspectSquadron(store,moved).slots.map(s=>s.count),[18,18,18,18]);
  store.info.airbase[0].api_plane_info[0].api_count=12;
  assert.equal(battle.inspectSquadron(store,candidate[0]).status,'unknown','stale observed counts cannot be promoted');
  assert(!land.validatePlan(store,{area:'6-4',bases:candidate,scheme:{ships:[]}}).valid);
});
test('manual locks, unavailable aircraft and unknown prices remain protected',()=>{
  const f=setup();
  assert.deepEqual(economy.existingDispatches(f.store,'6-4',f.bases.map((b,i)=>i===1?{...b,targetsLocked:true}:b)),[]);
  const edited=f.bases.map((b,i)=>i===0?{...b,slots:b.slots.map((s,k)=>k? s:{...s,itemId:11})}:b);
  assert.deepEqual(economy.existingDispatches(f.store,'6-4',edited),[]);
  f.store.info.airbase[0].api_plane_info[0].api_state=2;
  assert.deepEqual(economy.existingDispatches(f.store,'6-4',f.bases),[]);
  f.store.info.equips[11].api_slotitem_id=99999;
  assert.equal(economy.estimate(f.store,'6-4',f.bases).bauxite,null);
  const existing=economy.observedBases(f.store,'6-4');
  assert(!economy.cheaper(f.store,'6-4',f.bases,existing),'an unknown placement cannot be counted as free');
  assert.equal(economy.closeRates(.5,.481),true);assert.equal(economy.closeRates(.5,.479),false);
  assert.equal(economy.closeRates(.01,0),false,'relative guard prevents treating zero as close to a small result');
});
test('a ready zero-plane slot can be replenished but a cross-team swap does not incur placement cost',()=>{
  const f=setup();f.store.info.airbase[0].api_plane_info[0].api_count=0;f.bases[0].slots[0].count=0;
  const [reference]=economy.existingDispatches(f.store,'6-4',f.bases);
  assert(reference);assert.equal(reference[0].slots[0].count,0);
  assert.equal(battle.inspectSquadron(f.store,reference[0]).slots[0].count,18);
  assert(land.validatePlan(f.store,{area:'6-4',bases:reference,scheme:{ships:[]}}).valid);
  const current=land.sourceBases(f.store,'6-4');
  const swapped=structuredClone(current);
  [swapped[0].slots[1].itemId,swapped[1].slots[1].itemId]=[swapped[1].slots[1].itemId,swapped[0].slots[1].itemId];
  const cost=economy.estimate(f.store,'6-4',swapped);
  assert.equal(cost.placements,0);assert.equal(cost.assignmentBauxite,0);
});
test('the already selected observed team receives a refilled reference without overriding locks',()=>{
  const f=setup(),current=land.sourceBases(f.store,'6-4');
  current[0].targets=['N','N'];current[0].targetsLocked=true;current[0].modeLocked=true;current[0].slots[0].locked=true;
  const [reference]=economy.existingDispatches(f.store,'6-4',current);
  assert(reference);assert(reference[0].targetsLocked&&reference[0].modeLocked&&reference[0].slots[0].locked);
  assert(reference[0].slots.every(slot=>slot.assumeResupply));
  assert.deepEqual(reference[0].slots.map(slot=>slot.count),[11,11,10,12]);
  assert(land.validatePlan(f.store,{area:'6-4',bases:reference,scheme:{ships:[]}}).valid);
});

test('a first-pass refit still compares the original sortie planes, while respecting held slots',()=>{
  const f=setup(),original=economy.observedBases(f.store,'6-4')[0];
  const active={...original,targets:['N','N'],slots:original.slots.map((s,i)=>i===0?{...s,itemId:11,count:18,planned:true}:s)};
  const other=economy.observedBases(f.store,'6-4')[1];
  const [reference]=economy.existingDispatches(f.store,'6-4',[active,other]);
  assert.deepEqual(reference[0].slots.map(slot=>slot.itemId),[1,2,3,4]);
  assert(reference[0].slots.every(slot=>slot.assumeResupply));
  active.slots[0].locked=true;
  assert.deepEqual(economy.existingDispatches(f.store,'6-4',[active,other]),[]);
});
