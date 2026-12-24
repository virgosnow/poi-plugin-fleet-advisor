'use strict';
const {isDeepStrictEqual}=require('node:util');
const {evaluateRoute,LIMITS}=require('../../src/domain/combat/route_estimate');
const {EXTENDED}=require('../../src/domain/combat/forecast_samples');
const {Runner}=require('./runner.cjs');
const {routePacket,unpackRoute,summarizeRoute}=require('./route_packet.cjs');
const {routeReference}=require('./route_reference.cjs');
const {routeMetrics,assertRouteMetrics}=require('./route_metrics.cjs');

// Offline only. Use the real route planner, including smoke decisions. The
// public JS prefix is paid preparation, not part of the native sample count.
function prepareRoute({store,scheme,profile,options={}},seed,samples){
  const run=(count,series)=>evaluateRoute(store,scheme,profile,
    {...options,seed,samples:count,recordNodeVictories:true},series);
  const fallback=()=>run(samples,{runs:new Map(),includeThreats:false});
  if(profile?.routePaths?.length!==1||!profile.routePaths[0]?.nodes||options.adaptive||options.checkpoints||
    options._singleBranch||!Number.isSafeInteger(seed)||!Number.isInteger(samples)||samples%2||
    samples<LIMITS.samples||samples>EXTENDED)return {fallback,reason:'Requires one fixed path and a fixed JS sample budget'};
  const series={runs:new Map(),includeThreats:false},count=Math.min(64,samples);
  const js=run(count,series),context=series.runs.get(profile);
  if(js.status!=='estimated'||js.samples!==count||series.runs.size!==1||!context||context.branchUncertain||
    !isDeepStrictEqual(context.path,profile.routePaths[0].nodes))
    return {fallback,reason:js.reasons?.join('; ')||'Route preparation incomplete'};
  return {context,js,fallback};
}

function qualifyRoute(context,js,seed){
  const expected=routeReference(context,seed,js.samples);
  assertRouteMetrics(routeMetrics(context,expected),js);
  return expected;
}

function checkRoute(request,words,expected,detail=false,compact=false){
  const journeys=detail?unpackRoute(request,words):null;
  const {metrics,probe}=journeys?{metrics:routeMetrics(request.context,journeys),probe:journeys.slice(0,expected.length)}:
    summarizeRoute(request,words,expected.length,compact);
  if(!isDeepStrictEqual(probe,expected))throw Error('Route prefix self-test failed');
  return {metrics,...(journeys?{journeys}:{})};
}

function routeResult(context,checked){
  const {journeys,nodes,target,enrouteSevere,balance,uncertain}=checked.metrics;
  const warnings=new Set(context.warnings);
  if(uncertain)warnings.add('不同参考场景的档位接近边界，结果可能变化');
  // Keep node victories internally for summary validation and opening reuse.
  // JS comparisons expose only target victories (and explicit ASW reviews).
  const diagnostics={journeys,enrouteSevere,target,supplyEstimates:context.supplyEstimates.map(row=>({...row})),
    nodes:context.recordNodeVictories===false?nodes.map(node=>{
      if(node.zeroSunk!=null)return node;
      const {sVictories,...reading}=node;return reading;
    }):nodes};
  const result={status:'estimated',balance,threats:context.threats,reasons:[...warnings],samples:journeys.samples,
    uncertain,diagnostics,path:context.path};
  return {result,...checked};
}
function availableDevices(gpu,threads,session,failures){
  return [['gpu',gpu],['cpu',threads]].filter(([backend,number])=>{
    if(number==null)return false;
    if(!session?.disabled.has(backend))return true;
    failures.push({backend,reason:session.disabled.get(backend),disabled:true});
    return false;
  });
}
function copyInput({store,scheme,profile,options={}}){
  const {now,...params}=options;
  const input=structuredClone({store,scheme,profile,options:params});
  input.options.now=now;
  return input;
}
async function execute({dir,gpu,threads=1,signal,timeoutMs,detail=false,reuse,
  store,scheme,profile,options={},seed=options.seed??0,samples=options.samples??LIMITS.samples},session){
  signal?.throwIfAborted();
  const failures=[];
  const jsOnly=run=>{
    signal?.throwIfAborted();
    const result=run();
    signal?.throwIfAborted();
    return {backend:'js',failures,result};
  };
  const direct=()=>evaluateRoute(store,scheme,profile,{...options,seed,samples,recordNodeVictories:true},
    {runs:new Map(),includeThreats:false});
  if(!dir||gpu==null&&threads==null)return jsOnly(direct);
  const devices=availableDevices(gpu,threads,session,failures);
  const start=performance.now();
  if(!devices.length)return jsOnly(direct);
  // No mutable caller-owned fleet or map survives across the async boundary.
  // Closures (including engagement samplers) are created by evaluateRoute on
  // this private copy, never serialized or reconstructed from JSON.
  let input;
  try{input=session?{store,scheme,profile,options}:copyInput({store,scheme,profile,options});}
  catch{failures.push({backend:'prepare',reason:'Route input is not isolated data'});return jsOnly(direct);}
  const {context,js,fallback,reason}=prepareRoute(input,seed,samples);
  signal?.throwIfAborted();
  let request,expected;
  try{
    if(!context)throw Error(reason);
    request=routePacket(context,seed,samples,reuse);
    if(!request)throw Error('Unsupported route tables or frame budget');
    if(session)request.identity.ships=scheme.ships.map(s=>[s.id,s.slots,s.ex]);
    expected=qualifyRoute(context,js,seed);
  }catch(error){
    failures.push({backend:'prepare',reason:error.message});
    return jsOnly(fallback);
  }
  const prepareMs=performance.now()-start;
  for(const [backend,number] of devices){
    signal?.throwIfAborted();
    const compact=!!session&&!detail,begin=performance.now();
    let runner,checked,received;
    try{
      runner=session?session.acquire(backend,number):new Runner(dir,['--'+backend,String(number)]);
      const words=await runner.runRoute(request,{signal,timeoutMs,resident:!!session,compact});
      received=performance.now();
      signal?.throwIfAborted();
      checked=checkRoute(request,words,expected,detail,compact);
    }catch(error){
      failures.push({backend,reason:error?.message||'Route calculation failed'});
      if(session&&!signal?.aborted)session.disabled.set(backend,failures.at(-1).reason);
    }finally{
      if(session){
        if(!checked||signal?.aborted)await session.release();
      }else if(runner){
        const code=await runner.close();
        if(checked&&code!==0){checked=null;failures.push({backend,reason:'Unexpected route process exit'});}
      }
      signal?.throwIfAborted();
    }
    if(checked){
      const transfer={...runner.lastTransfer,frames:1,expandedBytes:request.data.byteLength,prepareMs,
        packMs:0,exchangeMs:received-begin,checkMs:performance.now()-received};
      return {backend,scope:'fixed-path',failures,...routeResult(context,checked),...(session?{transfer}:{})};
    }
  }
  return jsOnly(fallback);
}
function simulateRoute(input){return execute(input);}

