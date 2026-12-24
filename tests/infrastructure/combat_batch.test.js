'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {batch,layout,verify,FULL,RESEED}=require('../../native/combat/batch.cjs');
const {Runner,listDevices,simulateMany}=require('../../native/combat/runner.cjs');
const {reference}=require('../../native/combat/reference.cjs');
const {compile,packet,CONTROL,baseCounts,decode}=require('../../native/combat/packet.cjs');
const {summarize,decodeSummary}=require('../../native/combat/summary.cjs');
const {createReuse}=require('../../native/combat/reuse.cjs');
const {cases}=require('../../tools/bench/combat-cases.cjs');
const {advancedBaseCases}=require('../../tools/bench/advanced-base-cases.cjs');
const {capitalGroundCases}=require('../../tools/bench/ground-cases.cjs');
const {jetCases}=require('../../tools/bench/jet-cases.cjs');
const {enemyCombinedCases}=require('../../tools/bench/enemy-combined-cases.cjs');
const battle=require('../../src/domain/combat/combat_battle');
const dir=process.env.FA_COMBAT_DIR;
const vector=(n,offset=0)=>Uint32Array.from({length:n},(_,i)=>Math.imul(i+offset,0x9e3779b1));
const table=c=>compile(c.prepared,c.options);
const gold=(c,seeds,summary)=>{
  const detail=reference(c.prepared,c.options,seeds);
  return summary?summarize(c.prepared,detail,seeds,c.options):detail;
};

test('shared seeds and identical tables preserve multiplicity, order and input ownership',()=>{
  const [a,b]=cases().map(table),seeds=vector(65),list=[a,b,a.slice()];
  const first=batch(list,seeds,true);
  assert.equal(first.data[0],FULL);assert.equal(first.data[7],first.data[9]);
  assert.equal(first.data.length,10+a.length+b.length+65);
  const second=batch(list,vector(65,17),true,first.resident);
  assert.equal(second.data[0],RESEED);assert.equal(second.data.length,72);
  assert.equal(batch([b,a,a],seeds,true,first.resident).data[0],FULL);
  assert.equal(batch(list,seeds,false,first.resident).data[0],FULL);
  assert.equal(batch(list,vector(64),true,first.resident).data[0],FULL);
  a[9]--;assert.equal(batch(list,seeds,true,first.resident).data[0],FULL);
  assert.throws(()=>batch(Array(65).fill(b),seeds,true),/size/);
  assert.throws(()=>batch(Array(64).fill(b),vector(8193),true),/size/);
  const union=table(enemyCombinedCases()[0]);
  assert.throws(()=>batch([b,union],seeds,true),/width/);
  assert.throws(()=>batch([b,table(jetCases()[0])],seeds,false),/width/);
  const wrong=gold(cases()[1],seeds,true);
  assert.throws(()=>verify(wrong,seeds,layout(b,true,65),1),/owner/);
});

test('same flagship does not cause 16 distinct escorts to evict each other',()=>{
  const cache=createReuse(),fleet=cases()[0];
  fleet.options.ammoByShip=[.8,1]; // Shared flagship curve plus an integer-armor escort.
  const variants=Array.from({length:16},(_,i)=>{
    const c=structuredClone(fleet);c.prepared.allies[1].id=100+i;c.prepared.allies[1].fire+=i;return c;
  });
  for(let i=0;i<2;i++)for(const c of variants)assert.deepEqual(cache.compile(c.prepared,c.options),table(c));
  assert.equal(cache.stats.table.hits,16);assert(cache.stats.damage.hits>0);
});

test('JS baseline preserves multi-base slot IDs, anti-submarine diversion, jets and combined night targeting',()=>{
  const seeds=vector(129),[multi,ground,asw]=advancedBaseCases(),fleet=enemyCombinedCases()[0];
  const trace=(c,seed)=>{
    const events=[];battle.runScenario(c.prepared,battle.random(seed),{...c.options,trace:events});return events;
  };
  const attacks=trace(jetCases()[1],1).map(a=>a.stage);
  assert(attacks.includes('jet')&&attacks.includes('landBase')&&attacks.includes('air'));
  assert(attacks.lastIndexOf('jet')<attacks.indexOf('landBase')&&attacks.lastIndexOf('landBase')<attacks.indexOf('air'));
  assert(trace(asw,1).some(a=>a.stage==='landBase'&&a.phase==='asw'));
  assert(!trace(asw,1).some(a=>a.stage==='landBase'&&a.base===1));
  assert(Array.from(seeds,seed=>trace(ground,seed)).flat().some(a=>a.stage==='landBase'&&ground.prepared.foes[a.target].installation));
  const land=gold(multi,seeds,false),union=gold(fleet,seeds,false),groups=gold(fleet,seeds,true);
  assert.equal(Object.keys(baseCounts(multi.prepared,land,0)).length,12);
  assert(new Set(Array.from(seeds,(_,i)=>land[88*i+52])).size>1);
  assert.deepEqual(new Set(Array.from(seeds,(_,i)=>union[53*i+52])),new Set([1,2]));
  assert.equal(decodeSummary(fleet.prepared,groups)[0].aOrBetter,null);
  assert.equal(decodeSummary(fleet.prepared,groups)[0].enemyDamageTaken.length,12);
  for(const [i,seed] of seeds.entries()){
    assert.deepEqual(decode(fleet.prepared,fleet.options,union,i),battle.runScenario(fleet.prepared,battle.random(seed),fleet.options));
    assert.equal(land[88*i+53],3);assert.equal(land[88*i+54],3);
  }
});

