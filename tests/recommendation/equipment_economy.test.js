'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {variants}=require('../../src/recommendation/loadout/equipment_economy');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
function example(){
 const store=fixture();store.const.$shipTypes[2]={api_equip_type:{1:1}};
 store.const.$equips[500]={api_id:500,api_name:'稀有炮',api_type:[0,0,1,1],api_rare:8,api_houg:12};
 store.const.$equips[501]={api_id:501,api_name:'普通炮',api_type:[0,0,1,1],api_rare:1,api_houg:7};
 for(const [id,master] of [[5000,500],[5010,501],[5011,501],[5012,501],[5013,501]])store.info.equips[id]={api_slotitem_id:master,api_level:0};
 const scheme={fleet:2,ships:[{id:2,slots:[5000,-1],ex:-1}]};return {store,scheme};
}
test('bounded economy variants preserve holds, stock, legality and input state',()=>{
 const {store,scheme}=example(),before=JSON.stringify({store,scheme}),inventory=availableEquipment(store);
 const options=variants(store,scheme,inventory);assert(options.length>0&&options.length<=6);
 assert(options.some(option=>option.scheme.ships[0].slots.every(id=>id>=5010&&id<=5013)));
 assert(options.every(option=>new Set(option.scheme.ships[0].slots.filter(id=>id>0)).size===option.scheme.ships[0].slots.filter(id=>id>0).length));
 assert.deepEqual(variants(store,scheme,inventory,[{id:2,keep:{0:true}}]),[]);
 assert(variants(store,scheme,inventory,[{id:2,keep:{1:true}}]).every(option=>option.scheme.ships[0].slots[1]===-1));
 assert.equal(JSON.stringify({store,scheme}),before);
});
test('economy never borrows forbidden, away or airbase equipment',()=>{
 const {store,scheme}=example();
 store.info.ships[3].api_slot=[5010,5011];store.info.fleets[2].api_ship=[3];store.info.fleets[2].api_mission=[1,3];
 store.info.ships[4].api_slot=[5012,-1];store.info.fleets[3].api_ship=[4];
 store.info.airbase=[{api_plane_info:[{api_slotid:5013}]}];
 const inventory=equipmentForFleet(availableEquipment(store),scheme.ships,{borrowIdleShips:true,borrowFleetShips:false});
 assert.deepEqual(variants(store,scheme,inventory),[]);
});
test('equipment rarity uses the game api_rare field even when inventory counts match',()=>{
 const {store,scheme}=example();store.info.equips[5001]={api_slotitem_id:500,api_level:0};
 delete store.info.equips[5012];delete store.info.equips[5013];
 assert(variants(store,scheme,availableEquipment(store)).length>0);
 store.const.$equips[500].api_rare=1;store.const.$equips[500].api_backs=8;
 assert.equal(variants(store,scheme,availableEquipment(store)).length,0,'ship-card api_backs is not equipment rarity');
});
