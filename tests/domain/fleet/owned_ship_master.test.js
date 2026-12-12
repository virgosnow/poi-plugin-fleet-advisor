'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../../helpers/workbench_fixture');
const {ownedShipMaster}=require('../../../src/domain/fleet/owned_ship_master');
const {withEquipmentIndexCache}=require('../../../src/domain/fleet/equipment_planner');
const {projectShip,airPower}=require('../../../src/domain/fleet/fleet_metrics');
const {context}=require('../../../src/recommendation/context');
const {needsSupply}=require('../../../src/application/models/current_fleet_model');
const {fleetSupplyTargets}=require('../../../src/execution/fleet_supply');

test('same master, independent hangars in the recommendation roster and combat projection',()=>{
  const store=fixture(),stock=store.const.$ships[1];
  Object.assign(stock,{api_stype:18,api_slot_num:4,api_maxeq:[30,24,24,8,0]});
  Object.assign(store.info.ships[1],{api_slot:[-1,-1,-1,-1],api_onslot:[28,24,24,10],api_onslot_max:[32,24,24,10,0]});
  Object.assign(store.info.ships[2],{api_ship_id:1,api_slot:[-1,-1,-1,-1],api_onslot:[30,24,24,8]});
  const {byId}=context(store,{area:'6-5'},1,true);
  assert.deepEqual(byId.get(1).master.api_maxeq,[32,24,24,10,0]);
  assert.strictEqual(byId.get(2).master,stock);
  assert.deepEqual(projectShip(store,1).master.api_maxeq,[32,24,24,10,0]);
  assert.deepEqual(projectShip(store,2).master.api_maxeq,[30,24,24,8,0]);
  assert.deepEqual(stock.api_maxeq,[30,24,24,8,0]);
});

test('hangar views are shared within a search and refreshed on a new live reading',()=>{
  const store=fixture(),ship=store.info.ships[1];
  store.const.$ships[1].api_maxeq=[18,12];
  ship.api_onslot_max=[19,12];
  const read=()=>ownedShipMaster(store,ship);
  withEquipmentIndexCache(store,()=>{
    const first=read();
    assert.strictEqual(read(),first);
    assert.strictEqual(projectShip(store,1).master,first);
    assert.deepEqual(first.api_maxeq,[19,12]);
  });
  ship.api_onslot_max[0]=20;
  assert.deepEqual(read().api_maxeq,[20,12]);
  assert.deepEqual(withEquipmentIndexCache(store,read).api_maxeq,[20,12]);
});

test('partial hangar data cannot shrink other slots, enable zero slots or expand padding',()=>{
  const store=fixture(),ship=store.info.ships[1],master=store.const.$ships[1];
  Object.assign(master,{api_slot_num:5,api_maxeq:[18,12,3,0,2,0]});
  ship.api_onslot_max=[20,0,1.5,1,null,3];
  assert.deepEqual(ownedShipMaster(store,ship).api_maxeq,[20,12,3,0,2,0]);
  ship.api_onslot_max=[20];
  assert.deepEqual(ownedShipMaster(store,ship).api_maxeq,[20,12,3,0,2,0]);
  ship.api_onslot_max='bad';
  assert.strictEqual(ownedShipMaster(store,ship),master);
});

test('depletion is kept for equipped aircraft, refit bounds and supply use the expanded maximum',()=>{
  const store=fixture(),ship=store.info.ships[1];
  store.const.$ships[1].api_maxeq=[24,1];
  Object.assign(ship,{api_slot:[-1,101],api_onslot:[24,1],api_onslot_max:[24,2]});
  store.info.fleets[0].api_ship[0]=1;
  store.const.$equips[1]={api_type:[0,0,6,0],api_tyku:10};
  for(const id of [101,102])store.info.equips[id]={api_id:id,api_slotitem_id:1,api_level:0,api_alv:0};
  const planes=id=>airPower(store,[projectShip(store,1,{slots:[-1,id],ex:0})]).slots[0].planes;
  assert.deepEqual(planes(101),[1,1]);
  assert.deepEqual(planes(102),[1,2]);
  assert.equal(needsSupply(store,[1]),true);
  assert.deepEqual(fleetSupplyTargets(store,1,[1]),[1]);
  ship.api_onslot[1]=2;
  assert.deepEqual(planes(102),[2,2]);
  assert.equal(needsSupply(store,[1]),false);
  assert.deepEqual(fleetSupplyTargets(store,1,[1]),[]);
});
