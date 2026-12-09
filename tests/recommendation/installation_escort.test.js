'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {variants}=require('../../src/recommendation/loadout/installation_escort');

test('mixed installation escort explores role assignments without consuming held or duplicate equipment',()=>{
  const store=fixture();
  store.const.$shipTypes[2]={api_equip_type:Object.fromEntries([1,5,12,14,15,24].map(id=>[id,1]))};
  for(const id of [2,3]){store.const.$ships[id].api_slot_num=3;store.info.ships[id].api_slot=[-1,-1,-1];}
  const items=[
    [101,'高角炮',1,16,10],[102,'高角炮',1,16,9],[103,'对空电探',12,12,8],
    [104,'声呐',14,14,0],[105,'大発動艇(八九式中戦車&陸戦隊)',24,24,0],[106,'投射机',15,15,0],
    [107,'备用炮',1,16,8],[108,'备用炮',1,16,7],[109,'鱼雷',5,5,0]
  ].map(([id,name,type,icon,aa])=>{
    const master={api_id:id,api_name:name,api_type:[0,0,type,icon],api_tyku:aa,api_tais:10};
    store.const.$equips[id]=master;store.info.equips[id]={api_slotitem_id:id,api_level:0};return {id,master};
  });
  const scheme={fleet:1,ships:[{id:2,slots:[101,102,103],ex:-1},{id:3,slots:[107,108,109],ex:-1}]};
  const before=JSON.stringify(scheme),holds=[{id:2,keep:{0:true}}],results=variants(store,scheme,items,holds);
  assert(results.length);
  assert(results.some(result=>result.ships[0].slots[0]===101&&result.ships[1].slots.includes(105)));
  for(const result of results){
    assert.equal(result.ships[0].slots[0],101);
    const used=result.ships.flatMap(ship=>ship.slots).filter(id=>id>0);
    assert.equal(new Set(used).size,used.length);
  }
  assert.equal(JSON.stringify(scheme),before);
});
