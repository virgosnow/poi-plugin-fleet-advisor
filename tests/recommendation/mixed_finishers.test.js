'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {projectShip}=require('../../src/domain/fleet/fleet_metrics');
const {antiAirCutins}=require('../../src/domain/combat/anti_air_cutin');
const {surfaceModes}=require('../../src/domain/combat/night_cutin');
const {mixedFinishers}=require('../../src/recommendation/loadout/mixed_finishers');
const {historicalFleet}=require('../../src/recommendation/loadout/armor_finishers');
function setup(){
  const store=fixture(),stock=[],ships=[];
  store.const.$shipTypes[2]={api_equip_type:{1:1,12:1,5:1}};
  function item(id,type,icon,aa){
    const master=store.const.$equips[id]={api_id:id,api_type:[0,0,type,icon],api_name:'装备'+id,api_saku:5,api_tyku:aa};
    store.info.equips[id]={api_slotitem_id:id,api_level:0};
    stock.push({id,master});return id;
  }
  for(const id of [2,3]){
    Object.assign(store.const.$ships[id],{api_slot_num:3,api_maxeq:[0,0,0]});
    Object.assign(store.info.ships[id],{api_slot:[-1,-1,-1],api_lucky:[id*10],api_lv:90});
    ships.push({id,slots:[1,2,3].map(n=>item(id*10+n,5,5,0)),ex:-1});
  }
  item(100,1,16,10);item(101,1,16,10);item(102,12,11,4);
  return {store,scheme:{fleet:1,ships},stock};
}
test('one escort can combine anti-air with main torpedo radar CI or a double, retaining the other finisher',()=>{
  const {store,scheme,stock}=setup(),copy=structuredClone(scheme);
  const fits=mixedFinishers(store,scheme,stock);
  assert.equal(fits.length,2);
  for(const {name,scheme:s} of fits){
    assert.equal(s.ships[1],scheme.ships[1]);
    const target=projectShip(store,2,s.ships[0]);
    assert.ok(antiAirCutins(target).length);
    assert.equal(surfaceModes(target)[0].id,name==='aaci-hybrid'?'mainTorpedoRadar':'doubleAttack');
  }
  assert.deepEqual(copy,scheme);
  store.const.$equips[102].api_saku=2;
  assert.deepEqual(mixedFinishers(store,scheme,stock).map(c=>c.name),['aaci-double']);
  store.const.$equips[102].api_saku=5;
  assert.deepEqual(mixedFinishers(store,scheme,stock,[2,3].map(id=>({id,keep:[true,true]}))),[]);
  assert.deepEqual(mixedFinishers(store,scheme,stock.slice(0,-1)),[]);
  assert.deepEqual(mixedFinishers(store,{...scheme,ships:scheme.ships.slice(0,1)},stock),[]);
});
test('only named bonus hulls challenge a comparable escort and cannot bypass restrictions',()=>{
  const {store,scheme,stock}=setup();
  store.const.$ships[4].api_name='涼波改二';
  const roster=[2,3,4].map(id=>({id,stype:2,master:store.const.$ships[id],ship:store.info.ships[id],available:true}));
  const run=arg=>historicalFleet(store,scheme,{roster,inventory:stock,area:'5-6',node:'Z',
    lockedIds:new Set(),lockedPositions:new Map(),option:{},fit:fleet=>fleet.map(s=>s.id),...arg});
  assert.ok(run({}).includes(4));
  assert.equal(run({area:'5-5'}),null);
  assert.equal(run({lockedIds:new Set([2])}),null);
  assert.equal(run({heldSlots:[{id:2,keep:[true]}]}),null);
  assert.equal(run({roster:roster.slice(0,2)}),null);
});
