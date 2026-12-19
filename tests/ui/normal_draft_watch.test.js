'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {normalSnapshotKeys,normalDraftWatchKey,normalForecastKey}=require('../../src/ui/workbench/state_signature');
const fixture=require('../helpers/workbench_fixture');

test('normal searches distinguish battle bookkeeping from roster, stage and aircraft availability changes',()=>{
  const store=fixture(),{info}=store;
  info.basic.api_member_id=1;
  info.maps={45:{api_defeat_count:1},65:{api_defeat_count:1}};
  info.airbase=[{api_area_id:6,api_rid:1,api_plane_info:[{api_squadron_id:1,api_slotid:101,api_state:1,api_count:18}]}];
  store.airbaseSync={complete:true,relocationsComplete:true};
  const key=(area='4-5')=>normalSnapshotKeys(store,area);
  const original=key(),withBases=key('6-5');
  store.airbaseSync.complete=false;
  assert.notEqual(key('6-5').inputs,withBases.inputs);
  assert.equal(key().inputs,original.inputs);
  info.basic.api_experience=50;info.maps[65].api_defeat_count++;
  info.airbase[0].api_plane_info[0].api_count--;
  store.expeditionProgress={period:'2026-12'};
  assert.equal(key().inputs,original.inputs);
  assert.notEqual(key().full,original.full);
  for(const change of [
    s=>s.info.basic.api_member_id++,s=>s.info.basic.api_level++,s=>s.info.maps[45].api_defeat_count++,
    s=>s.info.ships[1].api_cond--,s=>s.info.ships[1].api_lv++,s=>s.info.ships[1].api_slot[0]=101,
    s=>s.info.equips[101]={api_id:101,api_level:1},s=>s.info.fleets[1].api_mission[0]=1,
    s=>s.info.airbase[0].api_plane_info[0].api_slotid=102,s=>s.info.airbaseRelocations=[{itemId:102}],
    s=>s.airbaseSync.relocationsComplete=false
  ]){
    const next=structuredClone(store);change(next);
    assert.notEqual(normalSnapshotKeys(next,'4-5').inputs,original.inputs,String(change));
  }
});

for(const signature of [normalDraftWatchKey,normalForecastKey])test(`${signature.name} ignores unrelated modernization but tracks ships, equipment and ownership`,()=>{
  const store=fixture(),slots=[{id:1,slots:[101,-1],ex:-1}],settings={area:'3-5',fleet:1,missionId:1};
  store.info.equips[101]={api_id:101,api_slotitem_id:501,api_level:0};
  store.const.$equips[501]={api_id:501,api_type:[0,0,1,1]};
  const key=()=>signature(store,slots,settings);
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

test('a displayed forecast ignores port bookkeeping but watches enemy phase, jet steel and special attack inventory',()=>{
  const store=fixture(),slots=[{id:1,slots:[101,-1],ex:-1}],settings={area:'6-5',fleet:1};
  store.info.equips[101]={api_id:101,api_slotitem_id:199};store.const.$equips[199]={api_type:[0,0,57,57]};
  store.info.resources=[100,100,100,100];store.info.maps={65:{api_gauge_type:1,api_required_defeat_count:6,api_defeat_count:3}};
  const key=()=>normalForecastKey(store,slots,settings),initial=key(),full=normalDraftWatchKey(store,slots,settings);
  store.info.resources[0]--;store.info.fleets[0].api_name='renamed';store.info.fleets[1].api_ship=[7];
  store.info.repairs=[{api_ship_id:8}];store.info.useitems={68:{api_count:1}};store.info.maps[65].api_defeat_count++;
  assert.notEqual(normalDraftWatchKey(store,slots,settings),full);assert.equal(key(),initial);
  for(const change of [()=>store.info.maps[65].api_defeat_count++,()=>store.info.resources[2]--,
    ()=>store.info.useitems[95]={api_count:1},()=>store.info.repairs.push({api_ship_id:1}),()=>store.info.basic.api_member_id=2]){
    const before=key();change();assert.notEqual(key(),before,change.toString());
  }
});

test('normal forecast keys follow combat morale brackets while port supplies, locks and XP stay live',()=>{
  const store=fixture(),slots=[{id:1,slots:[101,-1],ex:-1}],ship=store.info.ships[1];
  store.info.equips[101]={api_id:101,api_slotitem_id:501};
  const key=()=>normalForecastKey(store,slots,{area:'3-4',fleet:1});
  const before=key();
  Object.assign(ship,{api_cond:40,api_fuel:1,api_bull:0,api_exp:[1200,30],api_locked:0});
  store.info.equips[101].api_locked=1;store.info.fleets[0].api_ship=[7,8];
  assert.equal(key(),before);
  const bands=[[0,19],[20,29],[30,49],[50,52],[53,100]].map(([low,high])=>{
    ship.api_cond=low;const first=key();ship.api_cond=high;assert.equal(key(),first);return first;
  });
  assert.equal(new Set(bands).size,bands.length);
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
