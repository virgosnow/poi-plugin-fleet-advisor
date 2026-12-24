'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {dynamicAirCases}=require('../../tools/bench/dynamic-air-cases.cjs');
const battle=require('../../src/domain/combat/combat_battle');
const {compile,packet,baseKeys,CONTROL,strideFor}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {summarize}=require('../../native/combat/summary.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {arrivalPacket,runArrivals}=require('../../native/combat/arrival.cjs');
const {advancedSeries}=require('../../native/combat/route_steps.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {routeMetrics}=require('../../native/combat/route_metrics.cjs');
const dir=process.env.FA_COMBAT_DIR;
const seeds=Uint32Array.from({length:257},(_,i)=>Math.imul(i+1,0x9e3779b1));
const cases=dynamicAirCases();
function arrivals(p){
  const morale=[19,20,28,29,32,33,49,50,52,53,100];
  return Array.from(seeds.subarray(0,67),(seed,i)=>({choice:{seed},state:{used:i%2===0,
    conditions:p.allies.map((s,j)=>morale[(i+j)%morale.length]),hp:p.allies.map((s,j)=>Math.max(1,s.hp-(i+j)%11)),
    counts:p.landBase?Object.fromEntries(baseKeys(p).map((key,j)=>[key,(i+j)%5])):{}}}));
}
function scenario({prepared,options},state,seed){
  const baseCounts={...state.counts};
  const result=battle.runScenario(prepared,battle.random(seed),{...options,conditions:state.conditions,initialHp:state.hp,
    specialUsed:state.used,landBaseState:{counts:baseCounts}});
  return {result,baseCounts};
}
test('real slot mappings change fleet air control, enemy launch eligibility and combined interception',()=>{
  for(const i of [1,7,10]){
    const {prepared:p,options}=cases[i],states=new Set(),launches=new Set();
    for(const seed of seeds){
      const trace=[];battle.runScenario(p,battle.random(seed),{...options,trace});
      states.add(trace.find(a=>a.phase==='airControl').state);
      launches.add(trace.filter(a=>a.phase==='airDefense').length);
    }
    assert(states.size>=2);if(i!==7)assert(launches.size>=2);
    if(i===1)assert(launches.has(0));
    assert.equal(strideFor(p),i===7?101:88);
  }
});
test('unverified slot mappings and overfilled arrivals cannot be simulated',()=>{
  const p=structuredClone(cases[1].prepared);p.landBase.routeCounts=true;
  const rows=arrivals(p);rows[0].state.counts[baseKeys(p)[0]]=19;
  assert.equal(arrivalPacket(p,cases[1].options,rows),null);
  const bad=structuredClone(p);bad.landBase.enemySlots=bad.landBase.enemySlots.filter(s=>s.type!==7);
  assert.equal(compile(bad),null);
  p.enemyDay.slots[0].recon=true;assert.equal(compile(p),null);
});
if(dir){
  test('jets, bases, ground, enemy combined, raids and changing arrival states agree on CPU and every GPU',async()=>{
    const fixtures=cases.map(c=>{
      const {prepared:p,options}=c,table=compile(p,options);assert(table,c.name);
      const gold=reference(p,options,seeds),rows=arrivals(p);
      const expected=rows.map(({state,choice})=>scenario(c,state,choice.seed));
      return {c,table,gold,rows,expected};
    });
    for(const args of [['--cpu','6'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const {c,table,gold,rows,expected} of fixtures){
          const {prepared:p,options}=c;
          assertMatch(gold,await runner.run(packet(table,seeds)),c,seeds);
          assert.deepEqual(await runner.run(packet(table,seeds,{summary:true})),summarize(p,gold,seeds,options));
          const prepared=p.landBase?{...p,landBase:{...p.landBase,routeCounts:true}}:p;
          const results=await runArrivals(runner,prepared,options,rows);
          assert(results,c.name);
          for(const [i,row] of results.entries())assert.deepEqual(row,expected[i],`${c.name} index ${i}`);
        }
      }finally{await runner.close();}
    }
  });
  test('high-HP surface flagships retain scratch damage and landing craft carriers can fight',async()=>{
    const {groundAirCase}=require('../../tools/bench/ground-air-cases.cjs');
    const rows=[groundAirCase('7-5','T',4),groundAirCase('5-6','Z',4),structuredClone(cases[10])];
    rows[0].prepared.fleetAirDefense=null; // no attacking enemy aircraft at T
    rows[2].prepared.allies[5].stype=17;
    assert.deepEqual(rows.map(c=>c.prepared.foes[0].hp),[790,888,480]);
    for(const args of [['--cpu','6'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const c of rows){
          const t=compile(c.prepared,c.options);assert(t);
          const gold=reference(c.prepared,c.options,seeds);
          assertMatch(gold,await runner.run(packet(t,seeds)),c,seeds);
        }
      }finally{await runner.close();}
    }
    rows[0].prepared.foes[0].hp=1024;assert(compile(rows[0].prepared));
    rows[0].prepared.foes[0].hp=0x04000000;assert.equal(compile(rows[0].prepared),null);
  });
  test('paired arrivals with different prior damage and base losses share one dispatch per node',async()=>{
    const runner=new Runner(dir,['--cpu','6']);
    try{
      for(const i of [1,7,10]){
        const p=cases[i].prepared,stats={frames:0,exchangeMs:0};
        const context={fleet:p.allies,path:['X','Y'],steps:['X','Y'].map((id,k)=>({id,prep:p,plan:battle.scenarioPlan(p),
          alternatives:[],supplyBefore:{fuel:1,ammo:1},fuelByShip:p.allies.map(()=>1),ammo:1,target:k===1}))};
        const streams=[7,123],gold=streams.map(seed=>routeReference(context,seed,129));
        const actual=await advancedSeries(context,streams,129,{acquire:()=>runner,stats,maxGroups:1});
        assert.equal(stats.frames,2);assert.deepEqual(actual.probe,gold[0].slice(0,64));
        assert.deepEqual(actual.metrics,gold.map(journeys=>routeMetrics(context,journeys)));
      }
    }finally{await runner.close();}
  });
  test('corrupt slot sources, capacities, dynamic directories and packed arrival states fail before dispatch',()=>{
    function reject(data){
      const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input:data,windowsHide:true,timeout:10000});
      assert.equal(r.status,1);assert.equal(r.stdout.length,0);assert.match(r.stderr.toString(),/Invalid/);
    }
    for(const i of [1,7]){
      const {prepared:p,options}=structuredClone(cases[i]);p.landBase.routeCounts=true;
      const t=compile(p,options),pos=p.combined?t[48]&0xffffff:t[t[CONTROL+1]+21];
      const d=t[pos],start=d+8+t[d+5],data=packet(t,seeds.slice(0,1));
      for(const j of [pos,d,d+1,d+2,d+3,d+4,d+5,d+6,d+7,start,start+2,start+3,start+4,pos-1]){
        const bad=data.slice();bad[j]=0xffffffff;reject(bad);
      }
      const arrivalsFrame=arrivalPacket(p,options,arrivals(p)).data;
      for(const j of [3,4,5,6,arrivalsFrame[6]+1,arrivalsFrame[6]+2,arrivalsFrame[6]+8,arrivalsFrame[6]+14,arrivalsFrame[6]+26]){
        const bad=arrivalsFrame.slice();bad[j]=0xffffffff;reject(bad);
      }
    }
  });
}
