'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{spawnSync}=require('node:child_process');
const battle=require('../../src/domain/combat/combat_battle');
const {cases,extraCases}=require('../../tools/bench/combat-cases.cjs');
const {airCases}=require('../../tools/bench/air-cases.cjs');
const {VERSION,EXTENDED,compile,packet,decode}=require('../../native/combat/packet.cjs');
const {summarize}=require('../../native/combat/summary.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {listDevices,Runner}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR;
const seeds=Uint32Array.from([0,1,0xffffffff,42,42,...Array.from({length:256},(_,i)=>Math.imul(i+1,0x9e3779b1))]);
function events({prepared,options},seed){
  const trace=[];
  const result=battle.runScenario(prepared,battle.random(seed),{...options,trace});
  assert.equal(result.status,'estimated');
  return {result,trace};
}
function boundaryCases(){
  const [mixed,,night,followup,scratch]=extraCases();
  mixed.prepared.allies[0].aswCapable=false;
  mixed.prepared.allies[0].asw.normal=false;
  mixed.prepared.allies[0].asw.opening=false;
  mixed.options.ammoByShip=[.5,.6,.7,.8,.9,1];
  night.prepared.allies[0].nightModes[0].hits='1–2';
  night.prepared.allies[0].nightFixed.term=150;
  night.prepared.allies[1].doubleAttackRate=0;
  night.options.initialHp=[15,16,8,30];
  followup.prepared.foes=followup.prepared.foes.slice(0,1);
  followup.prepared.foes[0].hp=1;
  scratch.prepared.kind='nightBattle';scratch.prepared.includeNight=false;
  for(const s of scratch.prepared.allies)s.nightAswScratchOnly=false;
  const raid=airCases()[2];raid.options={conditions:[0,19,28,29,32,53],fuel:.3};
  raid.prepared.fleetAirDefense.cutins.unshift({...raid.prepared.fleetAirDefense.cutins[0],id:2,position:1,roll:.2});
  const stop=airCases()[0];stop.options.initialHp=[7,30,30,30,30,30];
  return [mixed,night,followup,scratch,raid,stop];
}

test('mixed fleet DDs switch to surface fire only after the last submarine is cleared',()=>{
  const [surface,sub]=extraCases();
  assert(!surface.prepared.foes[0].submarine&&sub.prepared.foes[0].submarine);
  for(const c of [surface,sub]){
    assert.equal(compile(c.prepared,c.options)[1],EXTENDED);
    let asw=false,torpedo=false,switched=false;
    for(const seed of seeds){
      const {trace}=events(c,seed);let prior=false;
      for(const a of trace.filter(a=>a.side==='own')){
        const targetSub=c.prepared.foes[a.target].submarine;
        assert.equal(targetSub,['openingAsw','asw'].includes(a.phase));
        if(a.phase==='asw')asw=prior=true;
        if(a.phase==='torpedo')torpedo=true;
        if(prior&&a.phase==='shelling')switched=true;
      }
    }
    assert(asw&&torpedo);if(c===sub)assert(switched);
  }
});

test('night starts bypass daytime; pursuit, torpedo CI, gun doubles and night ASW are observable',()=>{
  const [,,night,followup,scratch]=extraCases();
  assert.deepEqual(night.prepared.allies.slice(0,2).map(s=>s.nightModes[0].id),['torpedoDouble','doubleAttack']);
  assert([...seeds].every(seed=>events(night,seed).trace.every(a=>a.stage==='night')));
  assert([...seeds].some(seed=>events(followup,seed).result.followupNight));
  assert([...seeds].some(seed=>events(boundaryCases()[2],seed).result.followupNight===false));
  assert([...seeds].some(seed=>events(scratch,seed).trace.some(a=>a.phase==='nightAsw')));
  for(const c of [night,followup,scratch]){
    const words=reference(c.prepared,c.options,seeds);
    for(const [i,seed] of seeds.entries())assert.deepEqual(decode(c.prepared,c.options,words,i),events(c,seed).result);
  }
});

test('AA selection, wipeouts and per-slot losses propagate into the second air round',()=>{
  const [wipe,,ci,,two]=airCases();
  const trace=c=>Array.from(seeds.slice(0,32),seed=>events(c,seed).trace).flat();
  assert(trace(wipe).some(a=>a.phase==='airDefense'&&a.before===5&&!a.remaining));
  assert.deepEqual(new Set(trace(ci).filter(a=>a.phase==='airDefense').map(a=>a.cutin)),new Set([1,null]));
  assert.deepEqual(new Set(trace(two).filter(a=>a.phase==='rocketBarrage').map(a=>a.active)),new Set([true,false]));
  for(const seed of seeds.slice(0,32)){
    const shots=events(two,seed).trace.filter(a=>a.phase==='airDefense');
    const second=shots.filter(a=>a.stage==='air2');assert(second.length>0);
    for(const shot of second){
      const prior=shots.find(a=>a.stage==='air'&&a.enemy===shot.enemy&&a.slot===shot.slot);
      assert.equal(shot.before,prior.remaining);
    }
  }
});

test('unsupported compound cases fail closed, old nodes retain version 1',()=>{
  for(const c of cases())assert.equal(compile(c.prepared,c.options)[1],VERSION);
  for(const c of [...extraCases(),...airCases()]){
    assert.equal(compile(c.prepared,c.options)[1],EXTENDED,c.name);
    for(const change of [{special:{}},{landBase:{}},{combined:true},{ownDay:[]},{practiceNightContact:{}}])
      assert.equal(compile({...c.prepared,...change},c.options),null);
  }
  const {prepared}=airCases()[0];
  assert.equal(compile({...prepared,includeNight:true}),null);
  assert.equal(compile({...prepared,fleetAirDefense:null}),null);
  const broken=structuredClone(prepared);broken.enemyAir.find(r=>r.attacks.length).attacks[0].planesMax=NaN;
  assert.equal(compile(broken),null);
});

if(dir){
  test('extended combat agrees with JS on both output modes, including tail samples and alternating versions',async()=>{
    const inputs=[...extraCases(),...airCases(),...boundaryCases(),cases()[0]].map(c=>{
      const table=compile(c.prepared,c.options);assert(table,c.name);
      const detail=reference(c.prepared,c.options,seeds);
      return {c,table,detail,summary:summarize(c.prepared,detail,seeds,c.options)};
    });
    const devices=await listDevices(dir);
    for(const args of [['--cpu','6'],...devices.map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const {c,table,detail,summary} of inputs){
          const actual=await runner.run(packet(table,seeds));
          assertMatch(detail,actual,c,seeds);
          assert.deepEqual(await runner.run(packet(table,seeds,{summary:true})),summary,c.name);
        }
      }finally{await runner.close();}
    }
  });
  test('invalid extended node kind, mode, activation hit count or air pointer never reaches the device',()=>{
    const control=68+6*12*3*6*4+12*3;
    for(const [c,k,value] of [[extraCases()[2],control,5],[extraCases()[2],control-36,3],
      [extraCases()[2],control-34,100],[airCases()[0],control+1,0xffffffff],[airCases()[0],7,10]]){
      const input=packet(compile(c.prepared,c.options),seeds);input[k]=value;
      const result=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input,timeout:5000});
      assert.equal(result.status,1);assert.equal(result.stdout.length,0);assert.match(result.stderr.toString(),/Invalid frame/);
    }
  });
}
