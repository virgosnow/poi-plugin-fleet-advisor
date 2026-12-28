'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const base=require('../../../src/domain/combat/land_base');
const jets=require('../../../src/domain/combat/jet_aviation');
const planes=require('../../../src/domain/combat/enemy_land_air');
const land=require('../../../src/recommendation/land_base');
const fixture=require('../../helpers/land_base_economy_fixture');
const {simulateAirPath}=require('../../../src/domain/routes/route_air');

function setup(mid=561,steel=500){
  const {store,bases}=fixture();
  store.info.resources={steel};
  const add=(itemId,masterId)=>{
    const [name,distance,aa,bomb]=({199:['噴式景雲改',3,6,15],200:['橘花改',2,12,11],561:['Ho229',4,8,16]})[masterId];
    store.const.$equips[masterId]={api_id:masterId,api_name:name,api_type:[0,0,57],api_distance:distance,api_tyku:aa,api_baku:bomb};
    store.info.equips[itemId]={api_id:itemId,api_slotitem_id:masterId,api_alv:0,api_level:0};
  };
  add(11,mid);
  const team=bases[1],scheme={ships:[]};
  const validate=(area='6-4')=>land.validatePlan(store,{area,bases,scheme});
  return {store,bases,team,add,validate,scheme};
}
function prepare(f,area='7-4',nodeId='P',nodeKind='battle'){
  const team={...f.team,areaId:Number(area[0]),targets:[nodeId,nodeId],slots:f.team.slots.slice(0,1)};
  return base.prepare(f.store,[team],{area,nodeId,nodeKind,enemyAirPower:0});
}
function run(waves,options={},foes=[{armor:0}]){
  const trace=[],power=[],state=options.state||{};
  const result=base.simulateWaves(waves,0,foes,foes.map(()=>500),()=>.2,{trace,state,
    hitDamage:n=>{power.push(n);return 0;},applyDamage:(_,hp)=>hp,...options});
  return {trace,power,state,result};
}
test('6-4 range override is per wave and restricted to the two named aircraft',()=>{
  assert.equal(base.nodeRadius('6-4','N'),5);
  for(const id of [199,200,561]){
    const f=setup(id),reading=base.inspectSquadron(f.store,f.team);
    assert.equal(reading.range,id===199?3:id===200?2:4);
    assert.equal(base.requiredRadius('6-4','N',reading.slots),id===561?5:2);
    assert.equal(base.requiredRadius('6-5','M',reading.slots),5);
    assert.equal(f.validate().valid,id!==561);
    assert.equal(prepare(f,'6-4','N').waves.length,id===561?0:2);
    f.team.targets=['C','N'];
    assert.equal(f.validate().valid,id===199);
  }
  const f=setup();
  f.add(12,200);
  assert(f.validate().valid,'Ho229 can accompany an aircraft that grants the exception');
  f.team.slots[1].count=0;
  assert(!f.validate().valid,'an empty slot cannot activate the override');
  assert.equal(base.requiredRadius('6-4','N',[{masterId:200,count:0}]),5);
  assert.equal(jets.spec(561,57),null,'base-only jets cannot authorize ship attacks');
});
test('Ho229 contributes air power and a separate assault before both normal waves',()=>{
  const f=setup(),before=structuredClone(f.store),p=prepare(f);
  assert.equal(p.jetSteel,60);
  assert.equal(p.waves[0].airPower.min,33);
  const {trace,power,state}=run(p.waves);
  assert.deepEqual(trace.map(t=>t.stage),['landBaseJet','landBase','landBase']);
  assert.deepEqual(power,[92,82,82]);
  assert.equal(state.steelSpent,60);
  assert.equal(state.steelRemaining,440);
  assert.deepEqual(f.store,before);
  assert.equal(run(p.waves,{balloonMultiplier:1.06}).power[0],92);
  assert.equal(run(p.waves,{referenceCritical:true}).power[0],92);
  assert.equal(prepare(setup(199)).jetSteel,50);
  assert.equal(prepare(setup(200)).jetSteel,47);
});
test('concentrated teams launch together once and share a finite budget across nodes',()=>{
  const first=prepare(setup(199,90)).waves,second=prepare(setup(561,90)).waves.map(w=>({...w,rid:1}));
  const state={},result=run([...first,...second],{state});
  assert.deepEqual(result.trace.map(t=>t.stage),['landBaseJet','landBaseJet',...Array(4).fill('landBase')]);
  assert.equal(state.steelSpent,90);
  assert.equal(state.steelRemaining,0);
  assert.equal(run(first,{state}).trace.length,2);
  assert.equal(state.steelSpent,90);
  for(const steel of [null,0]){
    const p=prepare(setup(561,steel));
    assert(p.reasons.some(r=>r.includes('未计基地喷式强袭')));
    assert.deepEqual(run(p.waves).power,[82,82]);
  }
  const sub=run(first,{},[{submarine:true,armor:0}]);
  assert(!sub.trace.length&&!sub.state.steelSpent);
  assert.equal(prepare(setup(),'7-4','D','aerialRaid').jetSteel,undefined);
});
test('jet evasion applies at both stages and post-assault counts feed both waves and the next node',()=>{
  const antiAir={status:'known',profiles:[{weighted:80,defense:0,combinedFactor:1}]};
  const waves=prepare(setup()).waves,first=run(waves,{antiAir});
  assert.equal(first.trace[0].planes,14);
  assert.equal(first.power[1],first.power[2]);
  assert.equal(first.state.counts['2:1:11'],10);
  const second=run(waves,{state:first.state});
  assert.equal(second.trace[0].planes,10);
  assert.equal(second.result.steelSpent,34);
  assert.equal(jets.evasion(antiAir.profiles[0],jets.baseSpec(561,57)).weighted,32);
  const counts=[18],state={};
  planes.launchBaseJets(planes.indexedWaves(waves,new Map()),counts,antiAir,()=>.2,state);
  assert.equal(counts[0],14);
  assert.equal(state.steelSpent,60);
});
test('fleet jet forecast reserves steel consumed by the earlier base strike',()=>{
  const air={status:'range',slots:[{aircraftType:57,masterId:199,jetSteel:60,bomb:15,planes:[18,18],effectiveAntiAir:[6,6],proficiencyBonus:[0,0]}]};
  const node={id:'P',kind:'battle',enemyAirPower:0,baseJetSteel:60,antiAir:{status:'known',fixed:0,proportion:0}};
  const path=simulateAirPath(air,[node]);
  assert.deepEqual(path.jetStages[0].active,[false,false]);
  assert.equal(path.jetStages[0].baseBudget,60);
  assert.deepEqual(path.steelConsumed,{min:0,max:0});
});
test('unknown jets remain unresolved instead of getting the performance of a known bomber',()=>{
  const f=setup();
  f.store.const.$equips[999]={...f.store.const.$equips[561],api_id:999};
  f.store.info.equips[11].api_slotitem_id=999;
  assert.equal(base.inspectSquadron(f.store,f.team).airPower,null);
  assert.equal(prepare(f).waves.length,0);
});
