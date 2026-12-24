'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {combinedCases}=require('../../tools/bench/combined-cases.cjs');
const {groundCases}=require('../../tools/bench/ground-cases.cjs');
const {nightCases}=require('../../tools/bench/night-cases.cjs');
const {baseCases}=require('../../tools/bench/base-cases.cjs');
const battle=require('../../src/domain/combat/combat_battle');
const {compile,decode,packet,baseCounts,CONTROL,JOINT}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {summarize}=require('../../native/combat/summary.cjs');
const {Runner,listDevices,simulateBatch}=require('../../native/combat/runner.cjs');
const seeds=Uint32Array.from([0,1,0xffffffff,17,17,...Array.from({length:256},(_,i)=>Math.imul(i+1,0x9e3779b1))]);
const scenarios=()=>[...combinedCases(),...nightCases(),...baseCases(),...groundCases()];
const dir=process.env.FA_COMBAT_DIR;
function sample({prepared,options},seed){
  const trace=[],landBaseState={counts:{}};
  const result=battle.runScenario(prepared,battle.random(seed),{...options,trace,landBaseState});
  assert.equal(result.status,'estimated');return {trace,result,counts:landBaseState.counts};
}
function branches(){
  const [weak,,wipe,disadvantage,,mixed]=combinedCases();
  const [carrier]=nightCases(),[base]=baseCases();
  const dark=structuredClone(carrier);dark.prepared.practiceNightContact.states=['parity'];
  dark.prepared.practiceNightContact.enemy.candidates[0].rate=0;
  dark.prepared.practiceNightContact.enemy.candidates[1].rate=1;
  const stopped=structuredClone(base);stopped.options.initialHp=[7,30];
  const blocked=groundCases()[1];blocked.prepared.allies[0].ground[0].day.eligible=false;
  const partial=structuredClone(disadvantage);
  partial.prepared.fleetAirDefense.weights.fill(180);
  partial.prepared.fleetAirDefense.defense=140;
  return [dark,stopped,blocked,partial,...[weak,wipe,disadvantage,mixed].flatMap(c=>[1,2,3].map(level=>{
    const variant=structuredClone(c);variant.options.smokeLevel=level;
    variant.prepared.allies.forEach((s,i)=>{s.radar=!!(i%2);});return variant;
  }))];
}

test('joint combat actually exercises aircraft wipeout, enemy cut-ins and mixed-fleet light carrier roles',()=>{
  const cases=combinedCases(),traces=name=>{
    const c=cases.find(x=>x.name===name);
    return Array.from(seeds.slice(0,64),seed=>sample(c,seed).trace).flat();
  };
  const weak=traces('fleet-air-weak'),wipe=traces('fleet-air-wipeout');
  assert(weak.some(a=>a.side==='own'&&a.phase==='air'));
  assert(weak.some(a=>a.side==='enemy'&&a.attacker===0&&a.phase==='shelling'));
  assert(!wipe.some(a=>a.side==='enemy'&&a.attacker===0&&['air','shelling'].includes(a.phase)));
  assert(wipe.some(a=>a.phase==='airDefense'&&!a.remaining));
  assert(traces('fleet-air-disadvantage').some(a=>a.side==='enemy'&&a.dayMode==='FBA'));
  const light=a=>a.side==='own'&&a.attacker===0;
  assert(traces('capital-mixed-medium').some(a=>light(a)&&a.phase==='asw'));
  assert(!traces('capital-mixed-grounded').some(light));
  assert(traces('capital-mixed-night').some(a=>a.stage==='night'));
});

test('night and base outcomes retain ship eligibility, stable slot identity and per-sample independence',async()=>{
  const [carrier,range,uncertain,normal,armored]=nightCases();
  assert.equal(carrier.prepared.allies[0].nightOptions.length,3);
  assert(range.prepared.allies[0].nightPowerRange[0]>0);
  assert.equal(uncertain.prepared.allies[0].nightPowerRange[0],0);
  const attacks=c=>sample(c,1).trace.some(a=>a.side==='own'&&a.attacker===0&&a.stage==='night');
  assert(!attacks(normal));assert(attacks(armored));
  const c=baseCases()[1],before=structuredClone(c),values=seeds.slice(0,16);
  const result=await simulateBatch({...c,threads:null,seeds:values});
  const ref=reference(c.prepared,c.options,values);
  for(const [i,seed] of values.entries()){
    const {counts}=sample(c,seed);
    assert.deepEqual(baseCounts(c.prepared,ref,i),counts);
    assert.deepEqual(result.baseCounts[i],counts);
  }
  assert.deepEqual(c,before);assert.deepEqual(result.baseCounts[3],result.baseCounts[4]);
  assert.notEqual(result.baseCounts[3],result.baseCounts[4]);
});

