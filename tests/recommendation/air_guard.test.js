'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {airGuardFits}=require('../../src/recommendation/loadout/air_guard');
const {antiAirScore}=require('../../src/recommendation/loadout/combat_value');

function fixture(){
  const store={info:{ships:{},equips:{}},const:{$ships:{},$equips:{},$equipShip:{}}};
  const inventory=[];
  for(const [id,type,icon,aa] of [[11,1,16,10],[12,1,16,9],[13,12,11,5],[14,33,27,0],[15,14,18,0]]){
    const master=store.const.$equips[id]={api_id:id,api_type:[0,0,type,icon],api_name:'gear'+id,api_tyku:aa};
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
    inventory.push({id,master});
  }
  const roster=[1,2,3].map(id=>{
    const count=id===2?4:3;
    const master=store.const.$ships[id]={api_id:id,api_name:'guard'+id,api_stype:2,api_ctype:id===2?54:999,api_slot_num:count};
    const ship=store.info.ships[id]={api_ship_id:id,api_slot:Array(count).fill(-1),api_slot_ex:0};
    store.const.$equipShip[id]={api_equip_type:{1:null,12:null,33:null,14:null}};
    return {id,master,ship,level:90,stype:2,available:true};
  });
  const ctx={roster,byId:new Map(roster.map(h=>[h.id,h]))};
  const profile={counts:{air:{maximum:1},asw:{maximum:1}}};
  const fit=scheme=>({scheme,profile,scores:{airRankingTier:1,antiAirDefense:antiAirScore(store,scheme,profile)}});
  const base=fit({fleet:1,ships:[{id:1,slots:[11,12,13],ex:-1},{id:3,slots:[-1,-1,-1],ex:-1}]});
  return {base,inventory,roster,run:opts=>airGuardFits(store,base,{ctx,inventory,fit,...opts})};
}
test('a stronger defender keeps the finishers and only fills its new slot with unused stock',()=>{
  const {base,run}=fixture(),before=structuredClone(base);
  const trials=run();
  assert.deepEqual(trials.map(t=>t.name),['guard-flare','guard-sonar']);
  assert.deepEqual(trials.map(t=>t.row.scheme.ships[0].slots),[[11,12,13,14],[11,12,13,15]]);
  for(const {row} of trials){
    assert.equal(row.scheme.ships[0].id,2);
    assert.equal(row.scheme.ships[1],base.scheme.ships[1]);
    assert.ok(row.scores.antiAirDefense.value>base.scores.antiAirDefense.value);
  }
  assert.deepEqual(base,before);
});
test('a guard cannot bypass availability, borrowing, occupied slots or route checks',()=>{
  const {base,inventory,roster,run}=fixture();
  assert.deepEqual(run({fit:()=>null}),[]);
  base.scheme.ships[1].slots[0]=14;
  assert.deepEqual(run().map(x=>x.name),['guard-sonar']);
  inventory[0].sourceShipId=1;
  assert.deepEqual(run({automaticFilters:{borrowIdleShips:false}}),[]);
  roster[1].available=false;
  assert.deepEqual(run(),[]);
});
