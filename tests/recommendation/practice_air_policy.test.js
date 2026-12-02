'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {recommendPractice}=require('../../src/recommendation/practice');
const policy=require('../../src/recommendation/practice_air_policy');
const enemyLoadout=require('../../src/domain/combat/practice_enemy_loadout');
const enemyAir=require('../../src/domain/combat/practice_enemy_air');

function setup(type=22){
  const s=fixture(),ship=s.info.ships[1],master=s.const.$ships[1];
  Object.assign(master,{api_stype:type,api_slot_num:4,api_maxeq:[20,15,10,5],api_ctype:1,api_aftershipid:'0'});
  Object.assign(ship,{api_slot:[-1,-1,-1,-1],api_onslot:[20,15,10,5]});
  s.const.$shipTypes[type]={api_equip_type:Object.fromEntries([2,6,7,8,10,11,12,25,26,41,57,58,91].map(x=>[x,1]))};
  for(const [id,t,stats] of [[101,2,{api_houg:10}],[102,10,{api_saku:6}],[103,12,{api_saku:5}],[104,6,{api_tyku:10}],
    [105,7,{api_baku:12}],[106,8,{api_raig:12}],[107,11,{api_baku:10}],[108,25,{api_tais:10}],
    [109,26,{api_tais:10}],[110,41,{api_tais:10}],[111,57,{api_baku:10}],[112,58,{api_raig:10}],[113,91,{api_baku:10}]]){
    s.const.$equips[id]={api_id:id,api_name:`装备${id}`,api_type:[0,0,t,t],...stats};
    for(let n=0;n<4;n++)s.info.equips[id*10+n]={api_id:id*10+n,api_slotitem_id:id,api_level:0,api_alv:7};
  }
  return s;
}
const held=(slots,keep={})=>({id:1,pin:true,slots,ex:0,keep});
const args=slot=>({fleet:1,slots:[slot],capacity:1,trainingShipIds:[],equipmentOnly:true});
test('practice filters every attack-aircraft category but preserves recon and fighters',()=>{
  const s=setup(),{availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
  const types=policy.usableEquipment(availableEquipment(s)).map(i=>i.master.api_type[2]);
  for(const type of [7,8,11,25,26,41,57,58,91])assert(!types.includes(type),`type ${type}`);
  assert(types.includes(6));assert(types.includes(10));
  for(const type of [7,8,11,25,26,41,57,58,91]){
    const only=setup(type===7||type===8?11:22);
    const result=recommendPractice(only,args(held([-1,-1,-1,-1]))).scheme.ships[0];
    assert(!result.slots.some(id=>[7,8,11,25,26,41,57,58,91].includes(only.const.$equips[only.info.equips[id]?.api_slotitem_id]?.api_type?.[2])));
  }
  const pinned=held([1050,-1,-1,-1],{0:true});
  assert.equal(recommendPractice(s,args(pinned)).scheme.ships[0].slots[0],1050);
});
test('unattainable reference air superiority stops automatic day spotting; unknown and reachable do not',()=>{
  const s=setup(9),original=[enemyLoadout.generate,enemyAir.estimate];
  s.const.$ships[200]={api_id:200,api_name:'对手',api_stype:11,api_souk:[20,40]};
  const opponent={ships:[{masterId:200}]};
  try{
    enemyLoadout.generate=()=>({status:'estimated',ships:[]});
    let min=10000;
    enemyAir.estimate=()=>({status:'estimated',enemyAirPower:{min},ownAirPower:{max:0}});
    const run=()=>recommendPractice(s,{...args(held([-1,-1,-1,-1])),opponent}).scheme.ships[0];
    const hasRecon=entry=>entry.slots.some(id=>s.const.$equips[s.info.equips[id]?.api_slotitem_id]?.api_type?.[2]===10);
    assert.equal(hasRecon(run()),false);
    min=1;assert.equal(hasRecon(run()),true);
    enemyAir.estimate=()=>({status:'unknown'});assert.equal(hasRecon(run()),true);
    min=10000;enemyAir.estimate=()=>({status:'estimated',enemyAirPower:{min},ownAirPower:{max:0}});
    assert.equal(recommendPractice(s,{...args(held([1020,-1,-1,-1],{0:true})),opponent}).scheme.ships[0].slots[0],1020);
  }finally{[enemyLoadout.generate,enemyAir.estimate]=original;}
});
