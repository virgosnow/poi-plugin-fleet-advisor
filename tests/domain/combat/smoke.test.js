'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {profile,roll,isSmoke}=require('../../../src/domain/combat/smoke');
const {projectShip}=require('../../../src/domain/fleet/fleet_metrics');
const fixture=require('../../helpers/workbench_fixture');
function setup(luck=18){
  const store=fixture();store.info.ships[1].api_lucky=[luck,99];
  const add=(id,name,stars=0)=>{
    store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,54,54]};
    store.info.equips[id]={api_slotitem_id:id,api_level:stars};
  };
  add(500,'発煙装置(煙幕)');add(501,'発煙装置改（煙幕）');add(502,'発煙装置(煙幕)');add(503,'阻塞気球');
  const project=(...ids)=>[1,2,3,4].map((id,i)=>projectShip(store,id,{slots:i?[-1,-1]:[ids[0]??-1,ids[1]??-1],ex:ids[i+2]??-1}));
  const read=(...ids)=>profile(store,project(...ids));
  return {store,project,read,add};
}
test('Pg activation and conditional Pm sizes become unconditional probabilities for the projected fleet',()=>{
  const {read,store}=setup();
  store.info.ships[2].api_slot=[501,500]; // worn gear must not leak into an empty draft
  assert.equal(read(),null);assert.equal(read(503),null);
  assert(isSmoke(store.const.$equips[501]));assert(!isSmoke(store.const.$equips[503]));
  assert.deepEqual(read(500),{rate:0,layers:[0,0,0]});
  assert.deepEqual(read(501),{rate:.8,layers:[.504,.296,0]});
  assert.deepEqual(read(500,502),read(501));
  assert.deepEqual(read(500,-1,-1,501),{rate:1,layers:[.48,.3,.22]});
  assert.deepEqual(read(500,502,-1,501),{rate:1,layers:[.33,.3,.37]});
  store.info.equips[501].api_level=2;
  assert.deepEqual(read(501),{rate:1,layers:[.6,.4,0]});
  store.info.equips[500].api_level=10;
  assert.deepEqual(read(500),{rate:.4,layers:[.4,0,0]});
  assert.deepEqual(read(501,500),{rate:1,layers:[.36,.3,.34]});
});
test('unknown luck, improvements, equipment and missing ships never produce a usable smoke profile',()=>{
  const {store,read,project}=setup();
  assert.equal(profile(store,project(501).slice(0,3)),null);
  assert.equal(read(501,9999),null);
  delete store.info.ships[1].api_lucky;assert.equal(read(501),null);
  store.info.ships[1].api_lucky=[18,99];
  for(const value of [undefined,null,-1,1.2,11]){store.info.equips[501].api_level=value;assert.equal(read(501),null);}
});
test('high improvement caps triples first and never yields negative probability',()=>{
  const {add,read}=setup(100);
  add(504,'発煙装置改(煙幕)',10);add(505,'発煙装置改(煙幕)',10);
  assert.deepEqual(read(504,500,501),{rate:1,layers:[0,.09,.91]});
  assert.deepEqual(read(504,505,501),{rate:1,layers:[0,0,1]});
});
test('one draw covers failure and all sizes; absent and impossible screens take no draws',()=>{
  const {read}=setup();
  assert.equal(roll(null,assert.fail),0);assert.equal(roll(read(500),assert.fail),0);
  for(const [reading,expected] of [[read(501),[200,504,296,0]],[read(501,500),[0,480,300,220]]]){
    const counts=[0,0,0,0];let draws=0;
    for(let i=0;i<1000;i++)counts[roll(reading,()=>{draws++;return (i+.5)/1000;})]++;
    assert.equal(draws,1000);assert.deepEqual(counts,expected);
  }
});
