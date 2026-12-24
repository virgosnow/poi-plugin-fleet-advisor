'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const {evaluateRouteSeeds}=require('../../src/domain/combat/route_estimate');
const {victorySeeds,sampleOutcome}=require('../../src/recommendation/boss_victory');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {prepareSeries,evaluateSeries}=require('../../native/combat/route_series.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {routeTemplates}=require('../../native/combat/route_templates.cjs');
const {routePacket}=require('../../native/combat/route_packet.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {routeMetrics}=require('../../native/combat/route_metrics.cjs');
const {advancedSeries}=require('../../native/combat/route_steps.cjs');
const dir=process.env.FA_COMBAT_DIR;
function fixture(i){
  const c=structuredClone(routeCases()[i]);
  c.options={...c.options,now:()=>0,recordNodeVictories:true,samples:64};
  return c;
}
function branches(t){
  const c=fixture(1);
  // Synthetic fork tests the same branch policy as the JS route suite; never
  // use this mock to assert real map connectivity.
  c.profile.routePaths=[{nodes:['A','C']},{nodes:['B','C']}];
  c.profile.mapPreview.nodes.push({id:'B'});
  t.mock.method(plans,'planningPath',(_,nodes)=>({chance:{probability:nodes[0]==='A'?.8:.2}}));
  return c;
}
function env(runner){return {stats:{frames:0,prepareMs:0,exchangeMs:0,checkMs:0,branches:0,advanced:0},
  compiler:routeTemplates().compiler(),acquire:()=>runner};}
test('independent series restart node streams at each paired seed, unknown paths are not weighted',t=>{
  const c=branches(t),seeds=[7,19,7];
  const {paths}=prepareSeries(c,7);
  assert.deepEqual(paths.map(p=>p.probability),[.8,.2]);
  for(const {context} of paths){
    const all=routePacket(context,7,192,null,{seeds,size:64});
    for(const [i,seed] of seeds.entries()){
      const r=routePacket(context,seed,64);
      for(let j=0;j<64*context.steps.length;j++)assert.equal(all.data[all.start+(i*64*context.steps.length+j)*4],r.data[r.start+j*4]);
    }
    assert.throws(()=>routePacket(context,7,100,null,{seeds,size:64}),RangeError);
  }
  plans.planningPath.mock.mockImplementation(()=>({chance:{probability:null}}));
  assert.equal(prepareSeries(c,7),null);
});
test('unresolved enemy ASW retains its specific reason and never dispatches or counts as zero wins',async t=>{
  const battle=require('../../src/domain/combat/combat_battle'),prepare=battle.prepareBattle;
  t.mock.method(battle,'prepareBattle',(...args)=>({...prepare(...args),blockingReasonCodes:['enemyAswUnknown'],
    reasons:['synthetic ASW blocker']}));
  const c=fixture(1),stats={prepareMs:0};
  assert.equal(prepareSeries(c,7),null);
  await assert.rejects(evaluateSeries(c,[7],{stats,acquire:()=>assert.fail('unexpected dispatch')}),
    {unsupported:'enemyAswUnknown'});
  assert.equal(sampleOutcome(null,{},{}),null);
});
test('offline CPU chunks preserve complete candidates, duplicate seeds and bounded long dispatch reviews',()=>{
  const {chunks,parallelPool}=require('../../native/combat/victory_pool.cjs');
  const items=[33,32,8,130].flatMap((n,i)=>Array.from({length:n},(_,j)=>[i,j%7]));
  const jobs=chunks({items},i=>i<3?0:1);
  assert.deepEqual(jobs.map(j=>j.items.length),[33,40,64,64,2]);
  assert.deepEqual(jobs.flatMap(j=>j.items),items);
  assert.throws(()=>parallelPool({gpu:0,pool:true},{}),/row pool/);
});
if(dir){
  test('weighted path series retain each seed and branch including duplicate seeds on every backend',async t=>{
    const c=branches(t),seeds=[...victorySeeds(8),7,7];
    const gold=evaluateRouteSeeds(c.store,c.scheme,c.profile,c.options,seeds,{includeThreats:false});
    for(const args of [['--cpu','6'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const r=new Runner(dir,args);
      try{
        const native=await evaluateSeries(c,seeds,env(r));
        for(const [i,row] of native.entries()){
          assert.deepEqual(row.diagnostics,gold[i].diagnostics);assert.deepEqual(row.balance,gold[i].balance);
          const basis={paths:[['A','C'],['B','C']],probability:1,probabilities:{'A>C':.8,'B>C':.2}};
          const outcome=sampleOutcome(row.diagnostics,basis,{rank:'S',destination:'C'});
          const [a,b]=row.diagnostics.branches;
          assert.equal(outcome.wins,a.target.sVictories*.8+b.target.sVictories*.2);
        }
      }finally{await r.close();}
    }
  });
  test('real boss pilot returns original item order and only unsupported inputs go back to the pool',async()=>{
    const {createVictoryDriver}=require('../../native/combat/victory.cjs');
    const {runVictoryBatch}=require('../../src/recommendation/boss_victory');
    const c=fixture(1),option=plans.recommendedOptions('1-1').find(r=>r.id==='1-1-05');
    const report={valid:true,scheme:c.scheme,route:c.options.route};
    const basis={paths:[['A','C']],probability:.75},seeds=victorySeeds(8);
    const batch={kind:'boss-pilot',inputs:[{report,basis},{report:{...report,valid:false},basis}],
      option,goal:{destination:'C',rank:'S'},items:[...seeds.map(s=>[0,s]),[1,seeds[0]],[0,seeds[0]]]};
    const driver=createVictoryDriver({dir,threads:6}),fallback=[];
    try{
      const expected=runVictoryBatch(c.store,batch);
      const actual=await driver.run(c.store,batch,subset=>{
        fallback.push(...subset.items);return runVictoryBatch(c.store,subset);
      });
      assert.deepEqual(actual,expected);assert.deepEqual(fallback,[[1,seeds[0]]]);
      assert.equal(driver.stats.cpu,9);assert.equal(driver.stats.js,1);
      assert.equal(driver.stats.cpu+driver.stats.js,driver.stats.items);
    }finally{await driver.close();}
  });
  test('CPU lanes reuse the admitted workers, retain result order and drain before disposal',async()=>{
    const {parallelPool}=require('../../native/combat/victory_pool.cjs');
    const {victoryStats}=require('../../native/combat/victory.cjs');
    const {runVictoryBatch}=require('../../src/recommendation/boss_victory');
    const c=fixture(1),option=plans.recommendedOptions('1-1').find(r=>r.id==='1-1-05');
    const report={valid:true,scheme:c.scheme,route:c.options.route},basis={paths:[['A','C']],probability:.75};
    const inputs=[{report,basis},{report:{...report,valid:false},basis},{report,basis}];
    const items=[0,1,2,0].flatMap(i=>victorySeeds(8).map(s=>[i,s]));
    const batch={kind:'boss-pilot',inputs,option,goal:{destination:'C',rank:'S'},items};
    for(const build of [dir,__dirname]){
      const stats=victoryStats(),Pool=parallelPool({dir:build},stats),pool=new Pool(c.store,{size:2});
      const fallback=()=>assert.fail('unexpected wholesale fallback');
      try{
        const expected=runVictoryBatch(c.store,batch);
        assert.deepEqual(await pool.run(batch,fallback),expected);
        const workers=pool.workers.map(slot=>slot.worker);assert.equal(workers.length,2);
        assert.deepEqual(await pool.run(batch,fallback),expected);
        assert(pool.workers.every((s,i)=>s.worker===workers[i]));
        assert.equal(stats.items,64);assert.equal(stats.cpu,build===dir?48:0);
        assert.equal(stats.js,stats.items-stats.cpu);assert.equal(stats.batches,2);
        await pool.flush();
        // Close while both slots have work. Never publish a partial batch or
        // let a stop request replace a pending response in the parent slot.
        const pending=pool.run(batch,fallback);
        const rejected=assert.rejects(pending,/Incomplete victory dispatch/);
        await pool.dispose();await rejected;
      }finally{await pool.dispose();}
      assert.equal(pool.workers.length,0);
      await assert.rejects(pool.run(batch,fallback),/Closed/);
    }
  });
  test('adaptive extension and fixed forecasts match JS sample counts and objective sums',async()=>{
    const r=new Runner(dir,['--cpu','6']);
    try{
      for(const i of [0,1,2,3,4]){
        const c=fixture(i),seeds=[7,19];c.options.adaptive=true;c.options.samples=1024;
        const gold=evaluateRouteSeeds(c.store,c.scheme,c.profile,c.options,seeds,{includeThreats:false});
        const native=await evaluateSeries(c,seeds,env(r));
        for(const [j,row] of native.entries()){
          assert.equal(row.samples,gold[j].samples);assert.deepEqual(row.diagnostics,gold[j].diagnostics);
          assert.deepEqual(row.balance,gold[j].balance);
        }
      }
    }finally{await r.close();}
  });
  test('large route tables remain bounded on the wire and retain per-seed outcomes for tenders and oilers',async()=>{
    const {routeBatches}=require('../../native/combat/route_batch.cjs');
    const {summarizeSeries}=require('../../native/combat/route_packet.cjs');
    const c=fixture(4),seeds=[7,10,30,37];
    const {context}=prepareSeries(c,7).paths[0];
    // Exercise the hull roles of 2-2 / 6-3 and 5-5, not a routing assertion.
    for(const step of context.steps){
      step.prep.allies[4].stype=16;step.prep.allies[5].stype=22;
      step.plan=require('../../src/domain/combat/combat_battle').scenarioPlan(step.prep);
      // Integer armor rows no longer dominate the table. Keep the expanded
      // route above 16 MiB with more independently selected formations.
      step.alternatives=Array.from({length:20},()=>({prep:step.prep,plan:step.plan,formation:{},count:1,engagement:step.engagement}));
      step.distribution={rows:step.alternatives,total:step.alternatives.length};
    }
    const streams={seeds,size:64};
    assert.equal(routePacket(context,7,256,null,streams),null);
    const req=routePacket(context,7,256,null,{...streams,paged:true});
    const [frame]=routeBatches([req]);
    assert(req.data.byteLength>16*1024*1024&&frame.data.byteLength<=16*1024*1024);
    const gold=seeds.map(seed=>routeMetrics(context,routeReference(context,seed,64)));
    for(const args of [['--cpu','6'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        const words=await runner.runRoutes(frame);
        assert.deepEqual(summarizeSeries({...req,owner:1},words,64).metrics,gold);
      }finally{await runner.close();}
    }
  });
  test('advanced node execution inherits damage and morale without restarting retreated journeys',async()=>{
    const r=new Runner(dir,['--cpu','6']);
    try{
      const {scenarioPlan}=require('../../src/domain/combat/combat_battle');
      const fixtures=[require('../../tools/bench/enemy-combined-cases.cjs').enemyCombinedCases()[0],
        require('../../tools/bench/advanced-base-cases.cjs').advancedBaseCases()[0]];
      for(const {prepared:p} of fixtures){
        const context={fleet:p.allies,path:['X','Y'],steps:['X','Y'].map((id,k)=>({id,prep:p,plan:scenarioPlan(p),
          alternatives:[],supplyBefore:{fuel:1,ammo:1},fuelByShip:p.allies.map(()=>1),ammo:1,target:k===1}))};
        const gold=routeReference(context,17,65),actual=await advancedSeries(context,[17],65,env(r));
        assert(actual);assert.deepEqual(actual.probe,gold.slice(0,64));
        assert.deepEqual(actual.metrics[0],routeMetrics(context,gold));
      }
    }finally{await r.close();}
  });
}
