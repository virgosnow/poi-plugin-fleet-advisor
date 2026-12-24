'use strict';
const {MessageChannel}=require('node:worker_threads');
const {Runner}=require('./runner.cjs');
const {MAX_WORDS}=require('./batch.cjs');
const {dispatchWaves}=require('./wave_dispatch.cjs');
const {nodePort}=require('./node_port.cjs');

// One private port per preparation lane; the worker retains its own JS
// reference and planner context. Only numeric frames cross this boundary.
function gpuQueue(dir,gpu){
  const ports=new Set(),checks=new Map();
  let runner,failed,closing,tail=Promise.resolve(),waiting=[],timer;
  async function disable(){
    if(!failed)failed=runner?runner.close():Promise.resolve();
    await failed;
    for(const group of new Set(checks.values()))finish(group,false);
  }
  function finish(group,ok){
    clearTimeout(group.timeout);
    for(const {port,id} of group.jobs){
      checks.delete(port);
      port.postMessage({id,accepted:ok,failed:!ok});
    }
  }
  async function dispatch(port,{id,kind,data,plan,output}){
    try{
      if(kind==='disable'){await disable();port.postMessage({id,disabled:true});return;}
      if(failed)throw Error('GPU disabled');
      if(!(data instanceof Uint32Array)||data.length>MAX_WORDS||data[2]!==data.length)throw Error('Invalid shared frame');
      runner??=new Runner(dir,['--gpu',String(gpu)]);
      let words;
      if(kind==='arrivals')words=await runner.runArrivals(data);
      else if(kind==='batch')words=await runner.runRoutes({data,output});
      else if(kind==='route'){
        const samples=data[3],steps=data[4];
        if(!samples||samples>16384||!steps||steps>12)throw Error('Invalid shared route');
        if(plan){
          words=await runner.runRouteSummary({data,samples,steps:{length:steps}},plan);
        }else words=await runner.runRoute({data},{compact:true});
      }else throw Error('Unknown shared operation');
      port.postMessage({id,words,transfer:runner.lastTransfer},[words.buffer]);
    }catch{
      await disable();port.postMessage({id,failed:true});
    }
  }
  async function submit(jobs){
    try{
      if(failed||jobs.some(j=>!ports.has(j.port)||checks.has(j.port)||!Array.isArray(j.entries)||
        !j.entries.length||j.entries.length>64))throw Error('Invalid or unavailable GPU wave');
      runner??=new Runner(dir,['--gpu',String(gpu)]);
      const results=await dispatchWaves(runner,jobs.flatMap(j=>j.entries.map(j.nodes.decode)));
      if(failed||jobs.some(j=>!ports.has(j.port)))throw Error('GPU stopped');
      // No lane can commit a shared wave until every lane has checked its
      // members. A detached port or a bad prefix invalidates the entire wave.
      const group={jobs,remaining:new Set(jobs.map(j=>j.port)),timeout:setTimeout(disable,90000)};
      let offset=0;
      for(const {port,id,entries} of jobs){
        checks.set(port,group);
        const replies=results.slice(offset,offset+entries.length).map(r=>({...r,words:r.words.slice()}));
        offset+=entries.length;
        port.postMessage({id,replies},replies.map(r=>r.words.buffer));
      }
    }catch{
      await disable();for(const {port,id} of jobs)port.postMessage({id,failed:true});
    }
  }
  function flush(){
    clearTimeout(timer);timer=null;
    if(!waiting.length)return;
    const jobs=waiting;waiting=[];
    tail=tail.then(()=>submit(jobs));
  }
  function connect(){
    if(closing)throw Error('GPU queue closed');
    const {port1,port2}=new MessageChannel(),nodes=nodePort();ports.add(port1);
    port1.on('close',()=>{ports.delete(port1);if(checks.has(port1))void disable();});
    port1.on('message',message=>{
      if(closing)return;
      if(message.kind==='checked'){
        const group=checks.get(port1);
        if(!group||!group.jobs.some(j=>j.port===port1&&j.id===message.id)||!group.remaining.delete(port1)){
          void disable();return;
        }
        if(!group.remaining.size&&!failed)finish(group,true);
      }else if(message.kind==='wave'){
        waiting.push({...message,port:port1,nodes});
        if(waiting.length>=ports.size||waiting.length>=6)flush();
        else timer??=setTimeout(flush,2);
      }else{
        flush();tail=tail.then(()=>dispatch(port1,message));
      }
    });
    return port2;
  }
  async function close(){
    closing=true;flush();
    try{await tail;await disable();}
    finally{for(const port of ports)port.close();ports.clear();}
  }
  return {connect,close};
}

