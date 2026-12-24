'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {cases}=require('../../tools/bench/combat-cases.cjs');
const {MAGIC,SUMMARY_MAGIC,STRIDE,compile,packet}=require('../../native/combat/packet.cjs');
const {summarize,validateSummary,decodeSummary,WORDS}=require('../../native/combat/summary.cjs');
const {Runner,simulateBatch,listDevices}=require('../../native/combat/runner.cjs');
const {reference}=require('../../native/combat/reference.cjs');
const dir=process.env.FA_COMBAT_DIR;
const seedsFor=n=>Uint32Array.from({length:n},(_,i)=>Math.imul(i,0x9e3779b1));
function gold({prepared,options},seeds){
  return summarize(prepared,reference(prepared,options,seeds),seeds,options);
}

test('FAS1 keeps pre-battle stops separate from severe victories and counts damage from actual starting HP',()=>{
  const prepared={allies:[{hp:40,initialHp:40}],foes:Array.from({length:3},()=>({hp:20}))};
  const seeds=seedsFor(4),detail=new Uint32Array(STRIDE*4);
  // Stopped, S with severe damage, A with flagship afloat, no enemy sunk.
  for(const [i,[hp,a,b,c]] of [[10,20,20,20],[9,0,0,0],[20,15,0,0],[21,20,20,20]].entries()){
    detail[i*STRIDE]=hp;detail.set([a,b,c],i*STRIDE+6);
    detail[i*STRIDE+30]=Number(hp<=10);detail[i*STRIDE+31]=Number(!i);
  }
  const stats=summarize(prepared,detail,seeds,{initialHp:[21]});
  assert.deepEqual(decodeSummary(prepared,stats),[{start:0,samples:4,stopped:1,visits:3,severe:1,
    sVictories:1,aOrBetter:2,flagshipSunk:1,zeroSunk:1,ownDamageTaken:[13],enemyDamageTaken:[25,40,40],threeOrMoreSevere:0}]);
});

test('FAS1 validates tail sizes, seed order, tags, counts, and health bounds',()=>{
  const c=cases()[1],seeds=seedsFor(65),compiled=compile(c.prepared,c.options),words=gold(c,seeds);
  const initial=Array.from({length:12},(_,i)=>compiled[9+5*i]);
  assert.equal(packet(compiled,seeds,{summary:true})[0],SUMMARY_MAGIC);
  assert.equal(packet(compiled,seeds)[0],MAGIC);
  assert.deepEqual(decodeSummary(c.prepared,words).map(g=>[g.start,g.samples]),[[0,64],[64,1]]);
  validateSummary(words,seeds,initial);
  for(const [index,bad] of [[0,63],[2,0],[4,65],[5,65],[6,65],[7,65],[8,65535],[13,1],[20,65],
    [21,words[21]^1],[22,64],[23,MAGIC],[WORDS,64],[WORDS+22,0]]){
    const invalid=words.slice();invalid[index]=bad;
    assert.throws(()=>validateSummary(invalid,seeds,initial),/Invalid/);
  }
  assert.throws(()=>validateSummary(words,seeds.slice().reverse(),initial),/Invalid/);
  assert.throws(()=>validateSummary(words.slice(0,-1),seeds,initial),/Incomplete/);
  assert.throws(()=>summarize(c.prepared,new Uint32Array(STRIDE),seeds),/Incomplete/);
});

test('summary fallback verifies its own mode and never counts unsupported mechanics as native visits',async()=>{
  const c=cases()[3],seeds=seedsFor(1025),settings={...c,summary:true,seeds,threads:null};
  const js=await simulateBatch(settings);
  assert.equal(js.backend,'js');assert.deepEqual(js.groups,decodeSummary(c.prepared,gold(c,seeds)));
  const unsupported=await simulateBatch({...settings,options:{smokeLevel:1,trace:[]}});
  assert.equal(unsupported.groups,undefined);assert.equal(unsupported.results.length,seeds.length);
  const controller=new AbortController(),pending=simulateBatch({...settings,signal:controller.signal});
  controller.abort();await assert.rejects(pending,{name:'AbortError'});
});

if(dir){
  test('same native stream alternates detail and summary, including partial groups, stopped fleets and duplicate seeds',async()=>{
    const devices=await listDevices(dir);
    const all=cases(),stopped=structuredClone(all[0]);stopped.options.initialHp=[7,30];
    for(const args of [['--cpu','6'],...devices.map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const c of [...all,stopped]){
          const table=compile(c.prepared,c.options);
          for(const count of [1,31,63,64,65,127,128,129,513]){
            const seeds=seedsFor(count);seeds[count-1]=0;
            const actual=await runner.run(packet(table,seeds,{summary:true}));
            assert.deepEqual(actual,gold(c,seeds));
            const detail=await runner.run(packet(table,seeds));
            assert.deepEqual(actual,summarize(c.prepared,detail,seeds,c.options));
            if(c===stopped)for(const g of decodeSummary(c.prepared,actual)){
              assert.equal(g.stopped,g.samples);assert.equal(g.visits,0);assert.equal(g.severe,0);
            }
          }
        }
      }finally{assert.equal(await runner.close(),0);}
    }
  });
  test('a wrong but well-sized GPU summary probe triggers a complete CPU rerun',async t=>{
    const c=cases()[0],seeds=seedsFor(65),original=Runner.prototype.run;
    let calls=0;
    t.mock.method(Runner.prototype,'run',async function(input,opts){
      assert.equal(input[0],SUMMARY_MAGIC);
      if(!calls++){
        const wrong=gold(c,seeds.slice(0,64));wrong[8]++;return wrong;
      }
      return original.call(this,input,opts);
    });
    const result=await simulateBatch({...c,dir,seeds,gpu:0,threads:2,summary:true});
    assert.equal(result.backend,'cpu');assert.match(result.failures[0].reason,/summary self-test/);
    assert.deepEqual(result.groups,decodeSummary(c.prepared,gold(c,seeds)));
  });
}
