'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {availableEquipment,emptyLoadout,completeCombatLoadout}=require('../../src/recommendation/loadout/loadout_policy');
const {openingAirStrike,scoreRoute}=require('../../src/recommendation/scoring');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const {recommendNormalEquipment}=require('../../src/recommendation/normal');

function landingFixture(){
  const store=fixture(),ship=store.info.ships[1];
  store.const.$ships[948]={...store.const.$ships[1],api_id:948,api_name:'熊野丸改',api_stype:17,api_slot_num:3,api_maxeq:[8,8,2]};
  Object.assign(ship,{api_ship_id:948,api_slot:[-1,-1,-1],api_onslot:[8,8,2],api_slot_ex:0});
  store.const.$shipTypes[17]={api_equip_type:{7:0,13:1}};
  store.const.$equipShip[948]={api_equip_type:{7:null,13:null}};
  for(const [id,type,name,stats] of [[101,7,'彗星一二型甲',{api_baku:10}],[102,7,'彗星',{api_baku:8}],
    [201,13,'電探',{api_houm:8}],[202,13,'電探',{api_houm:6}]]){
    store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,type],...stats};
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0,api_alv:7};
  }
  return store;
}
const base={fleet:1,ships:[{id:1,slots:[-1,-1,-1],ex:0}]};
const fit=(store,profile,heldSlots=[])=>completeCombatLoadout(store,emptyLoadout(store,base,heldSlots),availableEquipment(store),
  {area:profile.area,profile,heldSlots});

test('Kumano Maru equips legal dive bombers while respecting held slots, inventory and capacity',()=>{
  const store=landingFixture(),before=JSON.stringify(store),profile=previewForMap('1-3');
  const fitted=fit(store,profile).ships[0];assert.equal(fitted.slots[0],101);
  assert(fitted.slots.includes(102),'a low-risk second slot should use a bomber');
  const held=[{id:1,slots:[201,-1,-1],ex:0,keep:{0:true}}];
  const locked=fit(store,profile,held).ships[0];assert.equal(locked.slots[0],201);assert(locked.slots.includes(101));
  assert.equal(JSON.stringify(store),before,'fitting must not change observed data');
  delete store.info.equips[102];assert(!fit(store,profile).ships[0].slots.includes(102));
  store.const.$equipShip[948].api_equip_type[7]=[];
  assert(!fit(store,profile).ships[0].slots.includes(101));
  store.const.$equipShip[948].api_equip_type[7]=null;store.const.$ships[948].api_maxeq=[0,0,0];
  assert(!fit(store,profile).ships[0].slots.includes(101));
});

test('landing-ship bombers add opening strike without carrier shelling credit',()=>{
  const store=landingFixture(),ship=store.info.ships[1];
  const row={id:1,ship,master:store.const.$ships[948],stype:17,level:ship.api_lv,fuel:10,ammo:10};
  const scheme={fleet:1,ships:[{id:1,slots:[101,-1,-1],ex:0}]};
  assert.equal(openingAirStrike(store,[row],scheme),10*Math.sqrt(8));
  const profile={area:'1-3',counts:{surface:{maximum:1},night:{maximum:0},asw:{maximum:0},air:{maximum:0}},examples:[['A','D','B','E','F','J']]};
  const scores=scoreRoute({verdict:'possibleRandom',probability:.25},profile,[row],'ignore','1-3',store,scheme);
  assert.equal(scores.landingShipStrikeProxy,10*Math.sqrt(8));assert.equal(scores.carrierStrikeProxy,0);
  const none={...row,ship:{...ship,api_onslot:[0,8,2]}};
  assert.equal(openingAirStrike(store,[none],scheme),0);
});

test('landing-ship small aircraft slots retain radar under heavy route interception',()=>{
  const store=landingFixture(),profile=previewForMap('6-5',{paths:[[...'ACGM']]});
  const fitted=fit(store,profile).ships[0];
  assert.equal(fitted.slots.filter(id=>[101,102].includes(id)).length,1);
  assert(fitted.slots.some(id=>[201,202].includes(id)));
});

test('1-3 equipment recommendation considers Kumano Maru dive bombers',()=>{
  const store=landingFixture(),result=recommendNormalEquipment(store,{area:'1-3',target:'boss',scheme:base});
  assert(result.scheme.ships[0].slots.some(id=>[101,102].includes(id)));
});
