'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{spawnSync}=require('node:child_process');
const battle=require('../../src/domain/combat/combat_battle');
const {dayCases}=require('../../tools/bench/day-cases.cjs');
const {salvoCases}=require('../../tools/bench/salvo-cases.cjs');
const {DAY,CONTROL,compile,packet,decode}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {summarize,decodeSummary,validateSummary}=require('../../native/combat/summary.cjs');
const {Runner,listDevices,simulateBatch}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR;
const seeds=Uint32Array.from([0,1,59,42,42,0xffffffff,...Array.from({length:256},(_,i)=>Math.imul(i+1,0x9e3779b1))]);
function sample({prepared,options},seed=1){
  const trace=[],result=battle.runScenario(prepared,battle.random(seed),{...options,trace});
  assert.equal(result.status,'estimated');return {trace,result};
}
function boundaries(){
  const [cv,bb]=dayCases(),salvos=salvoCases();
  const variants=[47,48,107,215].map(aa=>{
    const c=structuredClone(cv);c.name+='-'+aa;
    c.prepared.enemyDay.slots=[{shipIndex:0,slotIndex:0,count:1,type:6,aa}];return c;
  });
  const untracked=structuredClone(salvos[7]);delete untracked.options.conditions;
  const stopped=structuredClone(salvos[0]);stopped.options.initialHp=[25,100,100,100,100,100];
  const reduced=structuredClone(cv);reduced.prepared.ownAir[0].attacks.forEach(x=>x.proficiencyRank=0);
  const retry=structuredClone(salvos[7]);retry.prepared.special.rate=.3;
  const never=structuredClone(salvos[0]);never.prepared.special.rate=0;
  const always=structuredClone(salvos[0]);always.prepared.special.rate=1;
  const explicit=structuredClone(bb);explicit.prepared.ownSpotting=[explicit.prepared.ownDay[0].supremacy];
  delete explicit.prepared.ownDay;delete explicit.prepared.enemyDay;
  return [...variants,untracked,stopped,reduced,retry,never,always,explicit];
}

test('day tables preserve air gates, depletion, armored-carrier damage and range vs fleet order',()=>{
  const [cv,bb,medium,armored,empty,both,zero,missing]=dayCases();
  const attacks=c=>sample(c).trace.filter(x=>x.side==='own'&&x.phase==='shelling');
  assert.equal(attacks(medium).length,0);assert.equal(attacks(armored).length,1);
  assert.equal(attacks(empty).length,0);assert(!sample(empty).trace.some(x=>x.phase==='air'));
  assert.deepEqual(attacks(both).map(x=>x.attacker),[1,0,0,1]);
  assert.deepEqual(attacks(bb).map(x=>x.stage),['shelling','secondShell']);
  const modes=c=>new Set(Array.from(seeds,seed=>sample(c,seed).trace.filter(x=>x.side==='own'&&x.dayMode).map(x=>x.dayMode)).flat());
  assert.deepEqual(modes(cv),new Set(['FBA','BBA','BA']));
  assert.deepEqual(modes(bb),new Set(['doubleAttack']));
  assert.equal(modes(zero).size,0);assert.equal(modes(missing).size,0);
  assert.deepEqual(boundaries().slice(0,4).map(c=>sample(c).trace[0].state),['superiority','parity','disadvantage','loss']);
  assert.deepEqual(battle.scenarioPlan(cv.prepared).proficiency[0],{rateBonus:14,damageBonus:.365});
});