function gpuLane(port){
  const nodes=nodePort();
  let next=0,pending,closed=false,detached=false,disabled=false,ack;
  function fail(error){
    lane.failure??=error;
    if(pending){pending.reject(lane.failure);pending=null;}
  }
  port.on('message',({id,words,transfer,replies,accepted,failed,disabled:stop})=>{
    if(stop&&ack&&id===next){ack();return;}
    if(failed)disabled=true;
    if(!pending||pending.id!==id||failed)return fail(Error('Shared GPU dispatch failed'));
    const task=pending;
    if(accepted&&task.checked){pending=null;task.resolve();return;}
    if(task.wave){
      if(!Array.isArray(replies)||replies.length!==task.wave||task.sent||
        replies.some(r=>!(r.words instanceof Uint32Array)||!r.transfer))return fail(Error('Invalid shared wave reply'));
      task.sent=true;
      const verified=Promise.withResolvers();
      Object.defineProperty(replies,'verified',{value:verified.promise});
      // The failure may arrive before the first local reader calls accept.
      verified.promise.catch(()=>{});
      const deliver=task.resolve;
      task.resolve=verified.resolve;task.reject=verified.reject;
      let count=0;
      for(const reply of replies){
        let accepted=false;
        reply.accept=()=>{
          if(!accepted){
            accepted=true;
            if(++count===replies.length&&!lane.failure){task.checked=true;port.postMessage({id,kind:'checked'});}
          }
          return verified.promise;
        };
        reply.reject=error=>fail(error);
      }
      deliver(replies);return;
    }
    if(!(words instanceof Uint32Array)||!transfer)return fail(Error('Shared GPU dispatch failed'));
    lane.lastTransfer=transfer;
    pending=null;task.resolve(words);
  });
  port.on('close',()=>{detached=true;ack?.();fail(Error('Shared GPU port closed'));});
  function run(kind,data,meta,signal){
    signal?.throwIfAborted();
    if(closed||lane.failure||pending)throw lane.failure??Error('Shared GPU lane unavailable');
    const id=++next;
    const abort=()=>fail(signal.reason);
    return new Promise((resolve,reject)=>{
      pending={id,resolve,reject,wave:meta?.entries?.length};
      signal?.addEventListener('abort',abort,{once:true});
      // The original input is needed for validation, never detach it.
      try{
        if(kind==='wave'){
          const entries=meta.entries.map(e=>({...nodes.encode(e),data:e.data.slice()}));
          port.postMessage({id,kind,entries},entries.flatMap(e=>e.extra?[e.data.buffer,e.extra.buffer]:[e.data.buffer]));
        }else{
          const copy=data.slice();
          port.postMessage({id,kind,data:copy,...meta},[copy.buffer]);
        }
      }catch(error){fail(error);}
    }).then(result=>{
      if(result.verified)result.verified.then(cleanup,cleanup);else cleanup();
      return result;
    },error=>{cleanup();throw error;});
    function cleanup(){signal?.removeEventListener('abort',abort);}
  }
  const lane={fail,
    runRoute:({data},options)=>run('route',data,null,options.signal),
    runRouteSummary:({data},plan,options)=>run('route',data,{plan},options.signal),
    runRoutes:({data,output},options)=>run('batch',data,{output},options.signal),
    runArrivals:(data,options)=>run('arrivals',data,null,options.signal),
    runWave:(entries,options)=>run('wave',null,{entries},options.signal),
    async close(){
      if(closed)return;
      closed=true;
      if((lane.failure||pending)&&!disabled&&!detached)await new Promise(resolve=>{
        ack=resolve;port.postMessage({kind:'disable',id:++next});
      });
      fail(Error('Shared GPU lane closed'));port.close();
    }
  };
  return lane;
}
module.exports={gpuQueue,gpuLane};
