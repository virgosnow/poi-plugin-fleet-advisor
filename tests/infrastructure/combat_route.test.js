'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {evaluateRoute}=require('../../src/domain/combat/route_estimate');
const {COMPARISON}=require('../../src/domain/combat/forecast_samples');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const {MAGIC}=require('../../native/combat/packet.cjs');
const {reference}=require('../../native/combat/reference.cjs');
const {HEADER,STEP,routePacket,unpackRoute}=require('../../native/combat/route_packet.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {routeMetrics,assertRouteMetrics}=require('../../native/combat/route_metrics.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR,seed=0xffffffff;

function realRoute({name,store,scheme,profile,options}){
  const series={runs:new Map(),includeThreats:false},checkpoints={};
  const js=evaluateRoute(store,scheme,profile,{...options,now:()=>0,seed,samples:COMPARISON,checkpoints,
    recordNodeVictories:true,objectiveEnemyIds:[1502,1533,1529],objectiveEnemyGroups:{escorts:[1502,1533],heavy:[1529]}},series);
  assert.equal(js.status,'estimated',name);
  const context=series.runs.get(profile);
  return {name,context,js,checkpoint:checkpoints[context.path.join('>')]};
}

// Compile once per fixture, not once per device. Replay from the preparation,
// independently of the native tables and of evaluateRoute's saved observations.
let inputs,edges;
test.before(()=>{
  inputs=[...routeCases().map(realRoute),...edgeCases()].map(row=>{
    const {name,context}=row,samples=row.js?context.samples:129;
    const journeys=routeReference(context,seed,samples),request=routePacket(context,seed,samples);
    assert(request,name);
    return {...row,journeys,request,metrics:routeMetrics(context,journeys)};
  });
  edges=Object.fromEntries(inputs.filter(row=>!row.js).map(row=>[row.name,row]));
});

test('five fixed map paths reproduce public JS diagnostics and both checkpoint progress sums',()=>{
  const maps=inputs.filter(row=>row.js);
  assert.equal(maps.length,5);
  for(const {name,js,metrics,checkpoint,journeys} of maps){
    assertRouteMetrics(metrics,js);
    for(const key of ['objectiveProgress','squaredProgress','batches'])assert.deepEqual(metrics[key],checkpoint[key],name);
    assert(metrics.target.objective.seen>0&&metrics.target.severe>0,name);
    assert.equal(metrics.target.visits,metrics.journeys.completed,name);
    assert(journeys.some(j=>j.stoppedBeforeTarget&&j.steps.length<metrics.nodes.length),name);
    assert.deepEqual(new Set(journeys.flatMap(j=>j.steps.map(s=>s.engagement))),new Set([.6,.8,1,1.2]),name);
  }
});

test('FAP1 preserves sample-major node seeds, selected rows, starting HP and morale',()=>{
  assert.equal(HEADER,31);assert.equal(STEP,48);
  for(const {name,context:{steps,fleet},request,journeys} of inputs){
    const {data,start,rows}=request;
    assert.deepEqual([...data.slice(0,7)],[0x46415031,1,data.length,journeys.length,steps.length,fleet.length,rows.length],name);
    assert.deepEqual([...data.slice(7,7+fleet.length)],fleet.map(s=>s.initialHp));
    assert.deepEqual([...data.slice(13,13+fleet.length)],fleet.map(s=>s.condition));
    assert.equal(start,HEADER+5*rows.length);
    assert.equal(data[HEADER],start+4*steps.length*journeys.length);
    for(const [i,journey] of journeys.entries())for(const [k,entry] of journey.steps.entries()){
      const pos=start+4*(i*steps.length+k),row=rows[data[pos+(entry.ammoByShip?2:1)]];
      // Rows are shared across seeds; the seed belongs to the choice vector.
      assert.equal(data[pos],entry.seed,name);assert.equal(row.k,k,name);
      for(const key of ['variant','engagement','smokeLevel'])assert.equal(row.choice[key],entry[key],name);
      assert.deepEqual(row.ammoByShip,entry.ammoByShip,name);
    }
  }
});

test('salvo ammunition and split land-base losses carry forward only inside a journey',()=>{
  const salvo=edges['yamato-salvo-ammo'].journeys;
  assert(salvo.some(({steps:[a,b]})=>a.result.specialUsed&&!b.result.specialAmmoCost&&b.ammoByShip[0]<b.ammoByShip[5]));
  assert(salvo.some(({steps:[a,b]})=>!a.result.specialUsed&&b.ammoByShip===null&&b.result.specialAmmoCost));
  const base=edges['lbas-split'].journeys;
  assert(base.some(({steps:[a,b]})=>b&&a.baseCounts['1:4:102']<18&&b.baseCounts['1:4:102']<a.baseCounts['1:4:102']));
  for(const {steps:[a,b]} of base)if(b){
    assert.deepEqual(b.initialHp,a.result.ownHp);assert.notDeepEqual(b.conditions,a.conditions);
    for(const key of ['1:1:101','1:4:102'])assert(b.baseCounts[key]<=a.baseCounts[key]);
  }
});

test('smoke and enemy draws cover each variant and both night decisions',()=>{
  const {journeys,metrics:{target}}=edges['smoke-enemy-distribution'],last=journeys.map(j=>j.steps.at(-1));
  assert.deepEqual(new Set(last.map(s=>s.smokeLevel)),new Set([0,1,2]));
  assert.deepEqual(new Set(last.map(s=>s.result.followupNight)),new Set([true,false]));
  assert.deepEqual(target.encounters.map(e=>e.share),[1/6,2/6,3/6]);
  for(const [i,e] of target.encounters.entries()){
    const visits=last.filter(s=>s.variant===i+1);
    assert(visits.length);assert.equal(e.visits,visits.length);
    assert.equal(e.sVictories,visits.filter(s=>s.result.ownHp.every(Boolean)&&!s.result.enemyHp.some(Boolean)).length);
  }
});

test('a pre-battle stop is not a target visit; only newly damaged escorts can finish the passive final leg',()=>{
  const stop=edges['pre-battle-stop'].metrics;
  assert.equal(stop.nodes[0].visits,stop.journeys.samples);assert.equal(stop.journeys.completed,0);
  assert.equal(stop.target.visits,0);assert.equal(stop.target.flagshipDamage,null);
  const {metrics,context,journeys}=edges['1-6-terminal-exit'];
  const {completed,escortArrivals,stoppedBeforeTarget}=metrics.journeys;
  assert.equal(metrics.target,null);assert(escortArrivals>0&&stoppedBeforeTarget>0);
  assert.equal(metrics.nodes[0].severe,escortArrivals+stoppedBeforeTarget);
  assert.equal(metrics.objectiveProgress,completed);
  for(const {steps:[{result:r}],completed,reachedTarget} of journeys){
    assert(!reachedTarget);
    assert.equal(completed,r.ownHp.every(Boolean)&&r.ownHp[0]*4>context.fleet[0].hp);
  }
});

test('invalid sizes, ambiguous paths, mismatched hulls and inconsistent histories fail closed',()=>{
  const {context,journeys}=edges['lbas-split'],[first,last]=context.steps;
  for(const n of [0,1.5,16385])assert.throws(()=>routePacket(context,seed,n),RangeError);
  assert.throws(()=>routePacket(context,NaN,1),RangeError);
  for(const change of [{branchUncertain:true},{steps:[]},{steps:Array(13).fill(first)},
    {steps:[last,first]},{fleet:[{...context.fleet[0],condition:101}]},
    {steps:[{...first,prep:{...first.prep,allies:first.prep.allies.slice().reverse()}}]}])
    assert.equal(routePacket({...context,...change},seed,1),null);
  assert.throws(()=>routeMetrics(context,[]),/No route samples/);
  assert.throws(()=>routeMetrics(context,[{...journeys[0],completed:false}]),/Inconsistent route completion/);
});

test('JS decoder rejects corrupt identities, state, HP, aircraft and nonzero steps after retreat',()=>{
  // This seed retreats at A. Wrap an independent FAC1 result in a two-step
  // response, leaving B zero, so the decoder is exercised even without a build.
  const {context}=edges['lbas-split'],request=routePacket(context,23756,1);
  const expected=routeReference(context,23756,1),[a]=expected[0].steps;
  assert(a.result.severe);
  const words=new Uint32Array(2*STEP);
  words.set(reference(context.steps[0].prep,{conditions:a.conditions,initialHp:a.initialHp},[a.seed]));
  words[39]=MAGIC^1;words.set(a.conditions,40);
  assert.deepEqual(unpackRoute(request,words),expected);
  assert.throws(()=>unpackRoute(request,words.subarray(1)),/output length/);
  for(const [pos,value,error] of [
    ...[37,38,39,46,47].map(i=>[i,words[i]^1,/identity/]),[30,2,/identity/],
    [40,101,/state/],[31,3,/state/],[31,4,/state/],[31,2,/state/],
    [0,a.initialHp[0]+1,/HP/],[6,0xffffffff,/HP/],[30,0,/HP/],
    [31,words[31]|(63<<8),/aircraft/],[STEP,1,/after retreat/]
  ]){
    const bad=words.slice();bad[pos]=value;
    assert.throws(()=>unpackRoute(request,bad),error,`word ${pos}`);
  }
});

if(dir){
  test('one and six CPU threads and every visible GPU match all JS journeys and aggregate metrics',async()=>{
    const devices=await listDevices(dir),serial=new Map();
    for(const args of [['--cpu','1'],['--cpu','6'],...devices.map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const {name,context,request,journeys,metrics} of inputs){
          const words=await runner.runRoute(request),actual=unpackRoute(request,words),label=`${args.join(' ')} ${name}`;
          for(const [i,j] of journeys.entries())assert.deepEqual(actual[i],j,`${label} sample ${i}`);
          assert.deepEqual(routeMetrics(context,actual),metrics,label);
          // Also compare the RNG and phase fingerprints not exposed by decode.
          if(serial.has(name))assert.deepEqual(words,serial.get(name),label);
          else serial.set(name,words);
        }
      }finally{await runner.close();}
    }
  });
  test('native reader rejects malformed FAP1 headers, choices, node tables and land-base appendices',()=>{
    const {data,start}=edges['lbas-split'].request,node=data[HEADER],base=node+4*data[HEADER+1];
    assert(data[HEADER+2]>0);
    for(const [pos,value] of [[1,2],[4,13],[5,7],[6,513],[7,0xffffffff],[13,101],[19,17],
      [start+1,data[6]],[start+2,data[6]],[start+3,data[6]],
      [HEADER,node+1],[HEADER+1,67],[HEADER+2,0],[HEADER+3,3],[HEADER+4,2],[node,0],[node+6,0],
      [base,12],[base+1,data[base]],[base+4,1],[base+9,2]]){
      const input=data.slice();input[pos]=value;
      const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input,timeout:5000,windowsHide:true});
      assert.equal(r.status,1,`word ${pos}`);assert.equal(r.stdout.length,0);assert.match(r.stderr.toString(),/Invalid frame/);
    }
  });
}
