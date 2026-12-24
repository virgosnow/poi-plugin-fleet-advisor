'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{spawnSync}=require('node:child_process');
const battle=require('../../src/domain/combat/combat_battle');
const {compile,packet,decode,strideFor}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {summarize}=require('../../native/combat/summary.cjs');
const {enemyCombinedCases}=require('../../tools/bench/enemy-combined-cases.cjs');
const {unionDayCases}=require('../../tools/bench/union-day-cases.cjs');
const dir=process.env.FA_COMBAT_DIR;
const scenarios=unionDayCases(),byName=name=>scenarios.find(c=>c.name===`union-${name}`);
const table=c=>compile(c.prepared,c.options),seeds=Uint32Array.from({length:129},(_,i)=>Math.imul(i,0x9e3779b1));
const sample=(c,seed)=>{
  const trace=[],result=battle.runScenario(c.prepared,battle.random(seed),{...c.options,trace});
  return {trace,result};
};

test('FAC1 v6 retains static launches and distinguishes extensions from the optional LBAS detail',()=>{
  const legacy=table(enemyCombinedCases()[0]);
  assert.equal(legacy[1],6);assert(legacy[48]>0&&legacy[48]<=72);
  for(const c of scenarios){
    const t=table(c);assert(t,c.name);assert.equal(t[1],6);assert(t[48]>72);
    const h=t[48]&0xffffff;
    assert.equal(t[48]>>>31,Number(!!c.prepared.landBase));
    assert.equal(strideFor(c.prepared),c.prepared.landBase?101:53);
    assert.equal(!!t[h+1],!!c.prepared.special);assert.equal(!!t[h+2],!!c.options.specialUsed);
    assert.equal(!!t[h+4],!!c.prepared.includeNight);assert.equal(!!t[h],!!c.prepared.enemyDay);
    assert.equal(t[h+3],t[h]?0:battle.scenarioPlan(c.prepared).air.list.length);
  }
});

test('6-5 M exercises friendly and enemy spotting, carrier wipes and component-aware pursuit',()=>{
  const run=name=>Array.from(seeds,seed=>sample(byName(name),seed));
  const traces=name=>run(name).flatMap(r=>r.trace);
  const modes=(name,side)=>new Set(traces(name).filter(a=>a.side===side&&a.dayMode).map(a=>a.dayMode));
  assert.deepEqual(modes('spotting','own'),new Set(['mainMain','doubleAttack']));
  assert.deepEqual(modes('enemy-ci','enemy'),new Set(['FBA','BA','doubleAttack']));
  assert(modes('fba','own').has('FBA'));
  const depleted=traces('depleted');
  assert(depleted.some(a=>a.phase==='airDefense'&&!a.remaining));
  assert(!depleted.some(a=>a.side==='enemy'&&a.phase==='shelling'&&a.attacker<2));
  assert(traces('night-carrier').some(a=>a.side==='own'&&a.phase==='night'&&!a.attacker));
  const contact=run('contact');
  assert.deepEqual(new Set(contact.map(r=>r.result.nightTarget)),new Set(['main','escort']));
  for(const {trace,result} of contact)for(const a of trace)if(a.stage==='night'&&a.side==='own')
    assert.equal(a.targetGroup,result.nightTarget);
  const plain={...byName('contact'),prepared:{...byName('contact').prepared,practiceNightContact:null}};
  assert(contact.some(({result},i)=>result.enemyHp.some((hp,j)=>hp!==sample(plain,seeds[i]).result.enemyHp[j])));
});

test('salvos retry in later components or at night, respect prior use and retain post-salvo ammunition',()=>{
  const stages=new Set();
  for(const seed of seeds){
    const {trace,result}=sample(byName('nelson'),seed);
    if(result.specialUsed)for(const stage of ['escortShell','mainShell','secondShell','night']){
      const attacks=trace.filter(a=>a.stage===stage);
      if(attacks.slice(0,3).map(a=>a.side==='own'?a.attacker:-1).join(',')==='0,2,4')stages.add(stage);
    }
    assert.equal(sample(byName('spent'),seed).result.specialAmmoCost,null);
  }
  assert.deepEqual(stages,new Set(['escortShell','mainShell','secondShell','night']));
  const c=byName('yamato'),detail=reference(c.prepared,c.options,seeds);
  assert(Array.from(seeds,(_,i)=>decode(c.prepared,c.options,detail,i)).some(r=>r.specialAmmoCost?.some(Boolean)));
});

test('invalid union mode controls fail closed before reaching the native runner',()=>{
  for(const mutate of [p=>p.special.attacks[0].index=6,p=>p.special.attacks[0].nightPower=null,
    p=>p.special.rate=-1,p=>p.ownSpotting[0][0].chance=1.01,p=>p.ownSpotting[0][0].hits=4,
    p=>p.practiceNightContact.enemy.candidates[0].shipIndex=12,p=>p.practiceNightContact.states=['unknown'],
    p=>p.practiceNightContact.own.candidates[0].bonus=6,p=>p.fleetAirDefense=null]){
    const c=structuredClone(byName('base-salvo'));mutate(c.prepared);assert.equal(table(c),null);
  }
});

if(dir){
  test('v6 day, contact, salvos and post-LBAS air states match the JS oracle on CPU and visible GPUs',async()=>{
    const devices=await listDevices(dir);
    const cases=scenarios.map(c=>({c,input:table(c),gold:reference(c.prepared,c.options,seeds)}));
    for(const args of [['--cpu','2'],...devices.map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const {c,input,gold} of cases){
          const output=await runner.run(packet(input,seeds),{timeoutMs:120000});
          assertMatch(gold,output,c,seeds);
          assert.deepEqual(await runner.run(packet(input,seeds,{summary:true})),summarize(c.prepared,gold,seeds,c.options),c.name);
          for(const i of [0,64,128])assert.deepEqual(decode(c.prepared,c.options,output,i),sample(c,seeds[i]).result,c.name);
        }
      }finally{await runner.close();}
    }
  });
  test('host validates every v6 extension pointer, including unselected scout and enemy mode variants',()=>{
    const frame=packet(table(byName('base-salvo')),seeds),h=frame[48]&0xffffff;
    const spec=frame[h+1],night=frame[h+4],day=frame[h+17],variants=frame[h+59];
    assert(spec&&night&&day&&variants);
    for(const pos of [48,h,h+1,h+2,h+3,h+4,h+5,h+17,h+59,spec+1,spec+10,day+3,day+6,
      variants+63,night,night+3,night+5,night+23+frame[night],frame[night+5]+6]){
      const bad=frame.slice();bad[pos]=0xffffffff;
      const result=spawnSync(path.join(dir,'combat.exe'),['--cpu','2'],{input:Buffer.from(bad.buffer),timeout:5000});
      assert.equal(result.status,1,`word ${pos}`);assert.match(result.stderr.toString(),/Invalid/i);
    }
  });
}
