'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{spawnSync}=require('node:child_process');
const battle=require('../../src/domain/combat/combat_battle');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');
const {formationSlots,power,stateFor}=require('../../src/domain/combat/enemy_land_air');
const {resolve}=require('../../src/domain/combat/enemy_equipment');
const {salvoCases}=require('../../tools/bench/salvo-cases.cjs');
const {combinedCases}=require('../../tools/bench/combined-cases.cjs');
const {nightCases}=require('../../tools/bench/night-cases.cjs');
const {compile,packet,decode,CONTROL,JOINT}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {summarize}=require('../../native/combat/summary.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR;
const seeds=Uint32Array.from([0,1,1,59,0xffffffff,...Array.from({length:128},(_,i)=>Math.imul(i+1,0x9e3779b1))]);
const catalog=new Map(require('../../data/sortie/enemy_catalog.json').enemies.map(s=>[s.apiId,s]));
function enemyAir(ship){
  const equipment=catalog.get(ship.apiId).equipment;
  const $equips=equipment.filter(e=>!e.notEquippable).map((ref,i)=>{
    const {equipmentTypeId,stats}=resolve(ref);
    return {api_id:1000+i,api_name:ref.name,api_type:[0,0,equipmentTypeId],api_baku:stats.bomber,api_raig:stats.torpedo};
  });
  const reading=deriveEnemyAir({const:{$equips}},ship,{nodeKind:'battle',slotRemaining:equipment.map(e=>e.slotCapacity)});
  assert.equal(reading.status,'known');return reading;
}
// Use actual enemy formation/slot order and projected friendly actors. The
// night carrier is not a salvo participant. Nelson's third and fifth can be
// ASW hulls; their target diversion must not turn a salvo into ASW damage.
const [yamato,,nelson]=salvoCases(),mixed=combinedCases()[5].prepared,night=nightCases().at(-1).prepared;
function scenario(area,nodeId,pattern,{touch=false,opening=false,smokeLevel=0,rate,prior=false,light=false}={}){
  const node=require(`../../data/sortie/encounters/${area}.json`).nodes[nodeId];
  const row=formationRecords(node).formations.find(f=>f.pattern===pattern);
  const {allies:bbs,special:original}=(touch?nelson:yamato).prepared;
  const special=structuredClone(original);if(rate!=null)special.rate=rate;
  const [cv,ca]=night.allies,[,,cl,dd]=mixed.allies;
  const fleet=[bbs[0],bbs[1],touch?cl:bbs[2],light?mixed.allies[0]:cv,dd,ca].map((s,i)=>({...s,id:i+1,radar:i%2===0}));
  const ownNight=[];
  ownNight[3]={status:'known',available:true,power:cv.nightBase,mode:cv.nightCarrierMode,modes:cv.nightOptions,
    basePowerRaw:cv.nightRawBase,basePowerRawMin:cv.nightRawRange[0],powerMin:cv.nightPowerRange[0],powerMax:cv.nightPowerRange[1]};
  const ownAir=fleet.map((_,i)=>i===3?structuredClone((light?mixed:night).ownAir[0]):{status:'known',attacks:[]});
  if(light)ownAir[3].status='partial';
  const prepared=battle.prepareBattle(fleet,row.ships,{area,nodeId,kind:opening?'nightBattle':'battle',includeNight:!opening,
    hitModel:'route',enemyFormation:row.formation[0],ownFormation:special.formation,special,ownNight,ownAir:opening?undefined:ownAir,
    enemyAir:opening?undefined:row.ships.map(enemyAir)});
  const contact=structuredClone(night.practiceNightContact);contact.own.candidates[0].shipIndex=5;
  if(opening)contact.states=['openingNight'];
  else{
    const slots=formationSlots({enemyShips:row.ships}),ownAir=125;
    prepared.enemyDay={slots,ownAir};
    const state=stateFor(ownAir,power(slots,false));
    contact.states=[state];
    if(prepared.enemyAir.some(r=>r.attacks.length))prepared.fleetAirDefense={states:[state],weights:[36,70,85,56,98,31],
      defense:35,cutins:[{position:4,id:1,roll:.45,fixed:6,multiplier:1.7}],barrages:[{position:3,rate:.3}]};
  }
  prepared.practiceNightContact=contact;
  return {name:`${area}-${nodeId}-${pattern}-${smokeLevel}`,prepared,
    options:{conditions:[55,49,49,32,28,18],engagement:.8,smokeLevel,specialUsed:prior,ammoByShip:[.8,.7,.6,1,1,1]}};
}
function cases(){
  const opening=scenario('7-4','J',1,{touch:true,opening:true,rate:1});
  // A single surface kill must not suppress the later diverted shots.
  opening.prepared.special.attacks[0].nightPower=600;
  const onlySubs=scenario('7-4','J',1,{rate:1});
  onlySubs.prepared.ownAir[3].attacks[0].referencePowers=[600];
  const retry=scenario('5-5','S',5,{rate:.3,smokeLevel:3});
  retry.prepared.practiceNightContact.states=['superiority','parity','disadvantage'];
  return [opening,onlySubs,retry,scenario('5-5','S',2,{prior:true}),scenario('7-4','J',4,{touch:true}),
    scenario('7-4','J',4,{opening:true,rate:1}),scenario('5-5','S',1,{rate:0}),
    scenario('7-4','P',6,{light:true,smokeLevel:2}),
    ...[2,3,5,7,8].map((pattern,i)=>scenario('5-5','S',pattern,{smokeLevel:i%4})),
    ...[1,2,3,4,5,6].map((pattern,i)=>scenario('7-4','P',pattern,{smokeLevel:i%4,touch:true}))];
}
function sample({prepared,options},seed){
  const trace=[],result=battle.runScenario(prepared,battle.random(seed),{...options,trace});
  assert.equal(result.status,'estimated');return {result,trace};
}
test('mixed salvos require a surface target after the roll, reselect per participant and pay only once',()=>{
  const all=cases();
  for(const c of all)assert.equal(compile(c.prepared,c.options)?.[1],JOINT,c.name);
  const [touch,cleared,retry,prior,,opening]=all;
  const first=sample(touch,1),shots=first.trace.filter(a=>a.side==='own').slice(0,3);
  assert.deepEqual(shots.map(a=>[a.phase,a.attacker]),[['night',0],['night',2],['night',4]]);
  assert.equal(first.result.enemyHp[0],0);assert(shots.slice(1).every(a=>a.target>0));
  assert(Array.from(seeds,seed=>sample(cleared,seed)).some(({result})=>!result.specialUsed&&result.enemyHp[0]===0&&result.enemyHp.slice(1).some(Boolean)));
  assert.deepEqual(sample(opening,1).result.specialAmmoCost,[.08,.08,.08,0,0,0]);
  assert.equal(sample(prior,1).result.specialAmmoCost,null);
  const day={...retry,prepared:{...retry.prepared,includeNight:false,practiceNightContact:null}};
  assert(Array.from(seeds).some(seed=>!sample(day,seed).result.specialUsed&&sample(retry,seed).result.specialUsed));
  const attacks=Array.from(seeds.slice(0,32),seed=>sample(retry,seed).trace).flat();
  assert(attacks.some(a=>a.phase==='night'&&a.side==='own'&&a.attacker===3));
  assert(attacks.some(a=>a.phase==='airDefense'));assert(attacks.some(a=>a.phase==='openingAsw'));
  const light=all.find(c=>c.prepared.allies[3].stype===7);
  assert(Array.from(seeds).some(seed=>sample(light,seed).trace.some(a=>a.side==='own'&&a.attacker===3&&a.phase==='nightAsw')));
});
test('unknown contact, carrier participation, submarine launches and incomplete salvo power stay unsupported',()=>{
  const {prepared:p,options:o}=scenario('5-5','S',3);
  for(const change of [c=>c.practiceNightContact.states=['unknown'],c=>c.special.attacks[1].index=3,
    c=>c.enemyAir[5]=c.enemyAir[0],c=>delete c.allies[3].nightCarrier,c=>delete c.special.attacks[0].nightPower,
    c=>{c.ownAir[3].status='partial';delete c.ownAir[3].attacks[0].referencePowers;}]){
    const invalid=structuredClone(p);change(invalid);assert.equal(compile(invalid,o),null);
  }
});
if(dir){
  test('mixed shelling, smoke, carrier night and contact match JS detail, trace, RNG and summaries on every device',async()=>{
    const inputs=cases().map(c=>{
      const {prepared:p,options:o}=c,table=compile(p,o);assert(table,c.name);
      const detail=reference(p,o,seeds);return {c,table,detail,summary:summarize(p,detail,seeds,o)};
    });
    const devices=await listDevices(dir);
    for(const args of [['--cpu','4'],...devices.map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const {c,table,detail,summary} of inputs){
          const actual=await runner.run(packet(table,seeds));assertMatch(detail,actual,c,seeds);
          assert.deepEqual(await runner.run(packet(table,seeds,{summary:true})),summary,c.name);
          for(const [i,seed] of seeds.slice(0,5).entries())assert.deepEqual(decode(c.prepared,c.options,actual,i),sample(c,seed).result);
        }
      }finally{await runner.close();}
    }
  });
  test('opening night salvo rows cannot masquerade as day-only or air-only packets',()=>{
    const {prepared,options}=cases()[0],msg=packet(compile(prepared,options),seeds),day=msg[CONTROL+1],spec=msg[day+3];
    for(const [index,value] of [[CONTROL,0],[CONTROL,3],[CONTROL,4],[spec+10,3],[spec+14,0],[spec+14+3*msg[5],0xffffffff]]){
      const bad=msg.slice();bad[index]=value;
      const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input:bad,timeout:5000});
      assert.equal(r.status,1);assert.match(r.stderr.toString(),/Invalid frame/);assert.equal(r.stdout.length,0);
    }
  });
}
