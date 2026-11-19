'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture'),W=require('../../src/ui/workbench/workbench_model');
const details=require('../../src/ui/components/ship_details'),fleetMetrics=require('../../src/domain/fleet/fleet_metrics');

test('closed ship details reuse the visible draft without projecting equipment again',()=>{
  const store=fixture(),cache=new Map(),original=fleetMetrics.projectShip;let projections=0;
  Object.assign(store.const.$ships[1],{api_ctype:1,api_aftershipid:'0'});
  store.const.$equips[1]={api_id:1,api_name:'测试炮',api_type:[0,0,1,1],api_houg:5};
  store.info.equips[101]={api_id:101,api_slotitem_id:1,api_level:0};
  const draft={...W.entry(store,1),slots:[101,-1]},other=W.entry(store,2);
  fleetMetrics.projectShip=(...args)=>{projections++;return original(...args);};
  try{
    const visible=details.displayStats(cache,store,draft,true);assert.equal(visible[0].value,25);assert.equal(projections,2);
    assert.strictEqual(details.displayStats(cache,store,draft,false),visible);
    assert.strictEqual(details.displayStats(cache,store,W.entry(store,1),false),visible);
    assert.equal(projections,2,'hidden drafts do not trigger equipment projections');
    assert.equal(details.displayStats(cache,store,W.entry(store,1),true)[0].value,20);
    details.displayStats(cache,store,other,true);details.retainStats(cache,[other,null]);
    assert.equal(cache.has(1),false);assert.equal(cache.has(2),true);
  }finally{fleetMetrics.projectShip=original;}
});
