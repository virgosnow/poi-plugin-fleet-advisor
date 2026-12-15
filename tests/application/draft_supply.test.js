'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {draftSupply,supplySignature}=require('../../src/application/models/draft_supply');

function setup(){
  const store=fixture(),ship=store.info.ships[1],master=store.const.$ships[1];
  master.api_maxeq=[12,0];
  store.info.equips[101]={api_slotitem_id:501};store.const.$equips[501]={api_type:[0,0,6]};
  store.info.equips[102]={api_slotitem_id:502};store.const.$equips[502]={api_type:[0,0,6]};
  store.info.equips[103]={api_slotitem_id:503};store.const.$equips[503]={api_type:[0,0,30]};
  ship.api_slot=[101,-1];ship.api_onslot=[12,0];
  return {store,ship,master,slots:[{id:1,slots:[101,-1],ex:-1},null]};
}
const state=(store,slots)=>draftSupply(store,slots).state;

test('aggregates observed fuel and ammunition; known deficits override unknowns',()=>{
  const {store,ship,slots}=setup();
  assert.equal(state(store,slots),'full');
  ship.api_fuel--;assert.equal(state(store,slots),'low');
  ship.api_fuel++;ship.api_bull--;assert.equal(state(store,slots),'low');
  delete ship.api_fuel;assert.equal(state(store,slots),'low');
  ship.api_bull++;assert.equal(state(store,slots),'unknown');
  assert.equal(state(store,[]),'unknown');assert.equal(state(store,[null]),'unknown');
  assert.equal(state(store,[{id:999,slots:[]}]),'unknown');
  assert.equal(state(store,null),'unknown');
});

test('uses observed aircraft only in unchanged slots and honors expanded capacity',()=>{
  const {store,ship,master,slots}=setup();
  ship.api_onslot[0]=11;assert.equal(state(store,slots),'low');
  ship.api_onslot[0]=12;ship.api_onslot_max=[15,0];assert.equal(state(store,slots),'low');
  ship.api_onslot[0]=15;assert.equal(state(store,slots),'full');
  assert.deepEqual(master.api_maxeq,[12,0]);
  slots[0].slots[0]=102;assert.equal(state(store,slots),'unknown');
  slots[0].slots[0]=-1;assert.equal(state(store,slots),'unknown');
  slots[0].slots[0]=103;assert.equal(state(store,slots),'unknown');
  ship.api_fuel--;assert.equal(state(store,slots),'low');
});

test('type 41 uses the execution supply limit of one, even with expanded hangars',()=>{
  const {store,ship,master,slots}=setup();
  store.const.$equips[501].api_type[2]=41;ship.api_onslot_max=[15,0];ship.api_onslot[0]=1;
  assert.equal(state(store,slots),'full');
  ship.api_onslot[0]=0;assert.equal(state(store,slots),'low');
  ship.api_onslot[0]=1;delete ship.api_onslot_max;master.api_maxeq[0]=null;
  assert.equal(state(store,slots),'unknown');
});

test('ignores empty and non-aircraft slots, including transport drums and expansion',()=>{
  const {store,ship,slots}=setup();
  ship.api_slot=[-1,103];ship.api_onslot=[0,0];
  slots[0].slots=[-1,103];slots[0].ex=101;
  assert.equal(state(store,slots),'full');
  slots[0].slots[1]=-1;assert.equal(state(store,slots),'full');
  ship.api_slot[0]=103;slots[0].slots[0]=103;assert.equal(state(store,slots),'full');
});

test('missing slot, equipment, type, capacity or plane observations remain unknown',()=>{
  const mutations=[
    ({ship})=>{delete ship.api_slot;},
    ({slots})=>{slots[0].slots=[];},
    ({store})=>{delete store.info.equips[101];},
    ({store})=>{delete store.const.$equips[501];},
    ({store})=>{delete store.const.$equips[501].api_type;},
    ({master})=>{master.api_maxeq[0]=null;},
    ({ship})=>{delete ship.api_onslot;},
    ({master})=>{delete master.api_slot_num;},
    ({master})=>{delete master.api_fuel_max;},
    ({ship})=>{ship.api_bull=null;},
  ];
  for(const mutate of mutations){const f=setup();mutate(f);assert.equal(state(f.store,f.slots),'unknown');}
});

test('incomplete draft IDs and malformed slot arrays remain safe and unknown',()=>{
  const {store,slots}=setup();
  for(const entry of [{slots:[-1,-1]},{id:999,slots:[-1,-1]},{id:1,slots:{}},{id:1,slots:[undefined,-1]}]){
    assert.equal(state(store,[entry]),'unknown');
    assert.equal(typeof supplySignature(store,[entry]),'string');
  }
  store.info.ships[1].api_slot={};
  assert.equal(state(store,slots),'unknown');assert.equal(typeof supplySignature(store,slots),'string');
});

test('signature follows draft and in-place observation changes but ignores unrelated state',()=>{
  const {store,ship,master,slots}=setup();
  const signature=()=>supplySignature(store,slots),changed=mutate=>{const before=signature();mutate();assert.notEqual(signature(),before);};
  const original=signature();ship.api_cond--;assert.equal(signature(),original);
  changed(()=>ship.api_fuel--);changed(()=>ship.api_bull--);changed(()=>ship.api_onslot[0]--);
  changed(()=>ship.api_onslot_max=[13,0]);changed(()=>ship.api_onslot_max[0]++);
  changed(()=>master.api_maxeq[0]++);changed(()=>master.api_fuel_max++);changed(()=>master.api_bull_max++);
  changed(()=>slots[0].slots[0]=102);changed(()=>ship.api_slot[0]=102);
  changed(()=>store.info.equips[102].api_slotitem_id=501);changed(()=>store.const.$equips[501].api_type[2]=7);
  changed(()=>slots.push({id:2,slots:[-1,-1]}));
  assert.equal(typeof signature(),'string');
});

test('calculation leaves store and draft untouched',()=>{
  const {store,slots}=setup(),before=structuredClone({store,slots});
  draftSupply(store,slots);supplySignature(store,slots);
  assert.deepEqual({store,slots},before);
});
