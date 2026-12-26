'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {builtinEquipmentIndex,equipmentIndex,formationAir,formationSlots,power,alternatives}=require('../../../src/domain/combat/enemy_land_air');
const {getEncounter}=require('../../../src/shared/route_data');
const combined=getEncounter('6-5').nodes.M.phases.base.patterns[0];
const scout=getEncounter('7-4').nodes.J.phases.base.patterns[0];

test('offline equipment resolution honors exact anchors, ambiguous names and known zero AA',()=>{
  const index=builtinEquipmentIndex();assert.equal(index,builtinEquipmentIndex());
  assert.equal(index.get({name:'16inch三連装砲'}),null);
  assert.equal(index.get({name:'16inch三連装砲',wikiAnchor:'i16_three_gun'}).aa,5);
  assert.equal(index.get({name:'16inch三連装砲',wikiAnchor:'i16_three_gun2'}).aa,3);
  assert.equal(index.get({name:'深海棲艦偵察機',wikiAnchor:'missing'}),null);
  assert.deepEqual(index.get({name:'深海地獄艦爆'}),{type:7,aa:0});
  assert.deepEqual(formationSlots({enemyShips:[{apiId:1554}]}),[],'occupied non-air slots need no live masters');
  for(const apiId of [1654,1973,-1])assert.equal(formationSlots({enemyShips:[{apiId}]}),null);
  assert.equal(formationSlots({enemyShips:[{apiId:1527,apiIdStatus:'unknown'}]}),null);
});

test('escort scouts contribute per slot only against land bases, even without an independent note',()=>{
  const withoutNote={...combined,enemyAirPowerNote:null},air=formationAir(withoutNote);
  assert.deepEqual([air.enemyAirPower,air.landBaseAirPower],[209,215]);
  assert.equal(power(air.slots.filter(slot=>slot.shipIndex>=6),true),3);
  assert.equal(formationAir({...withoutNote,escortFleet:null}).landBaseAirPower,212);
  assert.equal(formationAir({...withoutNote,escortFleet:{enemyShips:[{apiId:-1}]}}).landBaseAirPower,null);
  assert.equal(formationAir({...withoutNote,enemyAirPower:null}).enemyAirPower,209);
  assert.equal(formationAir(scout).enemyAirPower,0);assert.equal(formationAir(scout).landBaseAirPower,2);
});

test('verified independent notes can supply a display value but never replace slots for simulation',()=>{
  for(const index of [equipmentIndex(),equipmentIndex({}),equipmentIndex({const:{$equips:{}}})]){
    const result=formationAir(combined,index);
    assert.equal(result.landBaseAirPower,215);assert.equal(result.slots,null);
    assert.equal(alternatives({enemyAirPower:209,airFormations:[combined]},index),null);
    assert.equal(formationAir({...combined,airStatus:'unknown'},index).landBaseAirPower,null);
    assert.equal(formationAir({...combined,enemyAirPowerNote:null},index).landBaseAirPower,null);
    assert.equal(formationAir(scout,index).landBaseAirPower,null);
  }
  for(const override of [{enemyAirPower:208},{enemyAirPowerNote:'基地航空隊に対しては216'},
    {enemyAirPowerNote:'基地航空隊に対しては215?'},{evidenceConflict:true}]){
    const result=formationAir({...combined,...override});
    assert.equal(result.landBaseAirPower,null);assert.equal(result.slots,null);
  }
});

test('attack screening averages the same stage-one and independent interception rolls as combat',()=>{
  const {attackSurvivors}=require('../../../src/domain/combat/enemy_land_air');
  const profile={weighted:100,defense:0,combinedFactor:1};
  // At loss an 18-plane slot loses 4.5–10.5 (floored), then either, both or
  // neither interception can succeed. A wiped slot contributes no output.
  const weights=new Map(attackSurvivors(18,'loss',[profile]));
  assert(Math.abs([...weights.values()].reduce((s,n)=>s+n,0)-1)<1e-12);
  assert(Math.abs(weights.get(14)-1/48)<1e-12);
  assert(weights.get(0)>0);
  assert.deepEqual(attackSurvivors(18,'none',[]),[[18,1]]);
  const expected=state=>attackSurvivors(18,state,[profile]).reduce((s,[count,p])=>s+count*p,0);
  const means=['loss','disadvantage','parity','superiority','supremacy'].map(expected);
  assert(means.every((n,i)=>!i||n>means[i-1]));
});

test('live equipment updates and name collisions are not silently replaced with bundled defaults',()=>{
  const item={api_name:'深海棲艦偵察機',api_type:[0,0,10],api_tyku:1};
  const masters={1:item},store={const:{$equips:masters}},read=()=>formationAir(scout,equipmentIndex(store)).landBaseAirPower;
  assert.equal(read(),2);item.api_tyku=2;assert.equal(read(),4);
  masters[2]={...item,api_tyku:1};assert.equal(read(),null);delete masters[2];
  item.api_type[2]=12;assert.equal(read(),null);item.api_type[2]=10;
  item.api_tyku=null;assert.equal(read(),null);item.api_tyku=0;assert.equal(read(),0);
  item.api_name='unknown';assert.equal(read(),null);assert.equal(formationAir(scout).landBaseAirPower,2);
});

test('indexed wave counts preserve the reference percentiles across split and concentrated waves',()=>{
  const {simulatePath}=require('../../../src/domain/combat/enemy_land_air');
  const waves=[1,2].map(rid=>({rid,reconMultiplier:1,slots:[
    {slotId:1,itemId:rid,count:18,type:47,aa:4,proficiency:[0,3]},
    {slotId:2,itemId:rid+10,count:18,type:48,aa:10,proficiency:[5,7]}]}));
  const antiAir={status:'known',profiles:[{weighted:180,combinedFactor:1,defense:22}]};
  const nodes=['A','B','C'].map(id=>({id,antiAir}));
  const formations=new Map(nodes.map(({id})=>[id,[
    [{type:6,count:28,aa:12},{type:6,count:12,aa:8}],[{type:6,count:32,aa:10}]]]));
  const targets=new Map([['A',[waves[0]]],['B',[waves[1],waves[1]]],['C',waves]]);
  const before=structuredClone([targets,formations]);
  assert.deepEqual([...simulatePath(nodes,targets,formations)],[
    ['A',{min:38,max:87}],['B',{min:26,max:77}],['C',{min:30,max:83}]]);
  assert.deepEqual([targets,formations],before);
});