const yieldTurn=()=>new Promise(resolve=>setImmediate(resolve));
function jsFleet({store,scheme,profile,options},seed,samples){
  return {result:evaluateRoute(store,scheme,profile,{...options,seed,samples,recordNodeVictories:true},
    {runs:new Map(),includeThreats:false})};
}
async function executeMany({candidates,seed=0,samples=LIMITS.samples,signal,timeoutMs,dir,gpu,threads},session){
  const {routeBatches}=require('./route_batch.cjs');
  const failures=[],devices=dir?availableDevices(gpu,threads,session,failures):[];
  const fallback=async()=>{
    const fleets=[];
    for(const candidate of candidates){
      if(fleets.length)await yieldTurn();
      signal?.throwIfAborted();
      fleets.push(jsFleet(candidate,seed,samples));
    }
    signal?.throwIfAborted();
    return {backend:'js',failures,fleets};
  };
  for(const [backend,number] of devices){
    const fleets=[],transfer={sent:0,received:0,frames:0,expandedBytes:0,prepareMs:0,packMs:0,exchangeMs:0,checkMs:0};
    // At most one physical batch is retained for dispatch. On device failure
    // the entire logical batch restarts, including any prior successful frames.
    function* requests(){
      for(const candidate of candidates){
        signal?.throwIfAborted();
        const start=performance.now();
        const {context,js,reason}=prepareRoute(candidate,seed,samples);
        if(!context)throw Error(reason);
        const request=routePacket(context,seed,samples,session.templates.compiler());
        if(!request)throw Error('Unsupported route batch member');
        request.expected=qualifyRoute(context,js,seed);
        transfer.prepareMs+=performance.now()-start;
        yield request;
      }
    }
    const batches=routeBatches(requests());
    let preparing=true;
    try{
      for(;;){
        signal?.throwIfAborted();
        const start=performance.now(),prior=transfer.prepareMs;
        const {done,value:frame}=batches.next();
        transfer.packMs+=performance.now()-start-(transfer.prepareMs-prior);
        if(done)break;
        await yieldTurn();signal?.throwIfAborted();
        preparing=false;
        const begin=performance.now(),runner=session.acquire(backend,number);
        const words=await runner.runRoutes(frame,{signal,timeoutMs});
        const received=performance.now();
        signal?.throwIfAborted();
        transfer.exchangeMs+=received-begin;
        transfer.frames++;transfer.sent+=runner.lastTransfer.sent;transfer.received+=runner.lastTransfer.received;
        transfer.expandedBytes+=frame.data[5]*4;
        if(words.length!==frame.output)throw Error('Invalid route batch output length');
        for(const {request,owner,offset,length} of frame.members){
          if(owner!==fleets.length+1)throw Error('Invalid route batch order');
          const checked=checkRoute({...request,owner},words.subarray(offset,offset+length),request.expected,false,true);
          fleets.push(routeResult(request.context,checked));
        }
        transfer.checkMs+=performance.now()-received;
        preparing=true;
      }
      if(fleets.length!==candidates.length)throw Error('Incomplete route batch');
      return {backend,scope:'fixed-path',failures,fleets,transfer};
    }catch(error){
      batches.return();
      if(!preparing)await session.release();
      signal?.throwIfAborted();
      const reason=error?.message||'Route batch failed';
      failures.push({backend:preparing?'prepare':backend,reason});
      if(preparing)break;
      session.disabled.set(backend,reason);
    }
  }
  return fallback();
}

