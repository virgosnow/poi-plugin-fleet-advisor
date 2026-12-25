'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
const {upgradeAircraft}=require('../../src/recommendation/loadout/aircraft_upgrades');
const {airLoadout}=require('../../src/recommendation/loadout/air_fitting');
const victory=require('../../src/recommendation/boss_victory');
const {recommendNormalFleet}=require('../../src/recommendation');

function fixture(){
  const store=require('../helpers/workbench_fixture')();
  store.const.$shipTypes[11]={api_equip_type:{6:1,8:1}};
  for(const [id,caps] of [[1,[21,21,14,6]],[2,[32,24,24,10]]]){
    Object.assign(store.const.$ships[id],{api_stype:11,api_slot_num:4,api_maxeq:caps,api_ctype:1,api_aftershipid:0});
    Object.assign(store.info.ships[id],{api_slot:[-1,-1,-1,-1],api_onslot:caps.slice(),api_sakuteki:[400,400]});
  }
  for(const id of [3,4])store.const.$ships[id].api_stype=5;
  for(const [id,kind,stats] of [[22,13,{api_tyku:10}],[547,20,{api_tyku:16,api_saku:1,api_houm:1,api_houk:1}],
    [53,13,{api_tyku:12}],[21,12,{api_tyku:6}],[52,13,{api_tyku:10}]]){
    store.const.$equips[id]={api_id:id,api_type:[3,5,6,6,kind],api_name:'F'+id,...stats};
  }
  store.const.$equips[17]={api_id:17,api_name:'流星改',api_type:[3,5,8,8,1],api_raig:13};
  for(const [i,id] of [17,53,53,22,17,547,53,53,17].entries())
    store.info.equips[101+i]={api_id:101+i,api_slotitem_id:id,api_level:0,api_alv:7};
  const search={fleet:1,ships:[{id:1,slots:[101,102,103,104],ex:-1},{id:2,slots:[105,106,107,108],ex:-1}]};
  store.info.ships[2].api_slot=[105,109,-1,-1];
  const released=structuredClone(search);released.ships[1].slots[1]=109;
  return {store,search,released};
}

test('a Boss single-slot strike refit frees a day fighter for a different carrier before simulation',()=>{
  const {store,search,released}=fixture(),before=structuredClone({store,search});
  const stock=availableEquipment(store);
  const fits=[...victory.fleetFits(store,{fleet:1},stock,{}, {scheme:search},[],()=>true)];
  const fit=fits.find(f=>f.name==='search-single-slot'&&f.scheme.ships[1].slots[1]===109);
  assert.deepEqual(fit.scheme,released);
  const held=[{id:1,keep:{1:true,2:true}},{id:2,keep:{2:true,3:true}}];
  for(const proposal of [upgradeAircraft(store,fit.scheme,stock,held),
    airLoadout(store,fit.scheme,stock,1,null,'superiority',held)]){
    assert.deepEqual(proposal.ships[0].slots,[101,102,103,106]);
    assert.deepEqual(proposal.ships[1].slots,[105,109,107,108]);
    assert.equal(new Set(proposal.ships.flatMap(s=>s.slots)).size,8);
  }
  assert.equal(upgradeAircraft(store,search,stock,held),null);
  assert.deepEqual({store,search},before);
});

test('7-2 task passes the reallocated fighter and recomputed air to the Boss comparison',t=>{
  const {store,released}=fixture(),ids=[1,2,3,4,5,6];
  for(const id of ids)store.info.ships[id].api_sakuteki=[400,400];
  store.const.$ships[1].api_stype=7;store.const.$shipTypes[7]=store.const.$shipTypes[11];
  store.const.$ships[3].api_stype=9;
  const fleet={fleet:1,ships:[...released.ships,...ids.slice(2).map(id=>({id,slots:[-1,-1],ex:-1}))]};
  const heldSlots=released.ships.map(s=>({...s,keep:s.id===1?{1:true,2:true}:{2:true,3:true}}));
  let measured;
  t.mock.method(victory,'fleetFits',function*(){yield {name:'search-single-slot',scheme:fleet};});
  t.mock.method(victory,'choosePlanSteps',function*(_store,_option,finalists){
    measured=finalists.find(f=>f.name==='search-single-slot')?.row;
    return measured||finalists[0].row;
  });
  recommendNormalFleet(store,{area:'7-2',phase:'gauge2',routeKey:'guide:7-2-06',questCodes:['Bq8'],fixedShipIds:ids,heldSlots});
  assert(measured);
  assert.deepEqual(measured.scheme.ships[0].slots,[101,102,103,106]);
  assert.deepEqual(measured.scheme.ships[1].slots,[105,109,107,108]);
  assert.equal(measured.route.airControl.fleetAirPower.slots.find(s=>s.itemId===106).min,64);
});

test('released copies obey holds, fleet borrowing, expansion occupancy, proficiency and actual blue bonuses',()=>{
  const {store,released}=fixture();
  const held=[{id:1,keep:{1:true,2:true}},{id:2,keep:{2:true,3:true}}];
  const fit=(locks=held,stock=availableEquipment(store))=>upgradeAircraft(store,released,stock,locks);
  assert.equal(fit([{id:1,keep:{1:true,2:true,3:true}},held[1]]),null);
  store.info.ships[3].api_slot[0]=106;store.info.fleets[0].api_ship[0]=3;
  const restricted=equipmentForFleet(availableEquipment(store),released.ships,{borrowFleetShips:false});
  assert.equal(fit(held,restricted),null);
  assert(fit());
  released.ships[1].ex=106;assert.equal(fit(),null);released.ships[1].ex=-1;
  store.info.equips[106].api_alv=6;assert.equal(fit(),null);store.info.equips[106].api_alv=7;
  store.const.$equips[547].api_type[3]=45;assert.equal(fit(),null);store.const.$equips[547].api_type[3]=6;
  store.info.equips[104].api_slotitem_id=52;
  store.const.$ships[156]={...store.const.$ships[1],api_id:156};store.info.ships[1].api_ship_id=156;
  assert.equal(fit(),null,'do not discard the ship-specific firepower bonus');
  store.info.ships[1].api_ship_id=1;assert(fit(),'a bonus on another ship does not block this upgrade');
});

test('allocate by actual gain, then reuse the displaced copy even on an earlier deck',()=>{
  const {store,released}=fixture();
  const fit=upgradeAircraft(store,released,availableEquipment(store),
    [{id:1,keep:{1:true,2:true}},{id:2,keep:{3:true}}]);
  assert.equal(fit.ships[1].slots[2],106);
  assert.equal(fit.ships[0].slots[3],107);
  assert.equal(upgradeAircraft(store,fit,availableEquipment(store)),null);
});

test('an unlocked 21-plane deck takes the released fighter and passes its old fighter to the 6-plane deck',()=>{
  const {store,released}=fixture();
  // The other three fighters have auxiliary stats a replacement would lose.
  for(const id of [103,107,108])store.info.equips[id].api_slotitem_id=159;
  store.const.$equips[159]={api_id:159,api_type:[3,5,6,6,37],api_tyku:10,api_houg:2,api_houk:2};
  const stock=availableEquipment(store);
  const upgraded=upgradeAircraft(store,released,stock);
  assert.deepEqual(upgraded.ships[0].slots,[101,106,103,102]);
  assert.deepEqual(upgraded.ships[1],released.ships[1]);
  assert.deepEqual(airLoadout(store,released,stock,1,null,'superiority').ships,upgraded.ships);
  assert.equal(upgradeAircraft(store,upgraded,stock),null);
});
