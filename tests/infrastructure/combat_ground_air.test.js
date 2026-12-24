'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{spawnSync}=require('node:child_process');
const {groundAirCase,groundAirCases}=require('../../tools/bench/ground-air-cases.cjs');
const {capitalGroundCases}=require('../../tools/bench/ground-cases.cjs');
const battle=require('../../src/domain/combat/combat_battle');
const {compile,packet,ADVANCED,CONTROL}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {summarize}=require('../../native/combat/summary.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR;
const seeds=Uint32Array.from([0,1,0xffffffff,17,17,...Array.from({length:256},(_,i)=>Math.imul(i+1,0x9e3779b1))]);
const cases=groundAirCases();
function traceOf({prepared,options},seed){
  const trace=[];
  const result=battle.runScenario(prepared,battle.random(seed),{...options,trace});
  assert.equal(result.status,'estimated');
  return trace;
}
function variants(){
  const [port,,island,,,carrier]=structuredClone(cases);
  port.options.smokeLevel=2;port.options.engagement=.8;
  port.prepared.fleetAirDefense.barrages=[{position:1,rate:.35}];
  port.prepared.fleetAirDefense.cutins.unshift({id:2,position:0,roll:.3,fixed:21,multiplier:1.4});
  island.options.initialHp=[45,46,45,16,17,16];
  island.prepared.practiceNightContact={states:['parity','superiority','loss','disadvantage'],
    own:{candidates:[{shipIndex:0,rate:.2,bonus:9},{shipIndex:3,rate:.3,bonus:7},
      {shipIndex:4,rate:.3,bonus:9},{shipIndex:5,rate:1,bonus:5}]},
    enemy:{candidates:[{shipIndex:5,rate:1,bonus:5},{shipIndex:0,rate:.8,bonus:9}]}};
  const opening=capitalGroundCases()[1];
  opening.prepared.practiceNightContact={...island.prepared.practiceNightContact,states:['openingNight'],
    own:{candidates:[{shipIndex:0,rate:1,bonus:9}]},enemy:{candidates:[]}};
  // Explicit synthetic eligibility: selecting land bypasses the carrier's
  // three aviation recipes, while selecting a surface escort still tests them.
  carrier.prepared.allies[2].ground[0].night.eligible=true;
  carrier.options.engagement=1.2;
  carrier.prepared.practiceNightContact.own.candidates[0].rate=1;
  return [port,island,opening,carrier];
}

test('full installation formations include enemy air, AA, carrier eligibility, surface spotting and pursuit',()=>{
  for(const c of cases.slice(0,4)){
    const {prepared:p,options}=c,table=compile(p,options);
    assert.equal(p.foes.length,6);assert.equal(table?.[1],ADVANCED,c.name);
    const day=table[CONTROL+1];
    assert(table[day+17]&&table[day+18]&&table[day+19]);
    const trace=Array.from(seeds.slice(0,69),seed=>traceOf(c,seed)).flat();
    const own=trace.filter(r=>r.side==='own'&&Number.isInteger(r.target));
    const ground=own.filter(r=>p.foes[r.target].installation);
    assert(trace.some(r=>r.phase==='air'&&r.side==='enemy'&&p.foes[r.attacker].installation));
    assert(trace.some(r=>r.phase==='airDefense'&&r.cutin));
    assert(trace.some(r=>r.phase==='airDefense'&&!r.cutin));
    assert(own.some(r=>r.phase==='air'));assert(own.some(r=>r.dayMode==='FBA'));
    assert(ground.some(r=>r.phase==='shelling'&&r.attacker===1));
    assert(ground.some(r=>r.phase==='night'));
    assert(ground.every(r=>!r.dayMode&&r.attacker!==2&&['shelling','night'].includes(r.phase)));
  }
  const carrier=cases.at(-1);
  assert.equal(carrier.prepared.allies[2].nightOptions.length,3);
  assert(Array.from(seeds.slice(0,69),seed=>traceOf(carrier,seed)).flat().some(r=>
    r.phase==='night'&&r.side==='own'&&r.attacker===2&&!carrier.prepared.foes[r.target].installation));
  const extra=variants();
  assert(Array.from(seeds.slice(0,69),seed=>traceOf(extra.at(-1),seed)).flat().some(r=>
    r.phase==='night'&&r.side==='own'&&r.attacker===2&&r.target===0));
  for(const {prepared,options,name} of [...cases.slice(4),...extra])assert(compile(prepared,options),name);
});

test('unknown ground night capability, unresolved enemy launches and bad contact data still fall back',()=>{
  const unknown=groundAirCase('4-3','N',6,{nightAir:true});
  assert(unknown.prepared.blockingReasonCodes.includes('groundAttackUnknown'));
  assert.equal(compile(unknown.prepared,unknown.options),null);
  for(const change of [p=>p.allies[2].ground[0].night.eligible=null,p=>p.allies[0].ground[0].aircraftUncertain=true,
    p=>p.enemyAir[0].unresolvedAttack=true,p=>p.fleetAirDefense=null,p=>p.practiceNightContact.own.candidates[0].bonus=6]){
    const {prepared,options}=structuredClone(cases[0]);change(prepared);
    assert.equal(compile(prepared,options),null);
  }
});

if(dir){
  test('full ground-air nights agree with JS on HP, MVP, order, next draw and group summaries on every device',async()=>{
    const inputs=[...cases,...variants()].map(c=>{
      const {prepared:p,options:o}=c,table=compile(p,o),detail=reference(p,o,seeds);
      return {c,table,detail,summary:summarize(p,detail,seeds,o)};
    });
    const devices=await listDevices(dir);
    for(const args of [['--cpu','4'],...devices.map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const {c,table,detail,summary} of inputs){
          assertMatch(detail,await runner.run(packet(table,seeds)),c,seeds);
          assert.deepEqual(await runner.run(packet(table,seeds,{summary:true})),summary,c.name);
        }
      }finally{await runner.close();}
    }
  });
  test('native validator rejects corrupt contact variants, forbidden night targets and extra ground rows',()=>{
    const {prepared,options}=variants()[1],msg=packet(compile(prepared,options),seeds);
    const day=msg[CONTROL+1],night=msg[day+18],ground=msg[day+19];
    const firstCandidate=night+18+msg[night+1],surface=night+msg[night+6]+4;
    const extra=ground+36*14;
    assert.equal(msg[night+4],4);assert.equal(msg[surface],0);
    assert(msg[extra]&&msg[extra+3]);
    for(const [index,value] of [[firstCandidate+3,3],[night+4,3],[surface,1],[extra,ground],[extra+3,0],
      [extra+4*6,1],[extra+4*36*2,0xffffffff],[day+19,day-36*14]]){
      const bad=msg.slice();bad[index]=value;
      const result=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input:bad,timeout:5000});
      assert.equal(result.status,1,`word ${index}`);assert.equal(result.stdout.length,0);
      assert.match(result.stderr.toString(),/Invalid frame/);
    }
  });
}