test('unsupported compound inputs do not silently drop a phase',()=>{
  for(const c of scenarios()){
    const table=compile(c.prepared,c.options);assert(table,c.name);
    if(!c.name.startsWith('smoke-'))assert.equal(table[1],JOINT,c.name);
    for(const change of [{combined:true},{ownJet:{}},{blockingReasonCodes:['unknown']}])
      assert.equal(compile({...c.prepared,...change},c.options),null);
  }
  const [air]=combinedCases(),[ground]=groundCases(),[base]=baseCases(),[night]=nightCases();
  assert.equal(compile({...air.prepared,fleetAirDefense:null}),null);
  const pursuit=structuredClone(ground.prepared);pursuit.includeNight=true;
  assert(compile(pursuit));
  pursuit.allies[0].ground[0].night=null;
  assert.equal(compile(pursuit),null);
  const lost=structuredClone(ground);lost.prepared.allies[0].ground[0]=null;
  assert.equal(compile(lost.prepared),null);
  assert.equal(compile(base.prepared,{landBaseState:{counts:{}}}),null);
  for(const change of [{enemyAirPower:30},{enemySlots:[{}]},{antiAir:{status:'unknown'}},{waves:[]}])
    assert.equal(compile({...base.prepared,landBase:{...base.prepared.landBase,...change}}),null);
  night.prepared.practiceNightContact.states=['unsupported'];assert.equal(compile(night.prepared),null);
});

if(dir){
  test('joint stages match every JS sample, remaining aircraft, RNG and 64-sample group on all devices',async()=>{
    const inputs=[...scenarios(),...branches()].map(c=>{
      const table=compile(c.prepared,c.options);assert(table,c.name);
      const detail=reference(c.prepared,c.options,seeds);
      return {c,table,detail,summary:summarize(c.prepared,detail,seeds,c.options)};
    });
    const devices=await listDevices(dir);
    for(const args of [['--cpu','6'],...devices.map((_,i)=>['--gpu',String(i)])]){
      const r=new Runner(dir,args);
      try{
        for(const {c,table,detail,summary} of inputs){
          const actual=await r.run(packet(table,seeds));
          assertMatch(detail,actual,c,seeds);
          assert.deepEqual(await r.run(packet(table,seeds,{summary:true})),summary,c.name);
          for(const [i,seed] of seeds.slice(0,8).entries()){
            const {result,counts}=sample(c,seed);
            assert.deepEqual(decode(c.prepared,c.options,actual,i),result);
            if(c.prepared.landBase&&!result.stopped)assert.deepEqual(baseCounts(c.prepared,actual,i),counts);
          }
        }
      }finally{await r.close();}
    }
  });
  test('malformed joint directory, aircraft masks, night contacts, land-base counts and ground pointers are rejected',()=>{
    for(const [c,fields] of [[combinedCases()[3],[17,21,22,28]],[nightCases()[0],[18]],
      [baseCases()[0],[20]],[groundCases()[0],[19]]]){
      const msg=packet(compile(c.prepared,c.options),seeds),day=msg[CONTROL+1];
      const positions=fields.map(i=>day+i);
      if(c.prepared.landBase)positions.push(msg[day+20]+5);
      if(c.prepared.practiceNightContact)positions.push(msg[day+18]+1);
      if(msg[day+28])positions.push(msg[day+28]+63);
      for(const k of positions){
        const bad=msg.slice();bad[k]=0xffffffff;
        const result=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input:bad,timeout:5000});
        assert.equal(result.status,1);assert.equal(result.stdout.length,0);assert.match(result.stderr.toString(),/Invalid frame/);
      }
    }
  });
}
