'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {availableEquipment,emptyLoadout,completeCombatLoadout}=require('../../src/recommendation/loadout/loadout_policy');
const {openingAirStrike,scoreRoute}=require('../../src/recommendation/scoring');
const {recommendNormalEquipment,recommendNormalFleet}=require('../../src/recommendation/normal');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');

function supplyFixture(){
 const store=fixture(),ship=store.info.ships[1];
 store.const.$ships[1008]={...store.const.$ships[1],api_id:1008,api_name:'しまね丸改',api_stype:22,api_slot_num:3,api_maxeq:[12,6,4]};
 Object.assign(ship,{api_ship_id:1008,api_slot:[-1,-1,-1],api_onslot:[12,6,4],api_slot_ex:0});
 store.const.$shipTypes[22]={api_equip_type:{7:0,13:1,14:1,15:1}};
 store.const.$equipShip[1008]={api_equip_type:{7:null,13:null,14:null,15:null}};
 for(const [id,type,name,stats] of [[101,7,'彗星一二型甲',{api_baku:10}],[102,7,'彗星',{api_baku:8}],
  [201,13,'雷达',{api_houm:8}],[202,14,'声呐',{api_tais:10}],[203,15,'爆雷',{api_tais:8}]]){
  store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,type],...stats};
  store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
 }
 return store;
}
const base={fleet:1,ships:[{id:1,slots:[-1,-1,-1],ex:0}]};
function fit(store,{heldSlots=[],asw=false,area='1-2',inventory=availableEquipment(store),profile}={}){
 return completeCombatLoadout(store,emptyLoadout(store,base,heldSlots),inventory,{area,asw,heldSlots,profile});
}
test('eligible supply ships use their largest free aircraft slot for a dive bomber',()=>{
 const store=supplyFixture(),before=JSON.stringify(store),result=fit(store);
 assert.equal(result.ships[0].slots[0],101);assert.equal(JSON.stringify(store),before);
 const held=[{id:1,slots:[201,-1,-1],ex:0,keep:{0:true}}];
 const kept=fit(store,{heldSlots:held}).ships[0];assert.equal(kept.slots[0],201);assert.equal(kept.slots[1],101);
 store.const.$equipShip[1008].api_equip_type[7]=[];
 assert(!fit(store).ships[0].slots.some(id=>[101,102].includes(id)),'an ineligible supply ship must not receive a bomber');
 store.const.$equipShip[1008].api_equip_type[7]=null;
 store.const.$ships[1008].api_maxeq=[0,0,0];store.info.ships[1].api_onslot=[0,0,0];
 assert(!fit(store).ships[0].slots.some(id=>[101,102].includes(id)),'a zero-capacity slot must not receive an aircraft');
});
test('mixed ASW preserves sonar and respects the supplied equipment inventory',()=>{
 const store=supplyFixture(),mixed={targetNodes:['P'],routePaths:[{nodes:['P']}],mapPreview:{nodes:[{id:'P',kind:'battle',submarines:{maximum:1}}]},counts:{surface:{maximum:1},night:{maximum:0},asw:{maximum:0}}};
 const fitted=fit(store,{asw:true,profile:mixed}).ships[0];assert.equal(fitted.slots[0],101);assert(fitted.slots.includes(202));
 const withoutBombers=availableEquipment(store).filter(item=>![101,102].includes(item.id));
 assert(!fit(store,{inventory:withoutBombers}).ships[0].slots.some(id=>[101,102].includes(id)));
 const pure=fit(store,{area:'1-5',asw:true}).ships[0];assert(pure.slots.includes(202));assert(!pure.slots.some(id=>[101,102].includes(id)));
});
test('extra supply bombers compete with radar using the route loss and slot capacity',()=>{
 const store=supplyFixture();
 store.const.$equips[103]={...store.const.$equips[101],api_id:103,api_name:'彗星二号'};
 store.info.equips[103]={api_id:103,api_slotitem_id:103,api_level:0};
 const low=previewForMap('1-3',{paths:[[...'ADBEFJ']]});
 const high=previewForMap('6-5',{paths:[[...'ACGM']]});
 const easy=fit(store,{area:'1-3',profile:low}).ships[0];
 const dangerous=fit(store,{area:'6-5',profile:high}).ships[0];
 assert.equal(easy.slots.filter(id=>[101,102,103].includes(id)).length,3);
 assert.equal(dangerous.slots.filter(id=>[101,102,103].includes(id)).length,1);
 assert(dangerous.slots.includes(201),'a small fragile slot should retain its radar');
 const held=[{id:1,slots:[-1,201,-1],ex:0,keep:{1:true}}];
 assert.equal(fit(store,{area:'1-3',profile:low,heldSlots:held}).ships[0].slots[1],201);
 const tiny=supplyFixture();tiny.const.$ships[1008].api_maxeq=[12,1,1];tiny.info.ships[1].api_onslot=[12,1,1];
 assert(fit(tiny,{area:'1-3',profile:low}).ships[0].slots.includes(201),'one-plane slots should not displace a useful radar');
 const withoutBombers=availableEquipment(store).filter(item=>![102,103].includes(item.id));
 assert.equal(fit(store,{area:'1-3',profile:low,inventory:withoutBombers}).ships[0].slots.filter(id=>[101,102,103].includes(id)).length,1);
});
test('1-3 equipment recommendation uses extra aircraft on the low-risk route',()=>{
 const store=supplyFixture();store.const.$equips[103]={...store.const.$equips[101],api_id:103};
 store.info.equips[103]={api_id:103,api_slotitem_id:103,api_level:0};
 const result=recommendNormalEquipment(store,{area:'1-3',target:'boss',scheme:base});
 assert(result.scheme.ships[0].slots.filter(id=>[101,102,103].includes(id)).length>=2);
});
test('1-3 B211 fleet completion considers extra bombers for the required supply ship',()=>{
 const store=supplyFixture();store.const.$ships[2].api_stype=17;
 for(const id of [3,4])store.const.$ships[id].api_stype=1;
 for(const id of [5,6])store.const.$ships[id].api_stype=2;
 for(const type of [1,2,17])store.const.$shipTypes[type]={api_equip_type:{13:1,14:1,15:1}};
 store.const.$equips[103]={...store.const.$equips[101],api_id:103};store.info.equips[103]={api_id:103,api_slotitem_id:103,api_level:0};
 const result=recommendNormalFleet(store,{area:'1-3',target:'boss',fleet:1,questCodes:['B211'],fixedShipIds:[1,2,3,4,5,6],excludedShipIds:[7,8]});
 const row=result.recommendations[0];assert(row,result.reason);
 assert(row.scheme.ships.find(ship=>ship.id===1).slots.filter(id=>[101,102,103].includes(id)).length>=2);
});
test('supply-ship dive bombers contribute to opening aviation score, not carrier-only credit',()=>{
 const store=supplyFixture(),ship=store.info.ships[1],row={id:1,ship,master:store.const.$ships[1008],stype:22,level:ship.api_lv,fuel:10,ammo:10},scheme={fleet:1,ships:[{id:1,slots:[101,-1,-1],ex:0}]};
 assert.equal(openingAirStrike(store,[row],scheme),10*Math.sqrt(12));
 const noPlanes={...ship,api_onslot:[0,6,4]};assert.equal(openingAirStrike(store,[{...row,ship:noPlanes}],scheme),0);
 const profile={area:'1-2',counts:{surface:{maximum:1},night:{maximum:0},asw:{maximum:0},air:{maximum:0}},examples:[['A','B']]};
 const scores=scoreRoute({verdict:'possibleRandom',probability:.6},profile,[row],'ignore','1-2',store,scheme);
 assert.equal(scores.supplyCarrierStrikeProxy,10*Math.sqrt(12));assert.equal(scores.openingAirStrikeProxy,scores.supplyCarrierStrikeProxy);assert.equal(scores.carrierStrikeProxy,0);
});
test('1-2 equipment recommendation retains a legal bomber on the supply ship',()=>{
 const store=supplyFixture(),result=recommendNormalEquipment(store,{area:'1-2',target:'boss',scheme:base});
 assert(result.scheme.ships[0].slots.some(id=>[101,102].includes(id)));
});
test('1-2 B211 quest completion equips the selected supply ship with a bomber',()=>{
 const store=supplyFixture();store.const.$ships[2].api_stype=17;
 for(const id of [3,4])store.const.$ships[id].api_stype=1;
 store.const.$shipTypes[17]={api_equip_type:{13:1}};store.const.$shipTypes[1]={api_equip_type:{13:1,14:1,15:1}};
 const result=recommendNormalFleet(store,{area:'1-2',target:'boss',fleet:1,questCodes:['B211'],fixedShipIds:[1,2,3,4],excludedShipIds:[5,6,7,8]});
 const row=result.recommendations[0];assert(row,result.reason);
 assert(row.scheme.ships.find(ship=>ship.id===1).slots.some(id=>[101,102].includes(id)));
 assert(row.scores.supplyCarrierStrikeProxy>0);assert(row.scores.openingAirStrikeProxy>0);
});
