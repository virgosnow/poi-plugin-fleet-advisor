'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const {scenarioPlan}=require('../../src/domain/combat/combat_battle');
const {routePacket,compactWords,summarizeSeries}=require('../../native/combat/route_packet.cjs');
const {openingGroup}=require('../../native/combat/route_opening.cjs');
const {TAG,WAVE_TAG,HEADER,MAX_EXPANDED,MAX_OUTPUT,routeBatches,waveBatches}=require('../../native/combat/route_batch.cjs');
const {summaryPlan,summarizeNative}=require('../../native/combat/route_summary.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR;

function fixtures(samples){
  const [, {context:base},{context:smoke}]=edgeCases();
  const wide={...base,steps:base.steps.map(step=>{
    const foes=step.prep.foes.map((s,i)=>i?s:{...s,hp:1024}),prep={...step.prep,foes,enemyMain:foes};
    return {...step,prep,plan:scenarioPlan(prep)};
  })};
  const size=Math.min(samples,64),seeds=Array.from({length:samples/size},(_,i)=>[7,0,0xffffffff,7][i%4]);
  const make=(context,opening)=>routePacket(context,7,samples,null,{size,seeds,capture:true},opening);
  smoke.steps[0].shared=new Map();
  return {first:make(smoke),second:make(wide),suffix:opening=>make(smoke,opening),size,seeds};
}
const entry=(request,reduce=true)=>({data:request.data,plan:reduce?summaryPlan(request,64):null});

test('FAK2 counts labels and compressed pages in its budget, while offsets describe only pipe output',()=>{
  const {first,second}=fixtures(256),a=entry(first),b=entry(second,false);
  const [both]=waveBatches([a,b]),[single]=waveBatches([a]);
  assert.equal(both.data[0],WAVE_TAG);assert.equal(both.data[1],1);
  const length=compactWords(256,2,true);
  assert.deepEqual(both.members,[{owner:1,offset:0,length:a.plan.output},{owner:2,offset:a.plan.output,length}]);
  assert.equal(both.output,a.plan.output+length);
  const split=[...waveBatches([a,b],both.data.length-1)];
  assert.deepEqual(split.map(f=>f.members),[[both.members[0]],[{...both.members[1],offset:0}]]);
  assert.deepEqual(split[0].data,single.data);
  const [repeated]=waveBatches([a,a]);assert.equal(repeated.data[6],single.data[6]);
  const frames=[...waveBatches(Array(64).fill(a),single.data.length)];
  assert.deepEqual(frames.map(f=>f.members[0].owner),Array.from({length:64},(_,i)=>i+1));
  assert.throws(()=>[...waveBatches([a],single.data.length-1)],RangeError);
  assert.throws(()=>[...waveBatches(Array(65).fill(a))],RangeError);
  assert.throws(()=>[...waveBatches([a,entry(fixtures(32).first)])],/sample counts/);
  for(const change of [{encounters:17},{variants:new Uint32Array(0)},{output:a.plan.output+1}])
    assert.throws(()=>[...waveBatches([{data:a.data,plan:{...a.plan,...change}}])],/member/);
});

test('FAK2 splits on work and unreduced device output even when all pipe replies are small',()=>{
  const {second:{context}}=fixtures(64),samples=16384;
  for(const n of [1,6]){
    const steps=Array.from({length:n},(_,i)=>({...context.steps[0],id:String(i),target:i===n-1}));
    const req=routePacket({...context,steps,path:steps.map(s=>s.id)},7,samples,null,{size:64,seeds:Array(256).fill(7)});
    const a=entry(req),count=Math.min(524288/samples,Math.floor(MAX_OUTPUT/compactWords(samples,n,true)));
    assert(a.plan&&(count+1)*a.plan.output<MAX_OUTPUT&&(count+1)*a.data.length<MAX_EXPANDED);
    const frames=[...waveBatches(Array(count+1).fill(a))];
    assert.deepEqual(frames.map(f=>f.members.length),[count,1]);
    assert.equal(frames[1].members[0].owner,count+1);
  }
});

if(dir){
  test('FAK2 rejects malformed directories and labels, without enabling v3 on legacy FAK1',()=>{
    const {first,suffix}=fixtures(256),a=entry(first),{data}=waveBatches([a,a]).next().value;
    const reject=input=>{
      const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input,timeout:8000,windowsHide:true});
      assert.equal(r.status,1);assert.equal(r.stdout.length,0);assert.match(r.stderr.toString(),/Invalid|Incomplete/);
    };
    const labels=HEADER+10;
    for(const [at,value] of [[1,2],[3,64],[4,65],[5,MAX_EXPANDED+1],[8,0],[13,1],[13,65],[10,17],[11,513],
      [11,0],[labels,1],[labels+a.plan.variants.length-1,0],[labels+2*a.plan.variants.length,0xffffff]]){
      const bad=data.slice();bad[at]=value;reject(bad);
    }
    reject(data.subarray(0,-1));
    const states=new Uint32Array(256*13);
    for(let i=0;i<states.length;i+=13)states[i]=3;
    const req=suffix({skip:1,states,...first.boundaries[0]});
    assert.throws(()=>[...routeBatches([req])],/member/);
    const [frame]=waveBatches([entry(req,false)]),legacy=new Uint32Array(frame.data.length-2);
    legacy.set(frame.data.subarray(0,HEADER+3));legacy.set(frame.data.subarray(HEADER+5),HEADER+3);
    legacy[0]=TAG;legacy[2]=legacy.length;reject(legacy);
    req.data[req.start+256*4]=4;
    reject(waveBatches([entry(req,false)]).next().value.data);
  });

  test('CPU and OpenCL mixed waves match direct compact groups and bind both prefix and reduced tail to owner',async()=>{
    for(const args of [['--cpu','2'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const samples of [32,64,256,1024]){
          const {first,second,suffix,size,seeds}=fixtures(samples),group=openingGroup(seeds);
          const capture=size===64?group.capture(first,size,1):null;
          const direct=async(req,capture)=>summarizeSeries(req,await runner.runRoute(req,{compact:true,resident:true}),size,capture);
          const a=await direct(first,capture),b=await direct(second);
          const requests=[first,second,first,second],expected=[a,b,a,b];
          if(capture){
            capture.commit(a);
            const resumed=suffix(group.match(first.context,seeds,size).opening);
            assert.equal(resumed.data[1],3);requests.push(resumed,resumed);expected.push(a,a);
          }
          const entries=requests.map((req,i)=>entry(req,i!==1&&i!==5));
          assert.equal(!!entries[0].plan,samples>=128);
          const frames=[...waveBatches(entries)];assert.equal(frames.length,1);
          const [frame]=frames,words=await runner.runRoutes(frame);
          assert.equal(words.length,frame.output);assert.equal(runner.lastTransfer.received,(frame.output+4)*4);
          const parts=frame.members.map(({offset,length})=>words.subarray(offset,offset+length));
          for(const [i,{owner}] of frame.members.entries()){
            const req={...requests[i],owner},{plan}=entries[i];
            const result=plan?summarizeNative(req,parts[i],plan):summarizeSeries(req,parts[i],size);
            assert.deepEqual(result,expected[i],`${args} ${samples} member ${owner}`);
          }
          const {plan}=entries[0],req={...first,owner:1};
          if(plan){
            assert.throws(()=>summarizeNative(req,parts[2],plan),/identity/);
            const swapped=parts[0].slice();swapped.set(parts[2].subarray(plan.prefix),plan.prefix);
            assert.throws(()=>summarizeNative(req,swapped,plan),/summary/);
          }else assert.throws(()=>summarizeSeries(req,parts[2],size),/identity/);
          await direct(second);assert(!runner.lastTransfer.reseed);
        }
      }finally{await runner.close();}
    }
  });
}
