'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {dispatchSamples}=require('../../src/recommendation/dispatch_samples');
const fixture=require('../helpers/land_base_economy_fixture');
const {validatePlan}=require('../../src/recommendation/land_base');

function setup(){
  const {store,bases}=fixture(),report={scheme:{ships:[]}},basis={probability:1};
  const inputs=Array.from({length:3},()=>({report,basis,landBases:structuredClone(bases)}));
  inputs[1].landBases[1].targets=['C','N'];
  // Equivalent stock copies, different assignment and lock metadata.
  const slots=inputs[2].landBases[1].slots;
  [slots[1].itemId,slots[2].itemId]=[slots[2].itemId,slots[1].itemId];
  slots[1].locked=true;
  for(const input of inputs)assert(validatePlan(store,{area:'6-4',scheme:report.scheme,bases:input.landBases}).valid);
  const items=inputs.flatMap((_,i)=>[[i,7],[i,9]]);
  return {store,batch:{items,inputs}};
}
const score=wins=>({wins,arrivals:50});
test('validated equivalent dispatches share only numerical results in original order',()=>{
  const {store,batch}=setup(),before=structuredClone(batch);
  const steps=dispatchSamples(store,batch);
  assert.deepEqual(steps.next().value.items,batch.items.slice(0,4));
  assert.deepEqual(steps.next([1,2,3,4].map(score)),{done:true,value:[1,2,3,4,1,2].map(score)});
  assert.deepEqual(batch,before);
});
test('partial hits, wave order, counts, stars, rank, seed and fleet remain distinct',()=>{
  for(const change of [
    ({batch})=>batch.items.pop(),({batch})=>batch.items.at(-1)[1]++,
    ({batch})=>batch.inputs[2].report={...batch.inputs[0].report},
    ({batch})=>batch.inputs[2].landBases[1].targets=['N','C'],
    ({batch})=>batch.inputs[2].landBases[1].slots[1].count--,
    ({store})=>store.info.equips[13].api_level++,({store})=>store.info.equips[13].api_alv++
  ]){
    const input=setup();change(input);
    assert.equal(dispatchSamples(input.store,input.batch).next().value,input.batch);
  }
});
test('incomplete or missing numerical evidence is never copied to a sibling',()=>{
  for(const failed of [null,{...score(3),incomplete:true},{...score(3),unmatched:true},score(51)]){
    const {store,batch}=setup(),steps=dispatchSamples(store,batch);
    steps.next();
    const rows=[score(1),failed,score(2),score(3)];
    assert.deepEqual(steps.next(rows).value.items,batch.items.slice(4));
    assert.deepEqual(steps.next([4,5].map(score)).value,rows.concat([4,5].map(score)));
  }
});

test('split jet waves share exactly the independent result after verified resupply',()=>{
  const {runVictoryBatch}=require('../../src/recommendation/boss_victory');
  const {store,report,option,landBases}=require('../helpers/air_support_fixture')();
  store.info.resources={steel:75};
  store.const.$equips[561]={...store.const.$equips[110],api_id:561,api_type:[0,0,57,57],api_name:'Ho229'};
  store.info.equips[110].api_slotitem_id=561;
  store.info.equips[210]={...store.info.equips[110],api_id:210};
  landBases[0].targets=['I','M'];
  store.info.airbase[0].api_plane_info[0].api_count=10;
  Object.assign(landBases[0].slots[0],{count:10,assumeResupply:true});
  const stock=structuredClone(landBases);
  stock[0].slots[0]={slotId:1,itemId:210,count:18,maxCount:18,planned:true};
  const basis={paths:[option.nodes],probability:1};
  const inputs=[landBases,stock].map(bases=>{
    assert(validatePlan(store,{area:'6-5',scheme:report.scheme,bases}).valid);
    return {report,basis,landBases:bases};
  });
  const batch={items:[[0,7],[0,9],[1,7],[1,9]],inputs,option,goal:{rank:'S',destination:'M'}};
  const direct=runVictoryBatch(store,batch);
  assert(direct.every(Boolean));
  const steps=dispatchSamples(store,batch),work=steps.next().value;
  assert.equal(work.items.length,2);
  assert.deepEqual(steps.next(runVictoryBatch(store,work)).value,direct);
  delete landBases[0].slots[0].assumeResupply;
  assert.equal(dispatchSamples(store,batch).next().value,batch);
});