// A session owns one child at a time and one bounded set of numeric tables.
// Admission snapshots inputs before queueing. Closing drains accepted work;
// aborting an individual job never cancels another job or retries its samples.
function createRouteSession({dir,gpu,threads=1,idleMs=30000,timeoutMs}={}){
  if(!Number.isInteger(idleMs)||idleMs<0||idleMs>0x7fffffff)throw RangeError('Invalid route idle timeout');
  const reuse=require('./reuse.cjs').createReuse(),queue=[];
  let runner,timer,draining,closing;
  const state={
    templates:require('./route_templates.cjs').routeTemplates(),
    disabled:new Map(),
    acquire(backend,number){
      return runner??=new Runner(dir,['--'+backend,String(number)]);
    },
    async release(){
      const previous=runner;runner=null;
      if(previous)await previous.close();
    }
  };
  async function reset(){
    reuse.clear();state.templates.clear();state.disabled.clear();
    await state.release();
  }
  function scheduleIdle(){
    if(!idleMs||closing)return;
    timer=setTimeout(()=>{
      // Serialize even idle shutdown with the next request. No old child may
      // overlap the creation of a new one on the same device.
      draining=reset().finally(()=>{
        draining=null;
        if(queue.length)start();
      });
    },idleMs);
    timer.unref();
  }
  async function drain(){
    while(queue.length){
      const job=queue.shift();
      job.signal?.removeEventListener('abort',job.cancel);
      try{job.resolve(await job.execute(job.input,state));}
      catch(error){job.reject(error);}
    }
  }
  function resume(){
    draining=null;
    if(queue.length)start();else scheduleIdle();
  }
  function start(){
    clearTimeout(timer);
    if(!draining)draining=Promise.resolve().then(drain).finally(resume);
  }
  async function enqueue(input,many){
    if(closing)throw Error('Route session closed');
    const {signal,seed,samples,detail,candidates}=input;
    signal?.throwIfAborted();
    if(many&&(!Array.isArray(candidates)||!candidates.length||candidates.length>64||
      Array.from(candidates).some(c=>!c||typeof c!=='object')))throw RangeError('Invalid route batch size or candidate');
    const weight=many?candidates.length:1;
    if(queue.reduce((n,job)=>n+job.weight,weight)>64)throw Error('Route session queue full');
    let copy;
    try{copy=many?{candidates:candidates.map(copyInput)}:copyInput(input);}
    catch{
      if(many){
        const fleets=candidates.map(c=>{signal?.throwIfAborted();return jsFleet(c,seed??0,samples??LIMITS.samples);});
        signal?.throwIfAborted();
        return {backend:'js',failures:[{backend:'prepare',reason:'Route batch is not isolated data'}],fleets};
      }
      // A non-copyable input cannot be held for later. Evaluate it now, on
      // the caller thread, without exposing it to the resident child or LRU.
      const row=await execute({...input,dir:null});
      row.failures.push({backend:'prepare',reason:'Route input is not isolated data'});
      return row;
    }
    signal?.throwIfAborted();
    return new Promise((resolve,reject)=>{
      const job={signal,resolve,reject,weight,execute:many?executeMany:execute,input:{...copy,dir,gpu,threads,reuse,signal,seed,samples,detail,
        timeoutMs:input.timeoutMs??timeoutMs}};
      job.cancel=()=>{
        const index=queue.indexOf(job);
        if(index>=0){queue.splice(index,1);reject(signal.reason);}
      };
      signal?.addEventListener('abort',job.cancel,{once:true});
      queue.push(job);start();
    });
  }
  function close(){
    clearTimeout(timer);
    return closing??=Promise.resolve().then(async()=>{
      while(draining)await draining;
      await reset();
    });
  }
  return {run:input=>enqueue(input,false),runMany:input=>enqueue(input,true),close};
}
module.exports={prepareRoute,qualifyRoute,checkRoute,routeResult,simulateRoute,createRouteSession};
