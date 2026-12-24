'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {routeCases}=require('../../tools/bench/route-cases.cjs');
const {routePacket,compactWords,summarizeRoute,unpackRoute}=require('../../native/combat/route_packet.cjs');
const {createRouteSession,simulateRoute,prepareRoute}=require('../../native/combat/route.cjs');
const {routeFrame}=require('../../native/combat/route_transport.cjs');
const {routeMetrics}=require('../../native/combat/route_metrics.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const {cases}=require('../../tools/bench/combat-cases.cjs');
const {compile}=require('../../native/combat/packet.cjs');
const dir=process.env.FA_COMBAT_DIR;
function fixture(index=1,seed=7,samples=256){
  const row=structuredClone(routeCases()[index]);
  row.options.now=()=>0;
  return {...row,seed,samples};
}
function prepare(c){return prepareRoute(c,c.seed,c.samples).context;}

test('reseed compares the full private route layout, not encounter discovery order or object identity',()=>{
  const context=prepare(fixture(4)),a=routePacket(context,7,256),b=routePacket(context,123,256);
  const first=routeFrame(a.data,true,null,0),next=()=>routeFrame(b.data,true,first.previous,first.generation);
  assert(!first.replay);assert(next().replay);
  assert.deepEqual(next().data.subarray(8),b.data.subarray(b.start,b.start+256*3*4));
  assert.equal(next().data[7],1);
  for(const pos of [7,13,19,31,33,b.data[31]+120,b.data.length-1]){
    a.data[pos]^=1;b.data[pos]^=1;
    assert(!next().replay,`word ${pos}`);
    b.data[pos]^=1;assert(next().replay);
  }
  assert(!routeFrame(b.data,false,first.previous,1).replay);
  assert(!routeFrame(routePacket(context,123,258).data,true,first.previous,1).replay);
});
test('session snapshots queued data, drops cancelled work and drains before closing',async()=>{
  const c=fixture(),expected=await simulateRoute(c),session=createRouteSession({idleMs:0});
  const controller=new AbortController();
  const first=session.run(c),pending=session.run({...c,signal:controller.signal}),last=session.run(c);
  controller.abort();c.profile.routePaths.length=0;c.scheme.ships.length=0;
  const done=session.close();assert.equal(done,session.close());
  await assert.rejects(pending,{name:'AbortError'});
  await assert.rejects(session.run(c),/closed/);
  for(const row of await Promise.all([first,last]))assert.deepEqual(row.result,expected.result);
  await done;
  assert.throws(()=>createRouteSession({idleMs:-1}),RangeError);
});
test('failed child is not retried on every subsequent call in the same session',async()=>{
  const session=createRouteSession({dir:__dirname,gpu:0,idleMs:0});
  try{
    const c=fixture(),first=await session.run(c),again=await session.run(c);
    assert.deepEqual(first.failures.map(f=>f.backend),['gpu','cpu']);
    assert.equal(again.backend,'js');assert.equal(again.failures.length,2);
    assert(again.failures.every(f=>f.disabled));assert.deepEqual(first.result,again.result);
  }finally{await session.close();}
});
if(dir){
  test('full, compact, replay and alternate protocols invalidate each other on every device',async()=>{
    const context=prepare(fixture()),a=routePacket(context,7,256),b=routePacket(context,123,256);
    const table=compile(cases()[0].prepared),seeds=Uint32Array.of(4,5,6);
    for(const args of [['--cpu','6'],...(await listDevices(dir)).map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        const expected=await runner.runRoute(b);
        for(const compact of [false,true]){
          const send=p=>runner.runRoute(p,{resident:true,compact});
          await send(a);assert(!runner.lastTransfer.reseed);
          const out=await send(b);assert(runner.lastTransfer.reseed);
          assert.equal(runner.lastTransfer.sent,(8+256*2*4)*4);
          if(!compact)assert.deepEqual(out,expected);
          else{
            assert.equal(out.length,compactWords(256,2));
            assert.deepEqual(summarizeRoute(b,out,64,true).metrics,routeMetrics(context,unpackRoute(b,expected)));
          }
        }
        await runner.runMany([table],seeds);assert(!runner.lastTransfer.reseed);
        await runner.runMany([table],seeds);assert(runner.lastTransfer.reseed);
        await runner.runRoute(b,{resident:true});assert(!runner.lastTransfer.reseed);
        await runner.runMany([table],seeds);assert(!runner.lastTransfer.reseed);
        await runner.runRoute(a,{resident:true});
        await runner.runRoute(a,{profile:true});
        await runner.runRoute(a,{resident:true});assert(!runner.lastTransfer.reseed);
        assert.deepEqual(await runner.runRoute(b,{resident:true}),expected);assert(runner.lastTransfer.reseed);
      }finally{assert.equal(await runner.close(),0);}
    }
  });
  test('compact prefix boundary and late corrupt records are checked without a detail expansion',async()=>{
    const context=prepare(fixture()),runner=new Runner(dir,['--cpu','2']);
    try{
      for(const n of [1,63,64,65,129]){
        const req=routePacket(context,13,n),words=await runner.runRoute(req,{compact:true,resident:true});
        const full=await runner.runRoute(req),prefix=Math.min(64,n);
        assert.equal(words.length,2*(prefix*48+(n-prefix)*16));
        assert.deepEqual(words.subarray(0,prefix*2*48),full.subarray(0,prefix*2*48));
        assert.deepEqual(summarizeRoute(req,words,prefix,true),summarizeRoute(req,full,prefix));
        if(n<=64)continue;
        for(const [i,mask] of [[0,1023],[4,1],[13,1],[14,1],[14,1<<25],[15,1]]){
          const bad=words.slice();bad[64*2*48+i]^=mask;
          assert.throws(()=>summarizeRoute(req,bad,prefix,true),/Invalid journey/);
        }
        assert.throws(()=>summarizeRoute(req,words.subarray(1),prefix,true),/length/);
      }
    }finally{await runner.close();}
  });
  test('stale replay, wrong mode, mismatched shape and cross-node choices fail before dispatch',()=>{
    const input=routePacket(prepare(fixture()),7,256),full=routeFrame(input.data,true,null,0);
    const replay=routeFrame(input.data,true,full.previous,1).data;
    const reject=(...frames)=>{
      const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{
        input:Buffer.concat(frames.map(f=>Buffer.from(f.buffer,f.byteOffset,f.byteLength))),timeout:5000,windowsHide:true});
      assert.equal(r.status,1);assert.match(r.stderr.toString(),/Invalid|resident|Incomplete/i);
    };
    reject(replay);reject(full.data,full.data,replay);reject(full.data,input.data,replay);
    reject(full.data,replay.subarray(0,replay.length-1));
    for(const [pos,value] of [[0,0x46415631],[3,255],[4,3],[5,6],[6,1],[7,0],[9,999],[10,replay[13]],[11,replay[13]]]){
      const bad=replay.slice();bad[pos]=value;reject(full.data,bad);
    }
  });
  test('session serializes work, drains on close and reloads after switching fleets or output modes',async()=>{
    const a=fixture(),b=fixture(0),session=createRouteSession({dir,threads:6,idleMs:0});
    const list=[a,{...a,seed:123},b,a,{...a,detail:true},{...a,detail:true,seed:19}];
    const pending=list.map(c=>session.run(c)),done=session.close();
    const rows=await Promise.all(pending);await done;
    assert.deepEqual(rows.map(r=>r.transfer.reseed),[false,true,false,false,false,true]);
    for(const [i,r] of rows.entries()){
      assert.equal(r.backend,'cpu');assert.equal(r.transfer.compact,!list[i].detail);
      assert.deepEqual(r.result.diagnostics,(await simulateRoute(list[i])).result.diagnostics);
      if(list[i].detail)assert.equal(r.journeys.length,256);
    }
  });
  test('equivalent equipment instances still invalidate the resident fleet identity',async()=>{
    const c=fixture(4),session=createRouteSession({dir,idleMs:0});
    try{
      const before=await session.run(c),slots=c.scheme.ships[0].slots;
      assert((await session.run(c)).transfer.reseed);
      [slots[2],slots[3]]=[slots[3],slots[2]];
      const after=await session.run(c);
      assert(!after.transfer.reseed);assert.deepEqual(after.result.diagnostics,before.result.diagnostics);
      assert((await session.run(c)).transfer.reseed);
    }finally{await session.close();}
  });
  test('idle release allows a fresh full load and aborting a live job does not disable the device',async t=>{
    const c=fixture(),session=createRouteSession({dir,threads:2,idleMs:20});
    const run=Runner.prototype.runRoute,close=Runner.prototype.close;
    let abort,notify;
    const released=new Promise(resolve=>{notify=resolve;});
    t.mock.method(Runner.prototype,'close',async function(){const code=await close.call(this);notify();return code;});
    t.mock.method(Runner.prototype,'runRoute',function(...args){const out=run.apply(this,args);abort?.abort();return out;});
    try{
      await session.run(c);await released;
      assert.equal((await session.run(c)).transfer.reseed,false);
      abort=new AbortController();await assert.rejects(session.run({...c,signal:abort.signal}),{name:'AbortError'});
      abort=null;
      const recovered=await session.run(c);assert.equal(recovered.backend,'cpu');assert(!recovered.transfer.reseed);
    }finally{await session.close();}
  });
  test('a session timeout waits for GPU exit, requalifies CPU and keeps only CPU residency',async t=>{
    if(!(await listDevices(dir)).length)return t.skip('No OpenCL GPU');
    const c=fixture(),session=createRouteSession({dir,gpu:0,threads:2,idleMs:0}),original=Runner.prototype.runRoute;
    const children=[];
    t.mock.method(Runner.prototype,'runRoute',function(req,opts){
      if(!children.length){
        children.push(this.child);
        return original.call(this,req,{...opts,timeoutMs:1});
      }
      assert(children[0].exitCode!==null||children[0].signalCode!==null);
      children.push(this.child);return original.call(this,req,opts);
    });
    try{
      const row=await session.run(c);assert.equal(row.backend,'cpu');
      assert.match(row.failures[0].reason,/timeout/);assert(!row.transfer.reseed);
      const next=await session.run({...c,seed:123});
      assert.equal(next.backend,'cpu');assert(next.transfer.reseed);assert(next.failures[0].disabled);
      assert.equal(children.length,3);assert.equal(children[1],children[2]);
      assert.deepEqual(next.result.diagnostics,(await simulateRoute({...c,seed:123})).result.diagnostics);
    }finally{await session.close();}
  });
  test('a bad resident response is discarded, the process closes and the next request avoids that backend',async t=>{
    const c=fixture(),session=createRouteSession({dir,idleMs:0}),original=Runner.prototype.runRoute;
    let child;
    t.mock.method(Runner.prototype,'runRoute',async function(...args){
      child=this.child;const out=await original.apply(this,args);
      if(this.lastTransfer.reseed)out[64*2*48+13]^=1;
      return out;
    });
    try{
      await session.run(c);const bad=await session.run(c);
      assert.equal(bad.backend,'js');assert.equal(child.exitCode,0);
      assert.deepEqual(bad.result,(await simulateRoute(c)).result);
      const next=await session.run(c);assert(next.failures[0].disabled);
    }finally{await session.close();}
  });
}
