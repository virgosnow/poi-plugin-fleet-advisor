'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readShipStats,improvement,createStatReader}=require('../../../src/domain/expeditions/expedition_stats');
const {createEvaluator,evaluateExpedition}=require('../../../src/domain/expeditions/expeditions');
function fixture(){
  const ship={api_id:1,api_ship_id:543,api_lv:99,api_cond:60,api_slot:[-1,-1,-1],api_slot_ex:0,
    api_karyoku:[40,100],api_taiku:[30,100],api_taisen:[50,100],api_sakuteki:[20,100],api_fuel:15,api_bull:15};
  const store={info:{ships:{1:ship},equips:{},fleets:[{api_ship:[1],api_mission:[0,0]}],repairs:[]},
    const:{$ships:{543:{api_id:543,api_ctype:38,api_stype:2,api_aftershipid:'0',api_maxeq:[1,2,0],api_fuel_max:15,api_bull_max:15}},$equips:{},$missions:{}}};
  const gear=(id,type,raw={},star=0)=>{const instance=id+1000;store.info.equips[instance]={api_slotitem_id:id,api_level:star};
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,0],...raw};return instance;};
  return {store,ship,gear,read:slots=>readShipStats(store,1,{slots,ex:0})};
}
test('cached expedition stats share permutations but distinguish worn equipment from a lookalike',()=>{
  const f=fixture(),unknown=f.gear(99999,1,{api_houg:2}),radar=f.gear(28,12,{api_saku:5});
  f.store.info.equips[777]={...f.store.info.equips[unknown]};
  f.ship.api_slot=[unknown,radar,-1];
  const read=createStatReader(f.store),observed=read(1);
  assert.equal(observed.firepower.lower,40);
  assert.equal(read(1,{slots:[radar,-1,-1],ex:unknown}),observed);
  const draft={slots:[777,radar,-1],ex:-1};
  assert.deepEqual(read(1,draft),readShipStats(f.store,1,draft));
  assert.equal(read(1,draft).firepower.upper,null);
  f.ship.api_karyoku[0]=51;
  assert.equal(createStatReader(f.store)(1).firepower.lower,51,'new search reads the new snapshot');
});
test('incomplete class bonus for firepower does not invalidate other dispatch stats',()=>{
  const f=fixture(),gun=f.gear(5,2,{api_houg:3,api_tyku:2,api_saku:1});
  delete f.store.const.$ships[543].api_ctype;
  const stats=createStatReader(f.store)(1,{slots:[gun,-1,-1],ex:-1});
  assert.equal(stats.firepower.upper,null);
  assert.equal(stats.antiAir.lower,32);
  assert.equal(stats.los.lower,21);
});
test('monthly projections remove original raw and blue stats before applying new equipment and improvement',()=>{
  const f=fixture(),gun=f.gear(267,1,{api_houg:5}),radar=f.gear(28,12,{api_saku:5},4);
  f.ship.api_slot=[gun,-1,-1];f.ship.api_karyoku=[48,100];
  assert.equal(f.read([-1,-1,-1]).firepower.lower,40,'remove D gun raw 5 and Naganami blue 3');
  assert.equal(f.read([gun,radar,-1]).firepower.lower,52,'D gun/radar synergy +3, radar improvement +1');
  assert.equal(f.read([gun,radar,-1]).los.lower,27,'raw radar LoS +5 and expedition improvement +2');
  assert.equal(f.read([gun,-1,-1]).firepower.status,'known');
});
test('monthly improvement truncates each item to a tenth and differs from combat improvement',()=>{
  const f=fixture(),medium=f.gear(4,2,{api_houg:2},6),small=f.gear(1,1,{api_houg:2},2),other=f.gear(2,1,{api_houg:2},3);
  assert.equal(f.read([medium,small,other]).firepower.lower,49.9);
  const item={instance:{api_level:9},master:{api_type:[0,0,1,16]},type:1};
  assert.equal(improvement(item,'antiAir').value,3);assert.equal(improvement(item,'firepower').value,1.5);
});
test('expedition attributes exclude aircraft regardless of slot capacity',()=>{
  const f=fixture(),gyro=f.gear(69,25,{api_tais:10}),plane=f.gear(16,8,{api_tais:9,api_saku:4});
  f.ship.api_onslot=[0,0,0];
  assert.deepEqual([f.read([gyro,-1,-1]).asw.lower,f.read([-1,gyro,-1]).asw.lower,f.read([-1,-1,gyro]).asw.lower],[50,50,50]);
  const projected=f.read([plane,-1,-1]);
  assert.equal(projected.asw.lower,50);assert.equal(projected.asw.upper,50);
  assert.equal(projected.los.lower,20);assert.equal(projected.los.upper,20);
});
test('seaplane improvement is excluded from expedition LoS',()=>{
  const f=fixture(),plane=f.gear(550,10,{api_saku:6},4);
  for(let i=0;i<3;i++){
    const slots=[-1,-1,-1];slots[i]=plane;
    const projected=f.read(slots).los;
    assert.equal(projected.lower,20,`slot capacity ${f.store.const.$ships[543].api_maxeq[i]}`);
    assert.equal(projected.upper,20);
  }
  f.ship.api_slot=[plane,-1,-1];f.ship.api_sakuteki=[26,100];
  assert.equal(readShipStats(f.store,1).los.lower,20,'worn plane and its improvement are excluded');
});
test('new aircraft categories are excluded from expedition attributes',()=>{
  for(const type of [47,48,49,53,91,94]){
    const f=fixture(),plane=f.gear(550,type,{api_tais:10,api_saku:10});
    const stats=f.read([plane,-1,-1]);
    assert.equal(stats.asw.lower,50,`type ${type}`);
    assert.equal(stats.asw.upper,50);
    assert.equal(stats.los.lower,20);
    assert.equal(stats.los.upper,20);
  }
});
test('worn aircraft raw stats and blue bonuses are removed before expedition checks',()=>{
  const f=fixture();f.store.const.$ships[543].api_stype=7;
  const plane=f.gear(16,9,{api_houg:3,api_tyku:2,api_tais:4,api_saku:6},10);
  f.ship.api_slot=[plane,-1,-1];f.ship.api_karyoku=[45,100];f.ship.api_taiku=[32,100];
  f.ship.api_taisen=[54,100];f.ship.api_sakuteki=[29,100];
  const worn=readShipStats(f.store,1),draft=f.read([-1,-1,-1]);
  for(const [key,expected]of Object.entries({firepower:40,antiAir:30,asw:50,los:20})){
    assert.equal(worn[key].lower,expected,key);assert.equal(draft[key].lower,expected,key);
  }
});
test('aircraft negative bonuses remain conservative when positive aircraft stats are excluded',()=>{
  const f=fixture();
  f.ship.api_ship_id=74;
  f.store.const.$ships[74]={...f.store.const.$ships[543],api_id:74,api_stype:7,api_ctype:11};
  const plane=f.gear(420,9,{api_houg:2},0);
  f.ship.api_slot=[plane,-1,-1];f.ship.api_karyoku=[40,100];
  assert.equal(readShipStats(f.store,1).firepower.lower,38,'ignore +2 aircraft firepower but retain -2 blue penalty');
  assert.equal(f.read([-1,-1,-1]).firepower.lower,40,'a draft without the plane has no penalty');
});
test('unknown negative raw aircraft attributes do not produce a false pass',()=>{
  const f=fixture(),plane=f.gear(16,9,{api_houg:-1},0);
  f.ship.api_slot=[plane,-1,-1];f.ship.api_karyoku=[39,100];
  const stat=readShipStats(f.store,1).firepower;
  assert.equal(stat.lower,0);assert.equal(stat.upper,null);
});
test('monthly evaluator caches full outfits, rather than only drum count, without modifying the snapshot',()=>{
  const f=fixture(),gun=f.gear(1,1,{api_houg:10}),sonar=f.gear(47,14,{api_tais:10});
  const before=JSON.stringify(f.store),evaluate=createEvaluator(f.store,1,101);
  const scheme=id=>({fleet:1,ships:[{id:1,slots:[id,-1,-1],ex:0}]});
  const a=evaluate(scheme(gun)),b=evaluate(scheme(sonar));
  assert.equal(a.checks.find(c=>c.type==='totalFirepower').left,50);
  assert.equal(b.checks.find(c=>c.type==='totalFirepower').left,40);
  assert.equal(b.checks.find(c=>c.type==='totalAsw').left,60);
  assert.deepEqual(b,evaluateExpedition(f.store,1,101,scheme(sonar)));
  assert.deepEqual(a,evaluate(scheme(gun)));assert.equal(JSON.stringify(f.store),before);
});
