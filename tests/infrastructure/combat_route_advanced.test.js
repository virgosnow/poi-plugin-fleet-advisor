'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const battle=require('../../src/domain/combat/combat_battle');
const {advanceMorale}=require('../../src/domain/combat/route_morale');
const {advancedBaseCases}=require('../../tools/bench/advanced-base-cases.cjs');
const {baseCases}=require('../../tools/bench/base-cases.cjs');
const {enemyCombinedCases}=require('../../tools/bench/enemy-combined-cases.cjs');
const {capitalGroundCases}=require('../../tools/bench/ground-cases.cjs');
const {jetCases}=require('../../tools/bench/jet-cases.cjs');
const {compile,ADVANCED,COMBINED}=require('../../native/combat/packet.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {prepareAdvanced,advanceAdvanced,runAdvanced}=require('../../native/combat/route_advanced.cjs');
const dir=process.env.FA_COMBAT_DIR;
const seeds=Uint32Array.from([0,1,0xffffffff,17,17,...Array.from({length:64},(_,i)=>Math.imul(i+1,0x9e3779b1))]);

// Use the original, full-strength node and the JS journey state, not the
// rebased preparation. This also checks absence vs. a zero or unchanged count.
function sample(p,options,counts,seed){
  const baseCounts={...counts};
  const result=battle.runScenario(p,battle.random(seed),{...options,landBaseState:{counts:baseCounts}});
  assert.equal(result.status,'estimated');
  return {result,baseCounts};
}
const depleted={'1:3:1010':0,'2:1:1021':2,'3:4:1032':1};
test('route preparation keys real slots, shares arrival strengths across waves and preserves recon bonuses',()=>{
  const [c]=advancedBaseCases(),before=structuredClone(c);
  const {prepared,options,keys}=prepareAdvanced(c.prepared,c.options,depleted);
  assert.equal(compile(prepared,options)[1],ADVANCED);
  assert.equal(keys.length,12);
  assert.deepEqual(keys.slice(0,4),['1:3:1010','1:1:1011','1:4:1012','1:2:1013']);
  const waves=prepared.landBase.waves;
  for(const i of [0,2,4])assert.deepEqual(waves[i],waves[i+1]);
  assert.deepEqual(waves[0].slots.map(s=>s.count),[0,16,9,18]);
  assert.deepEqual(waves[2].airPower,{min:47,max:49});
  assert.equal(waves[2].reconMultiplier,1.18);assert.equal(waves[2].reconAttackMultiplier,1.15);
  for(const seed of seeds){
    const expected=sample(c.prepared,c.options,depleted,seed);
    assert.deepEqual(sample(prepared,options,{},seed),expected);
  }
  assert.deepEqual(c,before);
});

test('advanced preflight retains both enemy components and rejects unsupported inputs before dispatch',async()=>{
  const [c]=enemyCombinedCases(),[base]=advancedBaseCases();
  const {prepared,options,keys}=prepareAdvanced(c.prepared,c.options,{});
  assert.deepEqual(keys,[]);assert.equal(compile(prepared,options)[1],COMBINED);
  assert.deepEqual(prepared,c.prepared);
  const impossible={...c.prepared,landBase:base.prepared.landBase};
  assert.equal(await runAdvanced(null,impossible,c.options,{},seeds),null);
  assert.equal(prepareAdvanced(prepared,{conditions:[49]},{}),null);
  for(const n of [-1,1.5,19])assert.equal(prepareAdvanced(base.prepared,base.options,{'1:3:1010':n}),null);
  const p=base.prepared;
  p.enemyDay={slots:p.landBase.enemySlots.filter(s=>s.recon),ownAir:25};
  assert(prepareAdvanced(p,base.options,{}));
  p.enemyDay.slots.push({...p.landBase.enemySlots[0],recon:true});
  assert.equal(prepareAdvanced(p,base.options,{}),null);
  await assert.rejects(runAdvanced(null,prepared,options,{},seeds,{signal:AbortSignal.abort()}),{name:'AbortError'});
});

test('JS-only journey replay keeps skipped waves absent and carries only the last flown counts',()=>{
  const [,ground,asw]=advancedBaseCases();
  const counts={'1:1:1011':5};
  const {prepared,keys}=prepareAdvanced(asw.prepared,asw.options,counts);
  const words=new Uint32Array(2*88);
  const expected=sample(asw.prepared,asw.options,counts,1);
  assert(!Object.hasOwn(expected.baseCounts,keys[0]));
  // The pure-submarine group skips the first squadron, even when a key for
  // that squadron was already present in the journey before this node.
  words.set(keys.map((key,i)=>i<4?32+prepared.landBase.waves[0].slots[i].count:expected.baseCounts[key]),88+40);
  const copy={...counts};
  assert.equal(advanceAdvanced(prepared,words,1,copy,expected.result),copy);
  assert.deepEqual(copy,expected.baseCounts);
  assert.deepEqual(advanceAdvanced(prepared,words,0,{...counts},{stopped:true}),counts);
  const rows=Array.from(seeds,s=>sample(ground.prepared,ground.options,{},s));
  assert(rows.some(r=>Object.keys(r.baseCounts).length===4));
  assert(rows.some(r=>Object.keys(r.baseCounts).length===8));
});

async function check(runner,p,options,counts,draws=seeds){
  const before=structuredClone({p,options,counts});
  const actual=await runAdvanced(runner,p,options,counts,draws);
  assert(actual);assert.equal(actual.length,draws.length);
  for(const [i,seed] of draws.entries())assert.deepEqual(actual[i],sample(p,options,counts,seed),`${p.nodeId} seed ${seed}`);
  if(draws===seeds){
    assert.deepEqual(actual[3],actual[4]);assert.notEqual(actual[3].baseCounts,actual[4].baseCounts);
    assert.notEqual(actual[3].result.ownHp,actual[4].result.ownHp);
  }
  assert.deepEqual({p,options,counts},before);
  return actual;
}

if(dir)test('native advanced battles agree with JS through two nodes, red morale, jets, bases, installations and night',async()=>{
  const [multi,ground,asw,mixed]=advancedBaseCases(),[union]=enemyCombinedCases();
  const split=structuredClone(multi.prepared);
  split.landBase.waves=split.landBase.waves.filter((_,i)=>i%2===0);
  const recon=structuredClone(split);
  recon.enemyDay={slots:recon.landBase.enemySlots.filter(s=>s.recon),ownAir:25};
  const emptyAsw={'2:3:1020':0,'2:1:1021':0,'2:4:1022':0,'2:2:1023':0};
  for(const args of [['--cpu','3'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
    const runner=new Runner(dir,args);
    try{
      for(const [p,seed] of [[split,463],[union.prepared,0]]){
        const initialHp=p.allies.map(s=>s.hp),conditions=p.allies.map((_,i)=>i===1?19:49);
        const first={initialHp,conditions,specialUsed:true,...(p.combined?{}:{ammoByShip:multi.options.ammoByShip})};
        const [a]=await check(runner,p,first,{},Uint32Array.of(seed));
        assert(!a.result.severe);assert.notDeepEqual(a.result.ownHp,initialHp);
        const next=advanceMorale(conditions,p,initialHp,a.result);
        assert(next[1]<=19);assert.notDeepEqual(next,conditions);
        if(!p.combined)assert(a.baseCounts['1:3:1010']<18);
        const second={conditions:next,initialHp:a.result.ownHp,specialUsed:a.result.specialUsed,
          ammoByShip:p.allies.map((_,i)=>.6+.05*i),fuelByShip:p.allies.map(()=>.45),engagement:.8,smokeLevel:1};
        const rows=await check(runner,p,second,a.baseCounts);
        assert(rows.some(r=>r.result.ownHp[1]===1));
        if(p.combined)assert(rows.some(r=>r.result.followupNight&&r.result.nightTarget));
        else assert(rows.some(r=>r.baseCounts['1:3:1010']<a.baseCounts['1:3:1010']));
      }
      await check(runner,multi.prepared,multi.options,depleted);
      await check(runner,recon,multi.options,depleted);
      await check(runner,asw.prepared,asw.options,emptyAsw);
      await check(runner,ground.prepared,{...ground.options,initialHp:[8,30,30,30]},{'1:3:1010':1});
      for(const c of [ground,asw,mixed,...baseCases(),...jetCases(),...capitalGroundCases(),...enemyCombinedCases()])
        await check(runner,c.prepared,c.options,{'3:2:9999':3});
    }finally{await runner.close();}
  }
});
