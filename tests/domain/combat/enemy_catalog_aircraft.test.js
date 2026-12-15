'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {enemies:catalog,airPowerTable}=require('../../../data/sortie/enemy_catalog.json');
const {resolve}=require('../../../src/domain/combat/enemy_equipment');
const {formationSlots,equipmentIndex,power}=require('../../../src/domain/combat/enemy_land_air');
const {enemyRecord}=require('../../../src/domain/combat/combat_encounters');
const {deriveEnemyAir}=require('../../../src/domain/combat/combat_air_asw');
const {prepareBattle}=require('../../../src/domain/combat/combat_battle');

// Both Wiki question marks and reconstructed slots remain estimates.
const cases=[
  [1653,['深海解放陸爆','深海解放陸爆','深海解放陸爆','深海解放陸爆'],[12,12,8,4],4],
  [1656,['深海解放陸爆Ace','深海解放陸爆','深海解放陸爆','深海解放陸爆'],[16,16,12,4],4],
  [1922,['深海解放陸爆Ace','深海解放陸爆','深海解放陸爆','深海解放陸爆'],[12,12,12,12],4],
  [1925,['深海解放陸爆Ace','深海解放陸爆Ace','深海解放陸爆','深海解放陸爆'],[18,18,18,18],4],
  [1971,['夜猫深海艦戦','夜深海艦爆','深海地獄艦爆改','夜復讐深海艦攻'],[36,18,18,15],3],
  [1974,['夜猫深海艦戦','夜深海艦爆','深海地獄艦爆改','夜復讐深海艦攻'],[36,18,18,18],3],
  [2061,['深海戦爆複座鷹改','夜復讐深海艦攻II','夜猫深海艦戦II','深海戦爆複座鷹'],[22,32,4,4],3]
];
function equipmentStore(row){
  const $equips=row.equipment.map((ref,i)=>{
    const {name,stats,equipmentTypeId}=resolve(ref);
    assert.equal(name,ref.name,`${row.apiId}: ${ref.wikiAnchor}`);
    return {api_id:i+1,api_name:name,api_type:[0,0,equipmentTypeId,0],api_tyku:stats.antiAir??0,
      api_baku:stats.bomber??0,api_raig:stats.torpedo??0};
  });
  return {const:{$equips}};
}

test('documented enemies retain aircraft and reference slot capacities',()=>{
  for(const [id,names,capacities,count] of cases){
    const row=catalog.find(item=>item.apiId===id);assert(row);
    assert.deepEqual(row.equipment.map(item=>item.name),names);
    assert.deepEqual(row.equipment.map(item=>item.slotCapacity),capacities);
    assert(row.equipment.every(item=>item.slotCapacityEstimated===true));
    const enemy=enemyRecord({apiId:id,apiIdStatus:'verified(test)'});
    const reading=deriveEnemyAir(equipmentStore(row),enemy,{nodeKind:'battle'});
    assert.equal(reading.unresolvedAttack,false,`${id}: ${reading.reasons.join('；')}`);
    assert.equal(reading.attacks.length,count,`${id} aircraft attacks`);
  }
});

test('reviewed air power matches deployed aircraft, without replacing raw table evidence',()=>{
  for(const [apiId,total,air,source] of [
    [1579,96,84,/空母ヲ級flagship\(白\)/],[1905,0,0,/无飞机装备/],
    [1971,87,110,/noro6.*推测.*推算/],[1974,90,112,/noro6.*推测.*推算/],
    [2061,62,136,/KCNav.*实测总搭载62架.*分槽.*参考.*推算/]
  ]){
    const rows=catalog.filter(row=>row.apiId===apiId);assert.equal(rows.length,1);
    const [row]=rows,slots=formationSlots({enemyShips:[{apiId}]},equipmentIndex(equipmentStore(row)));
    assert.equal(row.stats['搭載'],total);
    assert.equal(slots.reduce((sum,slot)=>sum+slot.count,0),total);
    assert.equal(row.enemyAirPower,air);assert.equal(power(slots,false),air);
    assert.match(row.enemyAirPowerSource,source);
    if(apiId!==2061)assert.doesNotMatch(row.enemyAirPowerSource,/实测/);
  }
  assert.equal(airPowerTable['ヒ船団棲姫-壊(7-4,A)'],154);
  assert.equal(airPowerTable['軽巡ヘ級flagship'],1);
  assert.equal(catalog.find(row=>row.apiId===1555).enemyAirPower,1);
  for(const [id,slots] of [[1763,[32,29,29,0]],[1764,[32,29,29,0]],[2062,[22,32,8,8]]])
    assert.deepEqual(catalog.find(row=>row.apiId===id).equipment.map(item=>item.slotCapacity),slots);
});

test('conflicting South Pacific carrier ranges are surfaced when shelling order matters',()=>{
  const friendly={status:'known',stype:2,hp:30,initialHp:30,armor:10,fire:40,torpedo:35,
    intrinsicTorpedo:30,openingTorpedo:false,range:1,condition:49,submarine:false,hasAircraft:false,
    asw:{status:'known',normal:true,opening:false,power:90,penetration:0}};
  for(const id of [1971,1974]){
    const row=catalog.find(item=>item.apiId===id),enemy=enemyRecord({apiId:id,apiIdStatus:'verified(test)'});
    const battle=prepareBattle([friendly],[enemy],{kind:'battle'});
    assert.equal(row.stats['射程'],'超長');assert.equal(battle.foes[0].range,4);
    assert(battle.reasons.some(reason=>/超长参考，中英文资料记载中射程/.test(reason)));
    const raid=prepareBattle([friendly],[enemy],{kind:'aerialRaid'});
    assert(!raid.reasons.some(reason=>/超长参考，中英文资料记载中射程/.test(reason)));
  }
});