test('one unrepresentable candidate routes the complete batch to JS; cancellation does not retry',async()=>{
  const [a,b]=cases(),seeds=vector(8);b.options={trace:[]};
  const result=await simulateMany({scenarios:[a,b],seeds,summary:false});
  assert.equal(result.backend,'js');assert.equal(result.fleets.length,2);
  assert.deepEqual(result.fleets[0].results[0],battle.runScenario(a.prepared,battle.random(0),a.options));
  await assert.rejects(simulateMany({scenarios:[a],seeds,signal:AbortSignal.abort()}),{name:'AbortError'});
});

if(dir){
  test('multi-fleet and reseed outputs equal JS on each backend, including partial groups and duplicate inputs',async()=>{
    const simple=cases().slice(0,3),advanced=[...jetCases(),...advancedBaseCases(),...capitalGroundCases()];
    const combined=enemyCombinedCases(),devices=await listDevices(dir);
    for(const args of [['--cpu','6'],...devices.map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const list of [[...simple,simple[0]],advanced,combined])for(const summary of [true,false]){
          const tables=list.map(table);
          for(const offset of [0,19,77]){
            const seeds=vector(65,offset);
            const outputs=await runner.runMany(tables,seeds,{summary});
            assert.equal(runner.lastTransfer.reseed,offset>0);
            for(const [i,c] of list.entries())assert.deepEqual(outputs[i],gold(c,seeds,summary),c.name);
          }
        }
        const mixed=[simple[0],advanced[0]],seeds=vector(63);
        const results=await runner.runMany(mixed.map(table),seeds);
        assert.deepEqual(results,mixed.map(c=>gold(c,seeds,true)));
        await runner.run(packet(table(simple[0]),seeds));
        await runner.runMany(mixed.map(table),seeds);assert(!runner.lastTransfer.reseed);
      }finally{assert.equal(await runner.close(),0);}
    }
  });
  test('bad GPU qualification discards all fleets; native CPU rechecks every input',async t=>{
    const scenarios=cases().slice(0,2),seeds=vector(65),run=Runner.prototype.runMany;
    let calls=0;
    t.mock.method(Runner.prototype,'runMany',async function(tables,seq,opts){
      if(!calls++){
        const rows=scenarios.map(c=>gold(c,seq,true));rows[1][8]++;return rows;
      }
      return run.call(this,tables,seq,opts);
    });
    const r=await simulateMany({dir,gpu:0,threads:2,seeds,scenarios});
    assert.equal(r.backend,'cpu');assert.match(r.failures[0].reason,/mismatch: 1/);
    assert.deepEqual(r.fleets,scenarios.map(c=>({groups:decodeSummary(c.prepared,gold(c,seeds,true))})));
  });
  test('native reader rejects stale residency, overlaps, malformed slot tables and invalid enemy dimensions',()=>{
    const seeds=vector(65),[a,b]=cases().map(table),{data,resident}=batch([a,b],seeds,true);
    const reseed=batch([a,b],seeds,true,resident).data;
    const reject=(...frames)=>{
      const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','2'],{input:Buffer.concat(frames.map(f=>Buffer.from(f.buffer))),timeout:5000});
      assert.equal(r.status,1);assert.match(r.stderr.toString(),/Invalid|resident|match/i);
    };
    reject(reseed);reject(data,packet(a,seeds),reseed);
    for(const pos of [4,5,6,7,8,data[8]+6]){const bad=data.slice();bad[pos]++;reject(bad);}
    const base=packet(table(advancedBaseCases()[0]),seeds),start=base[base[CONTROL+1]+20];
    for(const pos of [start,start+1,start+5,start+6,start+18]){const bad=base.slice();bad[pos]=0xffffffff;reject(bad);}
    const union=packet(table(enemyCombinedCases()[0]),seeds);
    for(const pos of [5,8,9,48,50]){const bad=union.slice();bad[pos]=0xffffffff;reject(bad);}
  });
}
