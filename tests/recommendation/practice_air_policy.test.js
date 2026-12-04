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
test('practice prefers radar unless the fitted fleet has superiority across the entire reference range',()=>{
  const s=setup(9),original=enemyLoadout.generate;
  s.const.$ships[200]={api_id:200,api_name:'对手',api_stype:11,api_souk:[20,40],api_slot_num:1,api_maxeq:[1]};
  const opponent={ships:[{masterId:200}]},reference={status:'estimated',ships:[{masterId:200,slots:[{slot:0,masterId:104}]}]};
  const types=entry=>entry.slots.map(id=>s.const.$equips[s.info.equips[id]?.api_slotitem_id]?.api_type?.[2]);
  const run=(slot,target=opponent)=>recommendPractice(s,{...args(slot),opponent:target}).scheme.ships[0];
  try{
    enemyLoadout.generate=()=>reference;
    const empty=held([-1,-1,-1,-1]),small=run(held([-1,-1,-1,1040],{3:true}));
    assert.deepEqual(enemyAir.estimate(s,{ships:[small]},reference).states,['parity','superiority','supremacy']);
    const noCover=run(empty);
    for(const entry of [noCover,small,run(empty,null)]){
      assert(types(entry).includes(12));assert(!types(entry).includes(10));
    }
    assert(!types(noCover).includes(6));assert.equal(small.slots[3],1040);
    const large=run(held([1040,-1,-1,-1],{0:true}));
    assert(types(large).includes(10));assert.equal(types(large).filter(type=>type===6).length,1);
    assert.deepEqual(enemyAir.estimate(s,{ships:[large]},reference).states,['superiority','supremacy']);
    enemyLoadout.generate=()=>({status:'unknown'});
    assert(!types(run(empty)).includes(10));
    assert.equal(run(held([1020,-1,-1,-1],{0:true})).slots[0],1020);
  }finally{enemyLoadout.generate=original;}
});

test('scout-only practice fits a legal fighter or removes an automatic scout',()=>{
  const s=setup(9),original=enemyLoadout.generate;
  s.const.$ships[200]={api_id:200,api_name:'对手驱逐舰',api_stype:2,api_slot_num:0,api_maxeq:[],api_souk:[20,40]};
  const opponent={ships:[{masterId:200}]},reference={status:'estimated',ships:[{masterId:200,slots:[]}]};
  const gearType=id=>s.const.$equips[s.info.equips[id]?.api_slotitem_id]?.api_type?.[2];
  const run=slot=>recommendPractice(s,{...args(slot),opponent}).scheme.ships[0];
  try{
    enemyLoadout.generate=()=>reference;
    const withFighter=run(held([-1,-1,-1,-1]));
    assert(withFighter.slots.some(id=>gearType(id)===10),'keep the scout when air superiority can be achieved');
    assert(withFighter.slots.some(id=>gearType(id)===6),'equip a fighter to start an air battle');
    const air=enemyAir.estimate(s,{fleet:1,ships:[withFighter]},reference);
    assert.deepEqual(air.states,['supremacy']);assert.equal(air.bauxite.max,0);
    const counts=s.const.$ships[1].api_maxeq;
    s.const.$ships[1].api_maxeq=[20,20,20,20];
    const costly=run(held([-1,-1,-1,-1]));
    assert(costly.slots.some(id=>gearType(id)===12));
    assert(!costly.slots.some(id=>[6,10].includes(gearType(id))));
    s.const.$ships[1].api_maxeq=counts;
    delete s.const.$shipTypes[9].api_equip_type[6];
    const withoutFighter=run(held([-1,-1,-1,-1]));
    assert(!withoutFighter.slots.some(id=>gearType(id)===10),'do not recommend a scout for an unavailable attack');
    const pinned=run(held([1020,-1,-1,-1],{0:true}));
    assert.equal(pinned.slots[0],1020,'retain a manually fixed scout');
    s.const.$ships[200].api_slot_num=1;s.const.$ships[200].api_maxeq=[1];
    reference.ships[0].slots=[{slot:0,masterId:105}];
    s.const.$equips[105].api_tyku=0;
    const enemyStrike=run(held([-1,-1,-1,-1]));
    assert(!enemyStrike.slots.some(id=>gearType(id)===10),'an enemy strike can launch but its unknown proficiency may deny superiority');
    const states=enemyAir.estimate(s,{fleet:1,ships:[enemyStrike]},reference).states;
    assert(states.includes('supremacy'));assert(!states.includes('noAirBattle'));
  }finally{enemyLoadout.generate=original;}
});
test('practice with a carrier against an unknown opponent keeps automatic fighter slots empty of aircraft',()=>{
  const s=setup(11),slot=held([-1,-1,-1,-1]);
  const run=()=>recommendPractice(s,args(slot)).scheme.ships[0].slots;
  assert(!run().some(id=>s.const.$equips[s.info.equips[id]?.api_slotitem_id]?.api_type?.[2]===6));
  slot.slots[0]=1040;slot.keep[0]=true;assert.equal(run()[0],1040);
});

test('practice keeps only the fighter cover needed for the scout on a different ship',()=>{
  const s=setup(9),original=enemyLoadout.generate;
  Object.assign(s.const.$ships[2],{api_stype:11,api_slot_num:4,api_maxeq:[5,5,5,5]});
  Object.assign(s.info.ships[2],{api_slot:[-1,-1,-1,-1],api_onslot:[5,5,5,5]});
  s.const.$shipTypes[11]={api_equip_type:{6:1,12:1}};
  s.const.$ships[200]={api_id:200,api_stype:11,api_slot_num:1,api_maxeq:[1],api_souk:[20,40]};
  s.const.$equips[120]={api_id:120,api_name:'对手舰战',api_type:[0,0,6,6],api_tyku:1};
  const reference={status:'estimated',ships:[{masterId:200,slots:[{slot:0,masterId:120}]}]};
  const carrier={...held([-1,-1,-1,-1]),id:2};
  try{
    enemyLoadout.generate=()=>reference;
    for(const equipmentOnly of [true,false]){
      const {scheme}=recommendPractice(s,{capacity:2,slots:[held([-1,-1,-1,-1]),carrier],equipmentOnly,
        opponent:{ships:[{masterId:200}]},trainingShipIds:[]});
      const gearTypes=id=>scheme.ships.find(entry=>entry.id===id).slots.map(item=>s.const.$equips[s.info.equips[item]?.api_slotitem_id]?.api_type?.[2]);
      assert(gearTypes(1).includes(10));assert.equal(gearTypes(2).filter(type=>type===6).length,1);
      const air=enemyAir.estimate(s,scheme,reference);
      assert.deepEqual(air.states,['superiority','supremacy']);assert.equal(air.bauxite.max,0);
    }
  }finally{enemyLoadout.generate=original;}
});
