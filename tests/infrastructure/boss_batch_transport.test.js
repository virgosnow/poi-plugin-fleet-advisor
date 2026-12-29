'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {RecommendationPool}=require('../../src/infrastructure/workers/recommendation_pool');
const {BatchReceiver}=require('../../src/infrastructure/workers/batch_transport');

test('wide dispatch reviews keep contiguous seed ranges and leave partial hits alone',()=>{
  const {pairedDispatchOrder,groupBossInputs}=require('../../src/infrastructure/workers/batch_transport');
  const report={},inputs=Array.from({length:33},()=>({report,landBases:[{}]}));
  for(const length of [4,28]){
    const items=inputs.flatMap((_,i)=>Array.from({length},(_,j)=>[i,j+4]));
    const batch={inputs,items},groups=groupBossInputs(batch,()=>report);
    const {positions,ends}=pairedDispatchOrder(batch,groups,64);
    const restored=[];
    for(let start=0;start<items.length;){
      const end=ends.get(start);
      assert.ok(end>start&&end-start<=64);
      const chunks=new Map();
      for(const index of positions.slice(start,end)){
        const [id,seed]=items[index];
        restored[index]=[id,seed];
        if(!chunks.has(id))chunks.set(id,[]);
        chunks.get(id).push(seed);
      }
      assert.ok(length===4?chunks.size===33:chunks.size<=8);
      const [first]=chunks.values();
      for(const seeds of chunks.values())assert.deepEqual(seeds,first);
      start=end;
    }
    assert.deepEqual(restored,items);
    items.shift();
    assert.equal(pairedDispatchOrder(batch,groups,64),null);
  }
});

test('Boss workers register active report groups once per run, preserving paired inputs and global indices',async()=>{
  const reports=Array.from({length:4},(_,id)=>({id,phase:1}));
  const inputs=reports.flatMap(report=>[0,1].map(dispatch=>({report,dispatch})));
  // Index 1 has no pending seeds, as with a completed cache hit.
  const items=inputs.flatMap((_,index)=>Array.from({length:index===1?0:index===0?160:8},(_,seed)=>[index,seed]));
  const batch={kind:'boss-final',inputs,items},registrations=[];
  const pool=new RecommendationPool({}, {size:2,createWorker:()=>{
    const worker=new EventEmitter(),receiver=new BatchReceiver();
    let seen;
    worker.postMessage=packet=>{
      const message=structuredClone(packet),{inputGroup,header}=message;
      if(header){
        assert.deepEqual(header.inputs,[]);
        seen=new Set();
      }
      const group=Math.floor(message.items[0][0]/2);
      if(seen.has(group))assert.equal(inputGroup,undefined);
      else{
        assert.deepEqual(Object.keys(inputGroup),group===0?['0']:[String(group*2),String(group*2+1)]);
        registrations.push(group);seen.add(group);
      }
      const received=receiver.read(message);
      const result=received.items.map(([index,seed])=>{
        const {report,dispatch}=received.inputs[index];
        if(group!==0)assert.equal(report,received.inputs[index^1].report);
        return [report.id,report.phase,dispatch,seed];
      });
      setImmediate(()=>worker.emit('message',{id:message.id,result}));
    };
    worker.terminate=async()=>{};return worker;
  }});
  try{
    for(const phase of [1,2]){
      registrations.length=0;
      for(const report of reports)report.phase=phase;
      assert.deepEqual(await pool.run(batch,()=>assert.fail()),items.map(([i,seed])=>[Math.floor(i/2),phase,i%2,seed]));
      assert.deepEqual(registrations,[0,0,1,2,3]);
    }
  }finally{await pool.dispose();}
});

test('paired waves reuse matching seeds in bounded chunks and restore original dispatch order',async()=>{
  const chunks=[],pool=new RecommendationPool({}, {size:2,createWorker:()=>{
    const worker=new EventEmitter(),receiver=new BatchReceiver();
    worker.postMessage=packet=>{
      const {items,inputs}=receiver.read(structuredClone(packet));
      chunks.push(items);
      const result=items.map(([index,seed])=>[inputs[index].dispatch,seed]);
      setImmediate(()=>worker.emit('message',{id:packet.id,result}));
    };
    worker.terminate=async()=>worker.emit('exit',0);
    return worker;
  }});
  try{
    const first={},second={};
    const inputs=[first,first,first,first,second].map((report,dispatch)=>({report,dispatch,landBases:[{}]}));
    const items=inputs.flatMap((_,index)=>Array.from({length:index===4?12:24},(_,i)=>[index,i+100]));
    const batch={kind:'boss-final',inputs,items};
    assert.deepEqual(await pool.run(batch,()=>assert.fail()),items);
    for(const chunk of chunks.filter(rows=>rows[0][0]!==4)){
      assert(chunk.length<=64);
      const seeds=i=>chunk.filter(([index])=>index===i).map(([,seed])=>seed);
      for(const i of [1,2,3])assert.deepEqual(seeds(i),seeds(0));
    }
    const {pairedDispatchOrder,groupBossInputs}=require('../../src/infrastructure/workers/batch_transport');
    items[25][1]++;
    assert.equal(pairedDispatchOrder(batch,groupBossInputs(batch,i=>inputs[i].report),32),null);
  }finally{await pool.dispose();}
});
