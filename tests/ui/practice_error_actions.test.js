'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {entry}=require('../../src/application/draft_fleet');
const {pinShip}=require('../../src/ui/practice/practice_error_actions');

test('pinning a diagnosed ship preserves existing entries and validates positions',()=>{
 const store=fixture(),ship={id:2,masterId:2,name:'测试舰2',fleet:2};
 const held={...entry(store,1),pin:true,keep:{0:true},slots:[101,-1]};
 const slots=[held,null,null,null,null,null],before=JSON.stringify(store);
 const result=pinShip(store,slots,ship);
 assert.equal(result.status,'ok');assert.equal(result.slots[0],held);
 assert.equal(result.slots[1].id,2);assert.equal(result.slots[1].pin,true);
 assert.equal(slots[1],null);assert.equal(JSON.stringify(store),before);
 assert.equal(pinShip(store,Array(6).fill(held),ship).status,'full');
 assert.equal(pinShip(store,slots,{...ship,positions:[1]}).status,'position');
 assert.equal(pinShip(store,slots,ship,[1,3,4,5,6,7,8]).status,'pool');
 assert.equal(pinShip(store,slots,{...ship,masterId:99}).status,'stale');
});
test('pinning refuses same-family duplicates, expeditions and repairs',()=>{
 const store=fixture(),ship={id:2,masterId:2},slots=[entry(store,1),null,null,null,null,null];
 store.const.$ships[2].api_yomi=store.const.$ships[1].api_yomi='あやなみ';
 assert.equal(pinShip(store,slots,ship).status,'family');
 store.const.$ships[2].api_yomi='しきなみ';store.info.fleets[1].api_ship=[2];store.info.fleets[1].api_mission=[1,3];
 assert.equal(pinShip(store,slots,ship).status,'expedition');
 store.info.fleets[1].api_mission=[0,0];store.info.repairs=[{api_ship_id:2}];
 assert.equal(pinShip(store,slots,ship).status,'repairing');
});
