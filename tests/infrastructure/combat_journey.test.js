'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {scenarioPlan}=require('../../src/domain/combat/combat_battle');
const {dynamicAirCases}=require('../../tools/bench/dynamic-air-cases.cjs');
const {advancedBaseCases}=require('../../tools/bench/advanced-base-cases.cjs');
const {unionDayCases}=require('../../tools/bench/union-day-cases.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {routeMetrics}=require('../../native/combat/route_metrics.cjs');
const {routePacket,unpackRoute,summarizeSeries,summarizeRoute,HEADER,WIDE_STEP}=require('../../native/combat/route_packet.cjs');
const {routeBlocks}=require('../../native/combat/route_blocks.cjs');
const {routeBatches}=require('../../native/combat/route_batch.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR,seeds=[0,123,0xffffffff,123],size=64;
function fixture({prepared},swap=false){
  const p=structuredClone(prepared);
  p.allies.forEach((s,i)=>s.condition=[19,29,32,49,50,53][i]);
  const steps=['A','B'].map((id,i)=>{
    const prep=structuredClone(p),fuel=i?.65:1,ammo=i?.45:1;
    if(i&&swap){
      const waves=prep.landBase.waves;
      prep.landBase.waves=waves.slice(2).concat(waves.slice(0,2));
    }
    return {id,prep,plan:scenarioPlan(prep),ammo,supplyBefore:{fuel,ammo},fuelByShip:p.allies.map(()=>fuel),
      target:!!i,alternatives:[]};
  });
  const context={fleet:p.allies,path:['A','B'],steps};
  const request=routePacket(context,seeds[0],size*seeds.length,null,{seeds,size,paged:true});
  assert(request);assert.equal(request.data[1],2);
  const gold=seeds.map(seed=>routeReference(context,seed,size));
  const expected={probe:gold[0],metrics:gold.map(rows=>routeMetrics(context,rows))};
  return {request,gold:gold.flat(),expected};
}
function inputs(){
  const dynamic=dynamicAirCases(),union=unionDayCases().find(c=>c.name==='union-base-salvo');
  const high=structuredClone(dynamic[10]);high.prepared.foes[0].hp=10016;
  const grouped=structuredClone(dynamic[7]);grouped.prepared.foes[0].hp=65535;
  grouped.prepared.foes[7].hp=10000;
  return [fixture(dynamic[1],true),fixture(grouped,true),fixture(high,true),fixture(union,true),
    fixture(advancedBaseCases()[0],true),fixture(dynamic[16],true)];
}
test('advanced journeys retain actual damage, spent salvos, base identities and enemy escort HP',()=>{
  const rows=inputs();
  assert(rows[1].gold.some(j=>j.steps[0].result.enemyHp[7]>1023));
  assert(rows[2].gold.some(j=>j.steps[0].result.enemyHp[0]>1023));
  assert(rows[3].gold.some(j=>j.steps[1]?.ammoByShip?.[0]<.9));
  assert(rows[4].gold.some(j=>j.steps[1]&&Object.keys(j.steps[1].baseCounts).length===12));
  for(const {request,gold} of rows){
    const frame=routeBlocks(request);assert(frame&&frame.data.length<request.data.length);
    assert.deepEqual(gold.slice(64,128),gold.slice(192,256));
  }
});
if(dir){
  test('one device journey covers split waves, combined sorties and high-HP ground, including replay and blocks',async()=>{
    const cases=inputs();
    for(const args of [['--cpu','6'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const {request,gold,expected} of cases){
          const full=await runner.runRoute(request);
          assert.deepEqual(unpackRoute(request,full),gold);
          const words=await runner.runRoute(request,{compact:true,resident:true});
          assert.deepEqual(summarizeSeries(request,words,size),expected);
          assert.deepEqual(await runner.runRoute(request,{compact:true,resident:true}),words);
          assert(runner.lastTransfer.reseed);
          const blocked=await runner.runRoutes(routeBlocks(request));
          assert.deepEqual(summarizeSeries({...request,owner:1},blocked,size),expected);
        }
        for(const frame of routeBatches(cases.map(c=>c.request))){
          const out=await runner.runRoutes(frame);
          for(const {request,owner,offset,length} of frame.members)
            assert.deepEqual(summarizeSeries({...request,owner},out.subarray(offset,offset+length),size),cases[owner-1].expected);
        }
      }finally{await runner.close();}
    }
  });
  test('journey reader checks unflown markers, enemy slot counts and night targets beyond the prefix',async()=>{
    const {request}=fixture(dynamicAirCases()[7],true),runner=new Runner(dir,['--cpu','2']);
    try{
      const words=await runner.runRoute(request,{compact:true,resident:true});
      const tail=64*2*WIDE_STEP;
      for(const [at,value,reason] of [[52,0,/night target/],[53,63,/skipped wave/],[65,257,/enemy aircraft/],
        [tail+31,3,/night target/],[tail+28,63,/skipped wave/]]){
        const bad=words.slice();bad[at]=value;
        assert.throws(()=>summarizeSeries(request,bad,size),reason);
      }
    }finally{await runner.close();}
  });
  test('invalid sparse overlays, flight mappings, size tags and block references stop at the reader',()=>{
    const {request}=fixture(dynamicAirCases()[7],true),{data}=request;
    const reject=input=>{
      const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input,timeout:8000,windowsHide:true});
      assert.equal(r.status,1);assert.equal(r.stdout.length,0);assert.match(r.stderr.toString(),/Invalid/);
    };
    const start=data[HEADER]+data[HEADER+1],appendix=start+data[start+4];
    for(const [pos,value] of [[1,1],[start,4],[start+1,6],[start+4,0xffffffff],[appendix,12],
      [appendix+1,data[appendix]],[19,19],[HEADER+2,0]]){
      const bad=data.slice();bad[pos]=value;reject(bad);
    }
    const frame=routeBlocks(request).data;
    for(const [i,value] of [[4,0xffffffff],[5,0],[5,0x80000004],[6,0xffffffff],[3,1]]){
      const bad=frame.slice();bad[i]=value;reject(bad);
    }
    const empty=new Uint32Array(WIDE_STEP*request.samples*2);
    assert.throws(()=>summarizeRoute(request,empty,64,true),/length/);
  });
}
