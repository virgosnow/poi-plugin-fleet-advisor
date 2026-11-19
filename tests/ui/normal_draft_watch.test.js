'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {normalDraftWatchKey}=require('../../src/ui/workbench/state_signature');
const fixture=require('../helpers/workbench_fixture');

test('normal draft ignores unrelated modernization but tracks its own ships, equipment and ownership',()=>{
  const store=fixture(),slots=[{id:1,slots:[101,-1],ex:-1}],settings={area:'3-5',fleet:1,missionId:1};
  store.info.equips[101]={api_id:101,api_slotitem_id:501,api_level:0};
  store.const.$equips[501]={api_id:501,api_type:[0,0,1,1]};
  const key=()=>normalDraftWatchKey(store,slots,settings);
  const initial=key();
  store.info.ships={...store.info.ships,2:{...store.info.ships[2],api_karyoku:[40,40]}};
  assert.equal(key(),initial,'modernizing another ship must not invalidate the draft');
  store.info.ships[1].api_karyoku=[33,40];assert.notEqual(key(),initial);
  let previous=key();store.info.equips[101].api_level=1;assert.notEqual(key(),previous);
  previous=key();store.info.ships[2].api_slot=[101,-1];assert.notEqual(key(),previous,'borrowing ownership must be observed');
  previous=key();store.info.ships[2].api_slot=[-1,101];assert.notEqual(key(),previous,'the equipment source slot must be observed');
  previous=key();store.info.fleets[1].api_ship=[1];assert.notEqual(key(),previous,'fleet assignments must be observed');
  previous=key();delete store.info.ships[1];assert.notEqual(key(),previous,'a removed draft ship must be observed');
});

test('planned land-base equipment remains part of the watched draft',()=>{
  const store=fixture(),slots=[{id:1,slots:[-1,-1],ex:-1}],settings={area:'6-5',fleet:1,missionId:1,
    landBases:[{slots:[{itemId:101}]}]};
  store.info.equips[101]={api_id:101,api_slotitem_id:501,api_level:0};
  store.const.$equips[501]={api_id:501,api_type:[0,0,6,6]};
  const first=normalDraftWatchKey(store,slots,settings);
  store.info.equips[101].api_level=1;
  assert.notEqual(normalDraftWatchKey(store,slots,settings),first);
});
