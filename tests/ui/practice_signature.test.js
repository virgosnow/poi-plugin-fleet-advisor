'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {practiceDataKey}=require('../../src/ui/practice/practice_signature');
test('live secretary equipment and locks refresh the practice quest even outside the draft',()=>{
  const store=fixture(),key=()=>practiceDataKey(store,[{id:2,slots:[-1,-1]}],2);
  store.info.fleets[0].api_ship=[1];
  store.info.equips[100]={api_slotitem_id:42,api_locked:1};
  const before=key();store.info.ships[1].api_slot[1]=100;assert.notEqual(key(),before);
  const locked=key();store.info.equips[100].api_locked=0;assert.notEqual(key(),locked);
});
test('practice signatures detect in-place draft, opponent and template changes',()=>{
  const store=fixture(),entry={id:1,slots:[100,-1],ex:-1};
  store.info.equips[100]={api_slotitem_id:22,api_level:0};
  store.const.$equips[22]={api_id:22,api_type:[0,0,6,6],api_tyku:3};
  store.practiceState={known:true,revision:1,opponents:[{id:1,ships:[{masterId:2,level:50}]}]};
  const key=()=>practiceDataKey(store,[entry],1),original=key();
  store.info.ships[1].api_nowhp--;assert.notEqual(key(),original);
  const health=key();store.info.equips[100].api_level++;assert.notEqual(key(),health);
  const equipment=key();store.const.$equips[22].api_tyku++;assert.notEqual(key(),equipment);
  const template=key();store.const.$ships[2].api_souk=[1,2];assert.notEqual(key(),template);
  const enemy=key();store.practiceState.opponents[0].ships[0].level++;assert.notEqual(key(),enemy);
});
test('open picker signatures track in-place changes to inventory and other ships',()=>{
  const store=fixture(),entry={id:1,slots:[-1,-1],ex:-1};
  const key=()=>practiceDataKey(store,[entry],1,{picker:true}),before=key();
  store.info.ships[2].api_locked=0;assert.notEqual(key(),before);
  const roster=key();store.info.equips[500]={api_slotitem_id:22,api_level:0};assert.notEqual(key(),roster);
  const inventory=key();store.info.ships[2].api_exp=[12345,100,0];assert.notEqual(key(),inventory);
  const exp=key();store.info.ships[2].api_exp[0]++;assert.notEqual(key(),exp);
  const afterExp=key();store.const.$ships[2].api_afterlv=60;assert.notEqual(key(),afterExp);
});
test('closed practice pickers ignore unrelated inventory and resource changes',()=>{
  const store=fixture(),entry={id:1,slots:[-1,-1],ex:-1};
  const key=()=>practiceDataKey(store,[entry],1),before=key();
  store.info.resources=[1,2,3,4];store.info.ships={...store.info.ships,2:{...store.info.ships[2],api_lv:90}};
  store.info.equips={...store.info.equips,500:{api_slotitem_id:22}};
  assert.equal(key(),before);
});
