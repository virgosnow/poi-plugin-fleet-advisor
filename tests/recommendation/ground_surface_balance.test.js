'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {variants}=require('../../src/recommendation/loadout/ground_surface_balance');

test('surface alternatives preserve ASW, locks, other ships, and equipment ownership',()=>{
  const store=fixture();
  store.const.$shipTypes[2]={api_equip_type:{1:1,15:1,24:1}};
  for(const id of [2,3]){store.const.$ships[id].api_slot_num=3;store.info.ships[id].api_slot=[-1,-1,-1];}
  const inventory=[[101,'WG42 (Wurfgerät 42)',24,0],[102,'WG42 (Wurfgerät 42)',24,0],
    [103,'投射机',15,0],[104,'小口径主砲',1,5],[105,'小口径主砲',1,4],
    [106,'小口径主砲',1,3]].map(([id,name,type,fire])=>{
    const master={api_id:id,api_name:name,api_type:[0,0,type,type],api_houg:fire};
    store.const.$equips[id]=master;store.info.equips[id]={api_slotitem_id:id};return {id,master};
  });
  const scheme={fleet:1,ships:[{id:2,slots:[101,102,103],ex:-1},{id:3,slots:[106,-1,-1],ex:-1}]};
  const before=JSON.stringify(scheme),results=variants(store,scheme,inventory);
  assert.deepEqual(results.map(r=>r.ships[0].slots),[[104,102,103],[104,105,103]]);
  assert(results.every(r=>r.ships[1]===scheme.ships[1]));
  assert.deepEqual(variants(store,scheme,inventory,[{id:2,keep:{0:true}}]).map(r=>r.ships[0].slots),[[101,104,103]]);
  assert.deepEqual(variants(store,scheme,inventory.slice(0,4)).map(r=>r.ships[0].slots),[[104,102,103]]);
  assert.equal(JSON.stringify(scheme),before);
});
