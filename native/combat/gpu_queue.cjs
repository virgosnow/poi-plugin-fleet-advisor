'use strict';
const {MessageChannel}=require('node:worker_threads');
const {Runner}=require('./runner.cjs');
const {MAX_WORDS}=require('./batch.cjs');

// One private port per preparation lane; the worker retains its own JS
// reference and planner context. Only numeric frames cross this boundary.
function gpuQueue(dir,gpu){
  const ports=new Set();
  let runner,failed,closing,tail=Promise.resolve();
  async function disable(){
    if(!failed)failed=runner?runner.close():Promise.resolve();
    await failed;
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
      // All pending requests observe failure only after the native process
      // has exited. No two lanes may independently recreate the same device.
      await disable();port.postMessage({id,failed:true});
    }
  }
  function connect(){
    if(closing)throw Error('GPU queue closed');
    const {port1,port2}=new MessageChannel();ports.add(port1);
    port1.on('close',()=>ports.delete(port1));
    port1.on('message',message=>{
      if(closing)return;
      tail=tail.then(()=>dispatch(port1,message));
    });
    return port2;
  }
  async function close(){
    closing=true;
    try{await tail;await disable();}
    finally{for(const port of ports)port.close();ports.clear();}
  }
  return {connect,close};
}

function gpuLane(port){
  let next=0,pending,closed=false,detached=false,disabled=false,ack;
  function fail(error){
    lane.failure??=error;
    if(pending){pending.reject(lane.failure);pending=null;}
  }
  port.on('message',({id,words,transfer,failed,disabled:stop})=>{
    if(stop&&ack&&id===next){ack();return;}
    if(failed)disabled=true;
    if(!pending||pending.id!==id||failed||!(words instanceof Uint32Array)||!transfer)
      return fail(Error('Shared GPU dispatch failed'));
    lane.lastTransfer=transfer;
    const task=pending;pending=null;task.resolve(words);
  });
  port.on('close',()=>{detached=true;ack?.();fail(Error('Shared GPU port closed'));});
  function run(kind,data,meta,signal){
    signal?.throwIfAborted();
    if(closed||lane.failure||pending)throw lane.failure??Error('Shared GPU lane unavailable');
    const id=++next;
    const abort=()=>fail(signal.reason);
    return new Promise((resolve,reject)=>{
      pending={id,resolve,reject};
      signal?.addEventListener('abort',abort,{once:true});
      // The original input is needed for validation, never detach it.
      try{
        const copy=data.slice();
        port.postMessage({id,kind,data:copy,...meta},[copy.buffer]);
      }catch(error){fail(error);}
    }).finally(()=>signal?.removeEventListener('abort',abort));
  }
  const lane={fail,
    runRoute:({data},options)=>run('route',data,null,options.signal),
    runRouteSummary:({data},plan,options)=>run('route',data,{plan},options.signal),
    runRoutes:({data,output},options)=>run('batch',data,{output},options.signal),
    runArrivals:(data,options)=>run('arrivals',data,null,options.signal),
    async close(){
      if(closed)return;
      closed=true;
      // A local validation error must poison the shared context too. Don't
      // start CPU recovery until the coordinator confirms child shutdown.
      if(lane.failure&&!disabled&&!detached)await new Promise(resolve=>{
        ack=resolve;port.postMessage({kind:'disable',id:++next});
      });
      fail(Error('Shared GPU lane closed'));port.close();
    }
  };
  return lane;
}
module.exports={gpuQueue,gpuLane};
