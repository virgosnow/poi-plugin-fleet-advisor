'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../../helpers/workbench_fixture');
const {projectedHull}=require('../../../src/domain/combat/combat_projection');

function setup(){
  const store=fixture(),ship=store.info.ships[1],master=store.const.$ships[1];
  Object.assign(ship,{api_maxhp:30,api_nowhp:30,api_slot:[-1,101],api_onslot:[0,1]});
  Object.assign(master,{api_stype:11,api_maxeq:[4,2]});
  const gear={api_id:54,api_name:'彩雲',api_type:[0,0,9,9]};
  store.const.$equips[54]=gear;
  for(const id of [101,102])store.info.equips[id]={api_slotitem_id:54,api_level:0};
  const read=(slots=ship.api_slot,ex=-1)=>projectedHull(store,{id:1,slots,ex});
  return {ship,master,gear,read};
}

test('retained Saiun needs positive observed aircraft even when another slot changes',()=>{
  const {ship,read}=setup();
  assert.equal(read().saiun,true);
  ship.api_slot[0]=102;ship.api_onslot[1]=0;
  assert.equal(read([-1,101]).saiun,false);
  for(const count of [0,-1,null,undefined,NaN,Infinity]){
    ship.api_onslot[1]=count;
    assert.equal(read().saiun,false);
  }
  delete ship.api_onslot;
  assert.equal(read().saiun,false);
});

test('a replaced or moved Saiun uses the proposed slot capacity, not the old aircraft count',()=>{
  const {ship,master,read}=setup();
  ship.api_onslot=[0,0];ship.api_onslot_max=[6,3];
  assert.equal(read([-1,102]).saiun,true);
  assert.equal(read([101,-1]).saiun,true);
  ship.api_onslot[0]=4;
  for(const count of [0,-1,null,undefined,NaN,Infinity]){
    master.api_maxeq[0]=count;
    assert.equal(read([101,-1]).saiun,false);
  }
  delete master.api_maxeq;
  assert.equal(read([101,-1]).saiun,false);
});

test('Saiun counts only in proposed normal slots, not removed, expansion or extra slots',()=>{
  const {ship,master,read}=setup();
  assert.equal(read([-1,-1]).saiun,false);
  assert.equal(read([-1,-1],101).saiun,false);
  master.api_maxeq.push(3);ship.api_onslot.push(3);
  assert.equal(read([-1,-1,101]).saiun,false);
  assert.equal(read([102,101]).saiun,true);
});

test('only functional type 9 Saiun variants qualify',()=>{
  const {gear,read}=setup();
  for(const name of ['彩雲','彩雲(東カロリン空)','彩雲(偵四)','彩雲（偵四）']){
    gear.api_name=name;assert.equal(read().saiun,true,name);
  }
  for(const name of ['彩雲(輸送用分解済)','二式艦上偵察機','試製彩雲',undefined]){
    gear.api_name=name;assert.equal(read().saiun,false,name);
  }
  gear.api_name='彩雲';
  for(const type of [8,10,undefined]){
    gear.api_type[2]=type;assert.equal(read().saiun,false);
  }
});

test('light cruiser day power fit stays fractional and separate from fire and accuracy',()=>{
  const {ship,master,gear,read}=setup();
  Object.assign(gear,{api_name:'15.2cm連装砲',api_type:[0,0,2,2]});
  ship.api_slot=[101,102];
  for(const stype of [3,4,21]){
    master.api_stype=stype;
    const hull=read();
    assert.equal(hull.dayFit,2*Math.sqrt(2));
    assert.equal(hull.fire,20);
    assert.equal(hull.accuracy.fit,0);
    assert.equal(read([-1,-1]).dayFit,0);
  }
});

test('night-only Italian cruiser fit and battleship accuracy fit are not day power fit',()=>{
  const {master,gear,read}=setup();
  Object.assign(master,{api_stype:5,api_name:'Zara due'});
  Object.assign(gear,{api_name:'203mm/53連装砲',api_type:[0,0,2,2]});
  assert.equal(read().dayFit,0);
  Object.assign(master,{api_stype:8,api_name:'金剛改二',api_ctype:6,api_aftershipid:'0'});
  Object.assign(gear,{api_name:'35.6cm連装砲',api_type:[0,0,3,3]});
  const hull=read();
  assert.equal(hull.accuracy.fit,7);
  assert.equal(hull.dayFit,0);
});
