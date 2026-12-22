'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../../helpers/workbench_fixture');
const {projectShip}=require('../../../src/domain/fleet/fleet_metrics');
const {withEquipmentIndexCache}=require('../../../src/domain/fleet/equipment_planner');
const {loadoutAccuracy,projectedHull}=require('../../../src/domain/combat/combat_projection');

function setup(){
  const store=fixture(),ship=store.info.ships[1],master=store.const.$ships[1];
  Object.assign(ship,{api_maxhp:30,api_nowhp:30});
  Object.assign(master,{api_name:'金剛改二',api_stype:8,api_ctype:6,api_aftershipid:'0'});
  const entry={id:1,slots:[],ex:-1};
  function add(id,type,level,stats={},icon=type){
    const iid=100+entry.slots.length;
    store.info.equips[iid]={api_slotitem_id:id,api_level:level};
    store.const.$equips[id]={api_id:id,api_name:'装备',api_type:[0,0,type,icon],...stats};
    entry.slots.push(iid);return iid;
  }
  const target=()=>projectShip(store,1,{slots:entry.slots,ex:entry.ex});
  return {store,entry,ship,master,add,target,read:()=>loadoutAccuracy(store,target())};
}

test('ordinary shelling uses per-gun and AP shell roots, only green secondary guns and no rounding',()=>{
  const f=setup();
  f.add(1,1,2);f.add(4,2,2);f.add(7,3,4);f.add(8,38,1);f.add(36,19,9);
  f.add(10,4,9,{api_houm:2},16);f.add(15,4,4,{api_houm:1},4);
  const result=f.read();
  assert(Math.abs(result.shelling-(3+2*Math.sqrt(2)+2+1+3+3))<1e-10);
  assert.equal(result.torpedo,3);
});

test('projected hull and offline helper use the draft including expansion radar, not worn gear',()=>{
  const f=setup();
  f.ship.api_slot[0]=f.add(1,1,0,{api_houm:25});
  f.add(27,12,9,{api_houm:2});f.add(31,13,4,{api_houm:3});
  f.add(30,93,1,{api_houm:4});f.entry.ex=f.entry.slots.pop();f.entry.slots.shift();
  const result=f.read();
  assert.equal(result.shelling,9+3+1.7*2+1.7);assert.equal(result.torpedo,9);
  assert.deepEqual(projectedHull(f.store,f.entry).accuracy,result);
});

test('visible accuracy is shelling-only; gun fit stays separate and estimates are neutral',()=>{
  const f=setup();
  f.add(7,3,4,{api_name:'35.6cm連装砲',api_houm:-1});
  f.add(288,4,10,{api_houm:2},4); // +1 visible accuracy at max improvement
  assert.deepEqual(f.read(),{shelling:4,torpedo:1,fit:7});
  f.store.info.equips[101].api_level=9;
  f.store.const.$equips[7].api_name='46cm三連装砲';
  assert.deepEqual(f.read(),{shelling:3,torpedo:1,fit:-10});
  f.store.const.$equips[7].api_name='未验证41cm炮';
  assert.deepEqual(f.read(),{shelling:3,torpedo:1,fit:0});
});

test('torpedo improvements use twice each root, not machine-gun or gun power improvements',()=>{
  const f=setup();
  f.add(13,5,9,{api_houm:1});f.add(14,5,4);f.add(39,21,9,{api_houm:-2});
  assert.deepEqual(f.read(),{shelling:-1,torpedo:9,fit:0});
});

test('empty slots, omitted master zeros and known zero stars stay numeric',()=>{
  const f=setup(),zero={shelling:0,torpedo:0,fit:0};
  assert.deepEqual(f.read(),zero);
  f.add(27,12,0);f.add(13,5,0,{api_houm:0});
  assert.deepEqual(f.read(),zero);
  f.store.info.equips[100].api_level=4;
  assert.deepEqual(f.read(),{...zero,shelling:2});
});

test('missing gear and invalid shared stats are not silently treated as zero',()=>{
  const f=setup(),missing={shelling:null,torpedo:null,fit:null};
  const id=f.add(7,3,4,{api_name:'35.6cm連装砲',api_houm:null});
  assert.deepEqual(f.read(),{shelling:null,torpedo:null,fit:7});
  f.store.const.$equips[7].api_houm='invalid';
  assert.deepEqual(f.read(),{shelling:null,torpedo:null,fit:7});
  delete f.store.const.$equips[7];assert.deepEqual(f.read(),missing);
  delete f.store.info.equips[id];assert.deepEqual(f.read(),missing);
  assert.deepEqual(projectedHull(f.store,f.entry).accuracy,missing);
});

test('unknown improvement, secondary icon or blue metadata affects only dependent fields',()=>{
  const f=setup(),id=f.add(10,4,4,{api_houm:2},16);
  delete f.store.info.equips[id].api_level;
  assert.deepEqual(f.read(),{shelling:null,torpedo:2,fit:0});
  f.store.info.equips[id].api_level=4;f.store.const.$equips[10].api_type.pop();
  assert.deepEqual(f.read(),{shelling:null,torpedo:2,fit:0});
  f.entry.slots=[];f.add(13,5,null,{api_houm:2});
  assert.equal(f.read().torpedo,null);
  f.entry.slots=[];f.add(12,4,0,{api_houm:2});delete f.master.api_ctype;
  assert.deepEqual(f.read(),{shelling:null,torpedo:2,fit:0});
});

test('unrelated unknown blue stats do not hide accuracy; reuse lasts only for the search snapshot',()=>{
  const f=setup();delete f.master.api_ctype;
  const id=f.add(5,2,1,{api_name:'15.5cm三連装砲',api_houm:1});
  withEquipmentIndexCache(f.store,()=>{
    const result=projectedHull(f.store,f.entry).accuracy;
    assert.deepEqual(result,{shelling:2,torpedo:1,fit:0});
    assert.equal(f.read(),result);
  });
  f.store.info.equips[id].api_level=9;
  assert.equal(f.read().shelling,4);
});