test('special state, strict HP gates, retry and ammunition survive both wire formats',()=>{
  const [triple,pair,nelson,limit,above,prior,retry,night]=salvoCases();
  const own=(c,phase)=>sample(c).trace.filter(a=>a.stage===phase&&a.side==='own').slice(0,3).map(a=>a.attacker);
  assert.deepEqual(own(triple,'shelling'),[0,1,2]);assert.deepEqual(own(pair,'shelling'),[0,0,1]);
  assert.deepEqual(own(nelson,'shelling'),[0,2,4]);
  assert(!sample(limit).result.specialUsed);assert(sample(above).result.specialUsed);
  assert(sample(prior).result.specialUsed);assert.equal(sample(prior).result.specialAmmoCost,null);
  assert.notDeepEqual(own(retry,'shelling'),[0,1,2]);assert.deepEqual(own(retry,'secondShell'),[0,1,2]);
  assert.deepEqual(sample(night).result.specialAmmoCost,[.24,.24,.24,0,0,0]);
  assert.equal(sample({...night,prepared:{...night.prepared,includeNight:false}},59).result.specialUsed,false);
  assert.equal(sample(night,59).result.specialUsed,true);
  const nagato=salvoCases().find(c=>c.name==='nagato-day');
  assert.equal(nagato.prepared.special.attackKind,'nagato');
  assert.deepEqual(own(nagato,'shelling'),[0,0,1]);
  for(const c of [...salvoCases(),...boundaries().slice(4)]){
    const {prepared:p,options:o}=c,words=reference(p,o,seeds),stats=summarize(p,words,seeds,o);
    const groups=decodeSummary(p,stats);
    for(const g of groups){
      let used=0;const costs=p.allies.map(()=>0);
      for(let i=g.start;i<g.start+g.samples;i++){
        const {result}=sample(c,seeds[i]);
        assert.deepEqual(decode(p,o,words,i),result);
        if(result.specialUsed&&!o.specialUsed)used++;
        result.specialAmmoCost?.forEach((value,j)=>{costs[j]+=value;});
      }
      if(!p.special)continue;
      assert.equal(g.specialActivations,used);
      if(p.special.attackKind==='yamatoTriple')costs.forEach((value,i)=>assert(Math.abs(value-g.specialAmmoCostSum[i])<1e-8));
      else assert.equal(g.specialAmmoCostSum,null);
    }
  }
});

test('unmodelled carrier, mixed and support cases stay on JS; forged activation counts fail validation',async()=>{
  const [cv]=dayCases(),p=cv.prepared;
  for(const change of [{combined:true},{landBase:{}},{ownJet:{}},{includeNight:true},{fleetAirDefense:{}},
    {foes:p.foes.map(s=>({...s,submarine:true})),special:{}},{foes:p.foes.map(s=>({...s,carrier:true}))},
    {enemyAir:[{unresolvedAttack:true}]},{ownAir:[]},{enemyDay:{slots:null,ownAir:0}}])
    assert.equal(compile({...p,...change},cv.options),null);
  const out=await simulateBatch({...cv,prepared:{...p,ownJet:null},options:{smokeLevel:1,trace:[]},seeds:seeds.slice(0,1)});
  assert.equal(out.backend,'js');
  const stats=summarize(p,reference(p,cv.options,seeds),seeds,cv.options);
  stats[3]|=256;assert.throws(()=>validateSummary(stats,seeds,Array(12).fill(512)),/special/);
  stats[3]|=2<<16;assert.throws(()=>validateSummary(stats,seeds,Array(12).fill(512),true,true),/special/);
});

if(dir){
  test('all day and salvo fields, random streams and tail groups agree across native devices',async()=>{
    const inputs=[...dayCases(),...salvoCases(),...boundaries()].map(c=>{
      const {prepared:p,options:o}=c,table=compile(p,o);assert.equal(table?.[1],DAY,c.name);
      const detail=reference(p,o,seeds),summary=summarize(p,detail,seeds,o);
      return {c,table,detail,summary};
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
  test('malformed launch, spotting and salvo pointers fail before dispatch',()=>{
    for(const c of [dayCases()[0],salvoCases()[0]]){
      const frame=packet(compile(c.prepared,c.options),seeds),day=frame[CONTROL+1];
      const row=frame[day+3]||frame[day+5];
      const offsets=[CONTROL+1,day,day+1,day+2,day+4,frame[day],row+(c.prepared.special?10:0),
        row+(c.prepared.special?14:7)];
      for(const k of offsets){
        const bad=frame.slice();bad[k]=0xffffffff;
        const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input:bad,timeout:5000});
        assert.equal(r.status,1,`${c.name} offset ${k}`);assert.match(r.stderr.toString(),/Invalid frame/);
        assert.equal(r.stdout.length,0);
      }
    }
  });
}
