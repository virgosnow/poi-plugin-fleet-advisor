'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {SortieReturnObserver}=require('../../src/infrastructure/sync/sortie_return');
const state=(account=1,sortie=false)=>({info:{basic:{api_member_id:account}},sortie:{sortieStatus:[sortie]}});
const response=(path,result)=>({path:'/kcsapi/'+path,body:result===undefined?{}:{api_result:result}});
test('only a confirmed sortie followed by a successful port response advances the return sequence',()=>{
  const o=new SortieReturnObserver();
  o.observe(response('api_port/port',1),state());assert.equal(o.revision,0);
  o.observe(response('api_req_map/start',0),state());o.observe(response('api_port/port',1),state());assert.equal(o.revision,0);
  o.observe(response('api_req_map/start',1),state());
  o.observe(response('api_port/port',0),state());assert.equal(o.revision,0);
  o.observe(response('api_port/port',1),state());assert.equal(o.revision,1);
  o.observe(response('api_get_member/ship3',1),state(1,true));
  o.observe(response('api_port/port',1),state(1,true));assert.equal(o.revision,1,'old sortie state after port must not create a second return');
  o.observe(response('api_port/port',1),state());assert.equal(o.revision,1);
});
test('an already active sortie is observed, while session or account changes do not create a return',()=>{
  const o=new SortieReturnObserver();o.observe(null,state(1,true));
  o.observe(response('api_port/port'),state());assert.equal(o.revision,1);
  o.observe(response('api_req_map/start'),state());o.reset();o.observe(response('api_port/port'),state());assert.equal(o.revision,1);
  o.observe(response('api_req_map/start'),state());o.observe(response('api_port/port'),state(2));assert.equal(o.revision,1);
});

test('only a real return starts a fixed two-second pause regardless of resupply or equipment changes',()=>{
  let now=0;
  const o=new SortieReturnObserver({now:()=>now}),s=state();
  const port=()=>o.observe(response('api_port/port',1),s);
  port();assert(!o.settling());
  o.observe(response('api_req_map/start',1),s);port();assert(o.settling());
  now=1500;s.info.ships={1:{api_fuel:10}};o.observe(response('api_req_hokyu/charge',1),s);
  now=1999;s.info.equips={1:{api_level:2}};port();assert(o.settling());
  now=2000;assert(!o.settling());
  o.observe(response('api_req_map/start',1),s);port();assert(o.settling());
  o.reset();assert(!o.settling());
});
