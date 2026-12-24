'use strict';
const {waveBatches}=require('./route_batch.cjs');
const {MAX_WORDS}=require('./batch.cjs');
const {compactWords}=require('./route_packet.cjs');

// One member = one physical path with its own seed series. Group by actual
// work width, not by candidate or seed identity. Results remain in input order.
async function dispatchWaves(runner,entries,options={}){
  const results=new Array(entries.length),bins=new Map();
  for(const [i,entry] of entries.entries()){
    const {data}=entry;
    if(!(data instanceof Uint32Array)||!data[3]||data[3]>16384||(entry.blocks?data[31]!==data.length:data[2]!==data.length)||data.length>MAX_WORDS)
      throw Error('Invalid wave member');
    const key=entry.blocks?data[3]+16384:entry.extra?-data[3]:data[3];
    if(!bins.has(key))bins.set(key,[]);
    bins.get(key).push(i);
  }
  for(const [key,indices] of bins){
    const samples=entries[indices[0]].data[3];
    const compiler=key>16384?require('./node_stream.cjs'):key<0?require('./compile_wave.cjs'):null;
    for(let start=0;start<indices.length;start+=64){
      const ids=indices.slice(start,start+64);
      const packets=ids.map(i=>entries[i]);
      const frames=waveBatches(packets);
      let cursor=0;
      while(cursor<ids.length){
        options.signal?.throwIfAborted();
        const before=performance.now();
        let frame;
        // A fully valid direct request can exceed the budget once page
        // references are added. Fall back to the exact same single input.
        const base=compiler?cursor:0;
        if(compiler){
          frame=compiler.packCompiled(runner,packets.slice(cursor));
          if(!frame)throw Object.assign(Error('Resident frame budget'),{unsupported:'frameBudget'});
        }else if(ids.length>1){
          try{frame=frames.next().value;}
          catch(error){if(!(error instanceof RangeError))throw error;}
        }
        const time=performance.now(),first=packets[cursor];
        let words,members;
        if(frame){
          words=compiler?await compiler.runCompiled(runner,frame,options):await runner.runRoutes(frame,options);
          members=frame.members;
          if(!members.length||words.length!==frame.output)throw Error('Incomplete route wave');
        }else{
          const {data,plan}=first,request={data,samples,steps:{length:data[4]}};
          words=plan?await runner.runRouteSummary(request,plan,options):
            await runner.runRoute(request,{...options,compact:true});
          members=[{owner:0,offset:0,length:words.length}];
        }
        const exchangeMs=performance.now()-time;
        let end=0;
        for(const [i,{owner,offset,length}] of members.entries()){
          if((frame&&owner!==cursor-base+1)||offset!==end||!length||offset+length>words.length||cursor>=ids.length)
            throw Error('Invalid route wave directory');
          const j=ids[cursor++];end+=length;
          // Charge the transport exactly once even for lanes sharing a GPU.
          const transfer={frames:i?0:1,sent:i?0:runner.lastTransfer.sent,received:i?0:runner.lastTransfer.received,
            exchangeMs:i?0:exchangeMs,packMs:i?0:time-before,summary:!!entries[j].plan,
            members:i?0:members.length,work:i?0:members.length*samples,compiler:i?undefined:frame?.compiler};
          results[j]={words:words.subarray(offset,end),owner,transfer};
        }
        if(end!==words.length)throw Error('Trailing wave output');
      }
    }
  }
  return results;
}

// The series evaluator also has oversized and per-node paths. Serialize those
// on the same child, but retain a separate lastTransfer per evaluation.
function waveQueue(acquire,stats,signal){
  let tail=Promise.resolve(),waiting=[],scheduled=false,bytes=0,resultBytes=0,deferred=false;
  function enqueue(run){
    const active=tail.then(()=>{signal?.throwIfAborted();return run(acquire());});
    tail=active.catch(()=>{});return active;
  }
  function lane(){
    const out={fail:e=>acquire().fail(e)};
    for(const name of ['runRoutes','runArrivals'])out[name]=(...args)=>enqueue(async runner=>{
      const words=await runner[name](...args);out.lastTransfer=runner.lastTransfer;return words;
    });
    return out;
  }
  function flush(){
    scheduled=false;
    if(!waiting.length)return;
    const jobs=waiting;waiting=[];bytes=0;resultBytes=0;deferred=false;
    const entries=jobs.map(({entry})=>entry);
    enqueue(async runner=>{
      const replies=runner.runWave?await runner.runWave(entries,{signal}):
        await dispatchWaves(runner,entries,{signal,timeoutMs:90000});
      if(replies.length!==jobs.length)throw Error('Incomplete wave reply');
      for(const [i,reply] of replies.entries()){
        const {transfer}=reply;
        stats.members++;stats.packMs+=transfer.packMs;
        if(transfer.frames){
          if(transfer.compiler)for(const [key,value] of Object.entries(transfer.compiler))stats[key]+=value;
          const n=transfer.members;
          stats.widths[n]=(stats.widths[n]||0)+1;
          stats.workloads[transfer.work]=(stats.workloads[transfer.work]||0)+1;
        }
        jobs[i].resolve(reply);
      }
      if(replies.verified)await replies.verified;
    }).catch(error=>{for(const job of jobs)job.reject(error);});
  }
  function submit({request,plan}){
    const {data}=request;
    const entry=request.blocks?{data,plan,blocks:request.blocks,literal:request.literal}:
      request.recipes?require('./compile_wave.cjs').compiledEntry(request,plan):{data,plan};
    deferred||=!!(entry.extra||entry.blocks);
    bytes+=entry.blocks?4*Math.max(data[2],entry.literal):data.byteLength+(entry.extra?.byteLength??0);
    resultBytes+=4*(plan?.output??compactWords(data[3],data[4],data[1]>=2));
    const result=new Promise((resolve,reject)=>waiting.push({entry,resolve,reject}));
    // All independent calls in a wave run up to their first await together.
    // No fixed delay and no need for an otherwise idle lane to fill a batch.
    if(!scheduled){scheduled=true;queueMicrotask(flush);}
    return result;
  }
  // Also bound the private result views surviving until a whole wave resolves.
  // This is a scheduling threshold, independent of per-frame wire validation.
  return {lane,submit,full:()=>bytes>=MAX_WORDS*(deferred?8:4)||resultBytes>=32*1024*1024};
}
module.exports={dispatchWaves,waveQueue};
