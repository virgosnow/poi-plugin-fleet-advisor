'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {supportFits}=require('../../src/recommendation/loadout/armor_support');
function make(){
  const store=fixture(),stock=[];
  function gear(id,type,stats={}){
    const master=store.const.$equips[id]={api_id:id,api_type:[0,0,type,type],api_name:'item'+id,...stats};
    store.info.equips[id]={api_slotitem_id:id,api_level:0,api_alv:7};
    stock.push({id,master});return id;
  }
  const ships=[];
  for(const [i,stype] of [9,9,3,2,11].entries()){
    const id=i+1;
    Object.assign(store.const.$ships[id],{api_stype:stype,api_slot_num:3,api_maxeq:stype===11?[32,20,10]:[2,2,2]});
    store.const.$shipTypes[stype]={api_equip_type:{5:1,6:1,7:1,8:1,10:1,12:1,19:1,33:1}};
    store.info.ships[id].api_slot=[-1,-1,-1];
    ships.push({id,slots:(i<2?[3,19,10]:i===2?[5,5,10]:i===3?[5,5,5]:[8,8,7]).map((type,k)=>gear(100+10*i+k,type)),ex:-1});
  }
  gear(201,12,{api_saku:6});gear(202,12,{api_saku:8,api_name:'15m二重測距儀+21号電探改二'});
  gear(203,10,{api_type:[0,0,10,50],api_houm:2,api_saku:5});
  gear(204,33);gear(205,6,{api_tyku:14});
  const row={scheme:{ships,fleet:1},scores:{specialAttack:{bonus:3},airGoalTier:0}};
  return {row,stock,store,run:(heldSlots=[])=>supportFits(store,row,stock,{heldSlots,node:'Z'})};
}
test('salvo radar and night support are bounded alternatives; AP, carrier strikes and two-torpedo recipes survive',()=>{
  const {row,run}=make(),saved=structuredClone(row);
  const [first,next]=run();
  assert.deepEqual(row,saved);
  assert.deepEqual(first.scheme.ships.slice(0,2).map(h=>h.slots[2]),[202,201]);
  assert.equal(next.scheme.ships[2].slots[2],203);
  assert.equal(next.scheme.ships[3].slots.filter(id=>id===204).length,1);
  assert.deepEqual(first.scheme.ships[4],next.scheme.ships[4]);
  const ids=next.scheme.ships.flatMap(h=>h.slots);
  assert.equal(ids.length,new Set(ids).size);
});
test('support respects per-slot holds, air superiority and inventory restrictions',()=>{
  const {row,run,stock}=make();
  const locked=run([{id:1,keep:[false,false,true]},{id:3,keep:[false,false,true]}]);
  assert.ok(locked.every(c=>c.scheme.ships[0].slots[2]===102&&c.scheme.ships[2].slots[2]===122));
  row.scores.airGoalTier=3;
  assert.ok(run().every(c=>c.name!=='salvo-radar'));
  stock.length=0;
  assert.deepEqual(run(),[]);
});
