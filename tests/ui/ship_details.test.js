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

test('equipment contributions use the unequipped hull and preserve negative values',()=>{
  const store=fixture(),ship=store.info.ships[1];
  Object.assign(ship,{api_slot:[-1,-1],api_slot_ex:0,api_karyoku:[20,20],api_kaihi:[40,40],api_lucky:[12,12]});
  Object.assign(store.const.$ships[1],{api_ctype:1,api_aftershipid:'0',api_slot_num:2});
  store.const.$equips[1]={api_id:1,api_name:'测试炮',api_type:[0,0,1,1],api_houg:5,api_houk:-2};
  store.info.equips[101]={api_id:101,api_slotitem_id:1,api_level:0};
  const entry={id:1,slots:[101,-1],ex:-1},rows=details.statsWithEquipment(store,entry);
  const by=label=>rows.find(row=>row.label===label);
  assert.equal(by('火力').value,25);assert.equal(by('火力').equipmentContribution,5);
  assert.equal(by('回避').value,38);assert.equal(by('回避').equipmentContribution,-2);
  assert.equal(by('运').equipmentContribution,undefined,'luck is not projected by the panel model');
  ship.api_slot=[101,-1];ship.api_karyoku=[25,25];ship.api_kaihi=[38,38];
  const current=details.displayCurrentStats(new Map(),store,1,true);
  assert.equal(current.find(row=>row.label==='火力').equipmentContribution,5);
  assert.equal(current.find(row=>row.label==='回避').equipmentContribution,-2);
  const missing=details.statsWithEquipment(store,{id:1,slots:[999,-1],ex:-1});
  assert.equal(missing.find(row=>row.label==='火力').equipmentContribution,undefined);
});

test('attribute contribution labels show signs without a tooltip or extra focus target',()=>{
  const h=(type,props,...children)=>({type,props:props||{},children});
  const positive=details.value(h,{value:25,equipmentContribution:5});
  assert.equal(positive.children[1].children[0],'（+5）');assert.equal(positive.children[1].props['data-tone'],'positive');
  const negative=details.value(h,{value:38,equipmentContribution:-2});
  assert.equal(negative.children[1].children[0],'（-2）');assert.equal(negative.children[1].props['data-tone'],'negative');
  for(const item of [positive,negative]){assert.equal(item.children[1].props['data-tooltip'],undefined);assert.equal(item.children[1].props.tabIndex,undefined);}
  assert.equal(details.value(h,{value:0,equipmentContribution:0}).children[1],null);
});

test('equipment contribution includes known ship and equipment synergy',()=>{
  const store=fixture(),ship=store.info.ships[1];
  Object.assign(ship,{api_ship_id:506,api_slot:[-1,-1,-1,-1],api_slot_ex:0,api_karyoku:[81,81],api_raisou:[90,90],
    api_taiku:[86,86],api_soukou:[78,78],api_kaihi:[77,77],api_taisen:[0,0],api_sakuteki:[80,80],api_lucky:[18,80]});
  store.const.$ships[506]={api_id:506,api_name:'最上改二特',api_ctype:9,api_stype:6,api_aftershipid:'0',api_slot_num:4};
  store.info.equips[101]={api_slotitem_id:50,api_level:0};store.const.$equips[50]={api_id:50,api_name:'20.3cm(3号)連装砲',api_type:[0,0,2,0],api_houg:10,api_tyku:4,api_houm:1};
  store.info.equips[103]={api_slotitem_id:410,api_level:0};store.const.$equips[410]={api_id:410,api_name:'21号対空電探改二',api_type:[0,0,13,0],api_saku:7,api_tyku:7,api_houm:4,api_houk:4};
  const fire=details.statsWithEquipment(store,{id:1,slots:[101,-1,103,-1],ex:-1}).find(row=>row.label==='火力');
  assert.equal(fire.value,102);assert.equal(fire.equipmentContribution,21,'raw firepower and synergy are both represented');
});
