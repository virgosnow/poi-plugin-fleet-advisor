'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{spawnSync}=require('node:child_process');
const {routeCases,routeCandidates}=require('../../tools/bench/route-cases.cjs');
const {routeBatches,PAGE,HEADER,MAX_EXPANDED}=require('../../native/combat/route_batch.cjs');
const {routeTemplates}=require('../../native/combat/route_templates.cjs');
const {routePacket,summarizeRoute}=require('../../native/combat/route_packet.cjs');
const {prepareRoute,createRouteSession,simulateRoute}=require('../../native/combat/route.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR;
const fixture=c=>({...c,options:{...c.options,now:()=>0}});
const request=(c,n=128)=>routePacket(prepareRoute(fixture(c),7,n).context,7,n);
function unpack({data,members}){
  let cursor=HEADER+members.length*3;
  const pages=data.length-data[6]*PAGE;
  for(const [i,{request,owner}] of members.entries()){
    const pos=HEADER+i*3,copy=new Uint32Array(data[pos]);
    assert.equal(owner,data[pos+1]);let at=0;
    for(let j=0;j<data[pos+2];j++){
      const ref=data[cursor++],length=(ref>>>24)+1,start=pages+(ref&0xffffff)*PAGE;
      copy.set(data.subarray(start,start+length),at);at+=length;
      assert(!data.subarray(start+length,start+PAGE).some(Boolean));
    }
    assert.equal(at,copy.length);assert.deepEqual(copy,request.data);
  }
  assert.equal(cursor,pages);
}
test('FAK1 preserves exact table pages, including short tails, and splits before exceeding either budget',()=>{
  const [a,b]=routeCases().slice(0,2).map(c=>request(c));
  const [both]=routeBatches([a,b]);unpack(both);
  assert.equal(both.members.length,2);
  const split=[...routeBatches([a,b],both.data.length-1)];
  assert.deepEqual(split.map(f=>f.members[0].owner),[1,2]);split.forEach(unpack);
  const [repeated]=routeBatches([a,a]);assert.equal(repeated.data[6],[...routeBatches([a])][0].data[6]);
  assert.throws(()=>[...routeBatches([a],32)],RangeError);
  assert.throws(()=>[...routeBatches([a,request(routeCases()[1],64)])],/sample counts/);
  const big=request(routeCases().at(-1));
  const limit=Math.floor(MAX_EXPANDED/big.data.length);
  const rows=[...routeBatches(Array(limit+1).fill(big))];
  assert.deepEqual(rows.map(f=>f.members.length),[limit,1]);
  assert(rows.every(f=>f.data[5]<=MAX_EXPANDED));
});
test('batch table cache is detached and invalidates on changed enemy, actor, or strength',()=>{
  const c=fixture(routeCandidates(1)[0]),context=prepareRoute(c,7,64).context;
  const cache=routeTemplates(),compile=()=>routePacket(context,7,64,cache.compiler()).data;
  const clean=compile(),poison=compile();poison.fill(123);
  assert.deepEqual(compile(),clean);
  for(const alter of [p=>p.foes[0].armor++,p=>p.allies[5].fire++,p=>p.allies[5].torpedo++]){
    alter(context.steps[0].prep);
    const actual=compile();assert.notDeepEqual(actual,clean);
    assert.deepEqual(actual,routePacket(context,7,64).data);
  }
  cache.clear();assert.deepEqual(compile(),routePacket(context,7,64).data);
});
if(dir){
  test('native FAK1 rejects damaged headers, directory offsets, aliased owners, short pages and padding',()=>{
    const a=request(routeCases()[0]),{data}=routeBatches([a,a]).next().value;
    const refs=HEADER+6,start=data.length-data[6]*PAGE;
    const reject=words=>{
      const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input:words,timeout:5000,windowsHide:true});
      assert.equal(r.status,1);assert.equal(r.stdout.length,0);assert.match(r.stderr.toString(),/Invalid|Incomplete/);
    };
    for(const [pos,value] of [[1,2],[3,0],[4,65],[5,MAX_EXPANDED+1],[6,0xffffffff],[7,0],[8,0],[9,0xffffffff],
      [11,1],[refs,1],[refs,data[refs]^0x01000000],[refs+1,0xffffff],[start,0],[start+3,2]]){
      const bad=data.slice();bad[pos]=value;reject(bad);
    }
    const pad=data.slice();let i=refs;
    while(i<start&&data[i]>>>24===255)i++;
    assert(i<start);pad[start+(data[i]&0xffffff)*PAGE+255]=1;reject(pad);
    const duplicate=data.slice();duplicate.copyWithin(start+PAGE,start,start+PAGE);reject(duplicate);
    reject(data.subarray(0,-1));
  });
  test('even byte-identical route members cannot exchange result positions, including after sample 64',async()=>{
    const a=request(routeCases()[1]),frame=routeBatches([a,a]).next().value;
    const runner=new Runner(dir,['--cpu','2']);
    try{
      await runner.runRoute(a,{resident:true,compact:true});
      const words=await runner.runRoutes(frame),n=frame.members[0].length;
      const first=words.subarray(0,n),second=words.subarray(n);
      const read=w=>summarizeRoute({...a,owner:1},w,64,true);
      read(first);assert.throws(()=>read(second),/identity/);
      const changed=first.slice();changed.set(second.subarray(64*2*48),64*2*48);
      assert.throws(()=>read(changed),/identity/);
      await runner.runRoute(a,{resident:true,compact:true});assert(!runner.lastTransfer.reseed);
    }finally{await runner.close();}
  });
  test('a GPU failure in the second frame restarts at owner one on CPU only after GPU exit',async t=>{
    if(!(await listDevices(dir)).length)return t.skip('No OpenCL GPU');
    const c=fixture(routeCases().at(-1)),samples=64,seed=7;
    const n=Math.floor(MAX_EXPANDED/request(c,samples).data.length)+1;
    const session=createRouteSession({dir,gpu:0,threads:2,idleMs:0}),run=Runner.prototype.runRoutes;
    let original;const starts=[];
    t.mock.method(Runner.prototype,'runRoutes',async function(frame,options){
      original??=this.child;
      if(this.child!==original)assert.equal(original.exitCode,0);
      starts.push(frame.members[0].owner);
      const words=await run.call(this,frame,options);
      if(starts.length===2)words[39]^=256;
      return words;
    });
    try{
      const row=await session.runMany({candidates:Array(n).fill(c),seed,samples});
      assert.equal(row.backend,'cpu');assert.equal(row.transfer.frames,2);
      assert.deepEqual(starts,[1,n,1,n]);assert.equal(row.failures[0].backend,'gpu');
      assert.equal(row.fleets.length,n);assert(row.fleets.every(f=>f.metrics.journeys.samples===samples));
    }finally{await session.close();}
  });
  test('a damaged later frame discards earlier candidates before switching backend',async t=>{
    const c=fixture(routeCases().at(-1)),samples=64,seed=7;
    const expected=await simulateRoute({...c,samples,seed});
    const n=Math.floor(MAX_EXPANDED/request(c,samples).data.length)+1;
    const session=createRouteSession({dir,threads:2,idleMs:0}),run=Runner.prototype.runRoutes;
    const owners=[];
    t.mock.method(Runner.prototype,'runRoutes',async function(frame,options){
      owners.push(frame.members.map(m=>m.owner));
      const words=await run.call(this,frame,options);
      if(owners.length===2)words[39]^=256;
      return words;
    });
    try{
      const row=await session.runMany({candidates:Array(n).fill(c),seed,samples});
      assert.equal(row.backend,'js');assert.equal(row.fleets.length,n);
      assert.deepEqual(owners.flat(),Array.from({length:n},(_,i)=>i+1));
      assert.equal(owners.length,2);assert.match(row.failures[0].reason,/identity/);
      for(const fleet of row.fleets)assert.deepEqual(fleet,{result:expected.result});
    }finally{await session.close();}
  });
}
