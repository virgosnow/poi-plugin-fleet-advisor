'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {evaluateRouteSeeds}=require('../../src/domain/combat/route_estimate');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {evaluateSeries,prepareSeries}=require('../../native/combat/route_series.cjs');
const {STEP,compactWords}=require('../../native/combat/route_packet.cjs');
const {reference}=require('../../native/combat/reference.cjs');
const {Runner}=require('../../native/combat/runner.cjs');
const {victoryStats}=require('../../native/combat/victory.cjs');
const dir=process.env.FA_COMBAT_DIR;

function fixture(samples,index=1){
  const c=routeCases()[index];
  Object.assign(c.options,{samples,now:()=>0});
  return c;
}
function expected({store,scheme,profile,options},seeds){
  return evaluateRouteSeeds(store,scheme,profile,options,seeds,{includeThreats:false}).map(({elapsedMs,...result})=>result);
}
function env(runner){return {acquire:()=>runner,assessment:true,aggregate:true,stats:victoryStats()};}

test('assessment accepts only fixed comparison budgets; unsupported requests never dispatch',async()=>{
  const c=fixture(32),e=env();
  e.acquire=()=>assert.fail('unexpected dispatch');
  for(const samples of [null,0,31,33,128,1024,4096]){
    c.options.samples=samples;
    await assert.rejects(evaluateSeries(c,[7],e),{unsupported:'budget'});
  }
  c.options.samples=32;
  await assert.rejects(evaluateSeries(c,[7],{...e,assessment:false}),{unsupported:'budget'});
  for(const extra of [{checkpoints:{}},{adaptive:true},{_singleBranch:true}]){
    await assert.rejects(evaluateSeries({...c,options:{...c.options,...extra}},[7],e),err=>!!err.unsupported);
  }
  assert.equal(e.stats.frames,0);
});

// A one-node conditional reading fits entirely in the detail prefix for one
// or two screening seeds. Wrap independent JS battle rows as a wave member.
function screeningReply({data,start,rows,context,samples},owner){
  assert.equal(context.steps.length,1);assert.equal(context.samples,32);
  assert.equal(samples,data[3]);assert(samples===32||samples===64);
  const words=new Uint32Array(compactWords(samples,1));
  const conditions=context.fleet.map(ship=>ship.condition);
  for(let i=0;i<samples;i++){
    const pos=start+i*4,k=data[pos+1],{p,choice}=rows[k],at=i*STEP;
    words.set(reference(p,{conditions,engagement:choice.engagement},[data[pos]]),at);
    words[at+38]=i;words[at+39]^=1^(owner<<8);words.set(conditions,at+40);words[at+46]=k;
  }
  return words;
}

test('32-wide wave replays distinct streams, verifies owner and accounts only the physical exchange',async()=>{
  const c=fixture(32),runner={fail:assert.fail,lastTransfer:{sent:99,received:99}},e=env(runner);
  c.profile.routePaths=[{nodes:['C']}];
  let accepted=0;
  for(const seeds of [[7],[7,19]]){
    const first=seeds.length===1;
    c.options.samples=first?undefined:32;
    e.wave=async({request,plan,runner:actual,options})=>{
      assert.equal(actual,runner);assert.equal(plan,null);assert(options.timeoutMs>0);
      assert.equal(request.samples,32*seeds.length);
      return {words:screeningReply(request,3),owner:3,accept:async()=>{accepted++;},reject:assert.fail,
        transfer:first?{frames:1,exchangeMs:5,sent:11,received:13}:{frames:0,exchangeMs:0,sent:0,received:0}};
    };
    const results=await evaluateSeries(c,seeds,e);
    assert.deepEqual(results,expected(c,seeds));
    assert(results.every(r=>!('sVictories' in r.diagnostics.nodes[0])&&'sVictories' in r.diagnostics.target));
  }
  assert.equal(accepted,2);
  assert.deepEqual([e.stats.frames,e.stats.exchangeMs,e.stats.sentBytes,e.stats.receivedBytes],[1,5,11,13]);
});

test('a malformed wave or altered second seed rejects the member before acceptance',async()=>{
  const c=fixture(32);c.profile.routePaths=[{nodes:['C']}];
  for(const corrupt of ['identity','replay']){
    let rejected,failed;
    const e=env({fail:error=>{failed=error;}});
    e.wave=async({request})=>{
      const words=screeningReply(request,1);
      if(corrupt==='replay')words[32*STEP+12]++;
      return {words,owner:corrupt==='identity'?2:1,transfer:{frames:1,exchangeMs:0,sent:1,received:1},
        accept:assert.fail,reject:error=>{rejected=error;}};
    };
    await assert.rejects(evaluateSeries(c,[7,19],e),error=>error===rejected&&
      (corrupt==='identity'?error===failed&&/identity/.test(error.message):error.unsupported==='prefixMismatch'));
  }
});

if(dir){
  test('real CPU comparisons preserve complete JS readings at 32/64/256 for single and repeated seeds',async()=>{
    const r=new Runner(dir,['--cpu','2']);
    try{
      for(const size of [32,64,256])for(const seeds of [[19],[7,0xffffffff,7]]){
        const c=fixture(size,4),e=env(r);
        const actual=await evaluateSeries(c,seeds,e);
        assert.deepEqual(actual,expected(c,seeds));
        assert.equal(e.stats.summaryFrames,Number(size===64&&seeds.length>1));
        assert.equal(e.stats.frames,1);
        assert.equal(actual[0].samples,size);
      }
    }finally{await r.close();}
  });
  test('assessment preserves optional victory counters, objective groups and weighted branches; legacy forces victories',async t=>{
    const c=fixture(64),seeds=[7,19];
    c.profile.routePaths=[{nodes:['A','C']},{nodes:['B','C']}];
    c.profile.mapPreview.nodes.push({id:'B'});
    t.mock.method(require('../../src/domain/routes/route_plans'),'planningPath',(_,nodes)=>({chance:{probability:nodes[0]==='A'?.8:.2}}));
    Object.assign(c.options,{objectiveEnemyIds:[1502],objectiveEnemyGroups:{escorts:[1502,1533]}});
    const r=new Runner(dir,['--cpu','2']);
    try{
      for(const flag of [false,true]){
        c.options.recordNodeVictories=flag;
        const results=await evaluateSeries(c,seeds,env(r));
        assert.deepEqual(results,expected(c,seeds));
        assert.equal(results[0].diagnostics.branches.length,2);
        assert.equal('sVictories' in results[0].diagnostics.nodes[0],flag);
      }
      const gold=expected(c,seeds);c.options.recordNodeVictories=false;
      assert(prepareSeries(c,7).paths[0].context.recordNodeVictories);
      assert.deepEqual(await evaluateSeries(c,seeds,{...env(r),assessment:false}),gold);
    }finally{await r.close();}
  });
}
