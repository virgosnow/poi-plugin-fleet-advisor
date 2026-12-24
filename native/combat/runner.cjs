'use strict';
const path=require('node:path');
const {execFile,spawn}=require('node:child_process');
const {promisify}=require('node:util');
const stats=require('./summary.cjs');
const {layout,verify,batch,RESEED,MAX_WORDS}=require('./batch.cjs');
const {MAGIC,SUMMARY_MAGIC,ADVANCED,compile,packet,decode,baseCounts}=require('./packet.cjs');
const battle=require('../../src/domain/combat/combat_battle');
const {TAG:AGGREGATE,summaryFrame}=require('./route_summary.cjs');

// FAPT aliases FAP1 on input. Only this reply ends in four little-endian
// float64 milliseconds, included in the frame length but not the route data.
const TIMED_ROUTE=0x46415054,PROFILE_WORDS=8;

function executable(dir){
  if(!path.isAbsolute(dir))throw Error('Expected absolute combat build directory');
  return path.join(dir,'combat.exe');
}
async function listDevices(dir){
  const {stdout}=await promisify(execFile)(executable(dir),['--list'],{windowsHide:true,timeout:15000});
  const devices=JSON.parse(stdout);
  if(!Array.isArray(devices)||devices.some(name=>typeof name!=='string'))throw Error('Invalid device list');
  return devices;
}

// Development-only persistent child. Never infer a response boundary from the
// size of a pipe read. A failed request poisons the stream until process exit.
class Runner {
  #route=null;
  #generation=0;
  #pool=null;
  constructor(dir,args){
    const child=this.child=spawn(executable(dir),args,{windowsHide:true});
    this.log='';
    this.lastProfile=null;
    this.coldGpu=args[0]==='--gpu';
    this.exited=new Promise(resolve=>child.once('close',code=>{
      this.fail(this.failure||Error(this.log.trim()||`Combat process closed (${code})`));
      resolve(code);
    }));
    child.on('error',error=>this.fail(error));
    child.stdin.on('error',error=>this.fail(error));
    child.stdout.on('error',error=>this.fail(error));
    child.stderr.on('data',data=>{this.log=(this.log+data).slice(-4096);});
    child.stdout.on('data',chunk=>this.receive(chunk));
  }
  fail(error){
    this.resident=null;this.#route=null;this.#pool=null;
    this.failure??=error;
    if(this.pending)this.pending.finish(this.failure);
    if(this.child.exitCode===null&&!this.child.killed)this.child.kill();
  }
  receive(chunk){
    const p=this.pending;
    if(!p||chunk.length>p.bytes.length-p.offset)return this.fail(Error('Unexpected combat output'));
    chunk.copy(p.bytes,p.offset);p.offset+=chunk.length;
    if(p.offset!==p.bytes.length)return;
    const w=p.words;
    if(w[0]!==p.tag||w[1]!==p.version||w[2]!==w.length||w[3]!==p.count)return this.fail(Error('Invalid combat response'));
    if(p.route){
      const end=4+p.rows[0].length;
      if(p.tag===TIMED_ROUTE){
        const times=new Float64Array(w.buffer,end*4,4);
        if(times.some(ms=>!Number.isFinite(ms)||ms<0))return this.fail(Error('Invalid route profile'));
        const [computeMs,uploadMs,downloadMs,validateMs]=times;
        this.lastProfile={computeMs,uploadMs,downloadMs,validateMs};
      }
      p.finish(null,w.subarray(4,end));return;
    }
    const values=[];
    try{
      let offset=4;
      for(const [i,row] of p.rows.entries()){
        const words=w.subarray(offset,offset+row.length);offset+=row.length;
        verify(words,p.seeds,row,p.multi?i+1:0);values.push(words);
      }
    }catch(error){return this.fail(error);}
    p.finish(null,p.multi?values:values[0]);
  }
  async run(input,options={}){
    const count=input[3];
    if(!(input instanceof Uint32Array)||input.length!==input[2]||input.length>MAX_WORDS||!(count>=1&&count<=524288)||
      input[6]!==input.length-count)throw Error('Invalid combat input');
    if(![MAGIC,SUMMARY_MAGIC].includes(input[0]))throw Error('Unknown combat protocol');
    return this.exchange(input,[layout(input,input[0]===SUMMARY_MAGIC,count)],null,options);
  }
  async runMany(tables,seeds,{summary=true,...options}={}){
    const {data,rows,resident}=batch(tables,seeds,summary,this.resident);
    return this.exchange(data,rows,resident,options);
  }
  async runArrivals(data,{signal,timeoutMs}={}){
    const {TAG,HEADER,STRIDE}=require('./arrival.cjs');
    const count=data[3];
    if(!(data instanceof Uint32Array)||data[0]!==TAG||data[1]!==1||data[2]!==data.length||data.length>MAX_WORDS||
      !count||count>16384||data[4]<8||data[6]!==HEADER+data[4]*data[5]||data[6]+count*STRIDE!==data.length)
      throw Error('Invalid arrival frame');
    const table=data.subarray(HEADER,HEADER+data[4]),row=layout(table,false,count);
    const seeds=Uint32Array.from({length:count},(_,i)=>data[data[6]+i*STRIDE]);
    return this.exchange(data,[{...row,seeds}],null,{signal,timeoutMs});
  }
  async runRoutes({data,output},{signal,timeoutMs}={}){
    const {TAG,WAVE_TAG,MAX_OUTPUT,MAX_EXPANDED}=require('./route_batch.cjs');
    const blocks=data?.[0]===require('./route_blocks.cjs').TAG;
    if(!(data instanceof Uint32Array)||!blocks&&data[0]!==TAG&&data[0]!==WAVE_TAG||data[1]!==1||data[2]!==data.length||data.length>MAX_WORDS||
      !data[3]||data[3]>16384||!data[4]||(blocks?data[4]>MAX_EXPANDED:data[4]>64||data[3]*data[4]>524288)||
      !Number.isInteger(output)||output<1||output>MAX_OUTPUT)throw Error('Invalid route batch frame');
    return this.exchange(data,[{length:output,route:true,compact:true}],null,{signal,timeoutMs});
  }
  async runRouteSummary(request,plan,{pool=false,signal,timeoutMs}={}){
    signal?.throwIfAborted();
    if(this.failure)throw this.failure;
    if(this.pending||this.closing)throw Error('Combat process busy or closing');
    if(pool)this.#pool??=require('./route_pool.cjs').createRoutePool();
    const frame=summaryFrame(request,plan,pool?this.#pool:null);
    if(!frame){
      if(plan)throw Error('Invalid route summary frame');
      return this.runRoute(request,{compact:true,resident:!request.opening,signal,timeoutMs});
    }
    if(!frame.pooled)this.#pool?.clear();
    const result=await this.exchange(frame.data,[{length:frame.output,route:true,compact:true}],null,{signal,timeoutMs});
    Object.assign(this.lastTransfer,{pooled:frame.pooled,reused:frame.reused,summary:!!plan});
    return result;
  }
  async runRoute(request,{resident=false,compact=false,...options}={}){
    const {ROUTE,STEP,WIDE_STEP,compactWords}=require('./route_packet.cjs'),input=request.data;
    if(!(input instanceof Uint32Array)||input[0]!==ROUTE||![1,2,3].includes(input[1])||input[2]!==input.length||
      input.length>MAX_WORDS||!input[3]||input[3]>16384||!input[4]||input[4]>12)throw Error('Invalid route frame');
    if(options.profile&&(resident||compact))throw Error('Route profiling requires a full detail frame');
    if(input[1]===3&&(!compact||resident))throw Error('Continuation requires a fresh compact route');
    const wide=input[1]>=2;
    const length=compact?compactWords(input[3],input[4],wide):input[3]*input[4]*(wide?WIDE_STEP:STEP);
    const frame=resident||compact?require('./route_transport.cjs').routeFrame(input,compact,
      resident?this.#route:null,this.#generation,request.identity):null;
    return this.exchange(frame?.data??input,[{length,route:true,compact}],null,options,frame);
  }
  async exchange(input,rows,resident,{signal,timeoutMs=this.coldGpu?120000:30000,profile=false},frame){
    signal?.throwIfAborted();
    if(this.failure)throw this.failure;
    if(this.pending||this.closing)throw Error('Combat process busy or closing');
    const timed=rows[0].route&&profile===true;
    const tag=timed?TIMED_ROUTE:input[0],version=input[1],count=input[3];
    if(tag!==AGGREGATE)this.#pool?.clear();
    const words=new Uint32Array(4+rows.length*rows[0].length+(timed?PROFILE_WORDS:0));
    this.lastProfile=null;this.coldGpu=false;
    this.resident=resident;
    this.#route=frame?.previous??null;
    if(frame)this.#generation=frame.generation;
    this.lastTransfer={sent:input.byteLength,received:words.byteLength,reseed:tag===RESEED||!!frame?.replay,
      ...(rows[0].route?{compact:rows[0].compact}:{})};
    return new Promise((resolve,reject)=>{
      const cancel=()=>this.fail(signal.reason);
      const timer=setTimeout(()=>this.fail(Error('Combat timeout')),timeoutMs);
      const finish=(error,value)=>{
        clearTimeout(timer);signal?.removeEventListener('abort',cancel);this.pending=null;
        if(error)reject(error);else resolve(value);
      };
      this.pending={tag,version,rows,multi:!!resident,route:rows[0].route,words,bytes:Buffer.from(words.buffer),
        offset:0,count,seeds:rows[0].route?null:rows[0].seeds??input.slice(-count),finish};
      signal?.addEventListener('abort',cancel,{once:true});
      const bytes=Buffer.from(input.buffer,input.byteOffset,input.byteLength);
      // Replace only the wire tag; don't mutate or copy the caller's large packet.
      if(timed)this.child.stdin.write(Buffer.from(Uint32Array.of(tag).buffer));
      this.child.stdin.write(timed?bytes.subarray(4):bytes);
    });
  }
  async close(){
    this.closing=true;
    if(this.pending)this.fail(Error('Combat process closed during request'));
    else this.child.stdin.end();
    const timer=setTimeout(()=>this.child.kill(),3000);
    try{return await this.exited;}finally{clearTimeout(timer);}
  }
}

// Offline callers opt into an explicit device. Do not retry a cancelled batch,
// mix partial results or promote an unsupported mechanic to an estimate.
async function simulateBatch({dir,gpu,threads=1,prepared,options={},seeds,signal,timeoutMs,summary=false}){
  signal?.throwIfAborted();
  const table=compile(prepared,options),failures=[];
  if(table){
    const input=packet(table,seeds,{summary});
    for(const [backend,number] of [['gpu',gpu],['cpu',threads]]){
      if(number==null)continue;
      signal?.throwIfAborted();
      const runner=new Runner(dir,['--'+backend,String(number)]);
      let words;
      try{
        // A driver can return well-framed but numerically wrong data. Qualify
        // this exact scenario before trusting the batch; never mix backends.
        const {reference,assertMatch}=require('./reference.cjs');
        const probe=seeds.subarray(0,Math.min(stats.GROUP,seeds.length));
        const checked=await runner.run(probe.length===seeds.length?input:packet(table,probe,{summary}),{signal,timeoutMs});
        const expected=reference(prepared,options,probe);
        if(summary){
          const gold=stats.summarize(prepared,expected,probe,options);
          if(checked.length!==gold.length||gold.some((word,i)=>word!==checked[i]))throw Error('Combat summary self-test failed');
        }else assertMatch(expected,checked,{name:prepared.nodeId},probe);
        words=probe.length===seeds.length?checked:await runner.run(input,{signal,timeoutMs});
      }catch(error){failures.push({backend,reason:error.message});}
      finally{await runner.close();}
      signal?.throwIfAborted();
      if(words)return {backend,failures,...readResults(prepared,options,seeds,summary,words,table[1])};
    }
  }
  if(!summary&&table&&(table[1]===ADVANCED||prepared.combined)&&prepared.landBase){
    // Use the same canonical slot order (including skipped waves) on fallback.
    const {reference}=require('./reference.cjs'),row={results:[],baseCounts:[],enemyCounts:[]};
    for(let start=0;start<seeds.length;start+=1024){
      if(start)await new Promise(resolve=>setImmediate(resolve));
      signal?.throwIfAborted();
      const slice=seeds.subarray(start,start+1024);
      const part=readResults(prepared,options,slice,false,reference(prepared,options,slice),ADVANCED);
      for(const key of Object.keys(row))row[key].push(...part[key]);
    }
    return {backend:'js',failures,...row};
  }
  if(summary&&table){
    // Bound fallback memory and allow cancellation between complete groups.
    const {reference}=require('./reference.cjs'),groups=[];
    for(let start=0;start<seeds.length;start+=stats.GROUP*16){
      if(start)await new Promise(resolve=>setImmediate(resolve));
      signal?.throwIfAborted();
      const slice=seeds.subarray(start,start+stats.GROUP*16),detail=reference(prepared,options,slice);
      const sums=stats.summarize(prepared,detail,slice,options);
      for(const row of stats.decodeSummary(prepared,sums))groups.push({...row,start:start+row.start});
    }
    return {backend:'js',failures,groups};
  }
  // Unsupported scenarios may include combined fleets or partial readings;
  // return their original result objects instead of inventing FAS1 counts.
  const plan=options.plan??battle.scenarioPlan(prepared);
  const counts=[];
  const results=Array.from(seeds,seed=>{
    const landBaseState=structuredClone(options.landBaseState??{counts:{}});
    const result=battle.runScenario(prepared,battle.random(seed),{...options,plan,landBaseState});
    if(prepared.landBase)counts.push(landBaseState.counts);
    return result;
  });
  return {backend:'js',failures,results,...(counts.length?{baseCounts:counts}:{})};
}
function readResults(prepared,options,seeds,summary,words,version){
  if(summary)return {groups:stats.decodeSummary(prepared,words)};
  const row={results:Array.from(seeds,(_,i)=>decode(prepared,options,words,i))};
  if(prepared.landBase){
    row.baseCounts=Array.from(seeds,(_,i)=>baseCounts(prepared,words,i));
    if(version===ADVANCED||prepared.combined)row.enemyCounts=Array.from(seeds,(_,i)=>{
      const offset=prepared.combined?i*101+65:i*88+52;
      return Array.from(words.subarray(offset,offset+prepared.landBase.enemySlots.length));
    });
  }
  return row;
}

// Public offline batch boundary: qualify every fleet, not merely the first
// one. If a device fails, discard its entire output before switching backend.
async function simulateMany({dir,gpu,threads=1,scenarios,seeds,summary=true,signal,timeoutMs,
  reuse=require('./reuse.cjs').createReuse()}){
  signal?.throwIfAborted();
  if(!Array.isArray(scenarios)||!scenarios.length||scenarios.length>64||!(seeds instanceof Uint32Array)||
    !seeds.length||seeds.length*scenarios.length>524288)throw RangeError('Invalid combat batch size');
  const inputs=scenarios.map(({prepared,options={}})=>({prepared,options,table:reuse.compile(prepared,options)}));
  const failures=[],tables=inputs.map(row=>row.table);
  if(tables.every(Boolean)){
    const {reference,assertMatch}=require('./reference.cjs');
    const probe=seeds.slice(0,stats.GROUP);
    const expected=inputs.map(({prepared,options})=>{
      const detail=reference(prepared,options,probe);
      return summary?stats.summarize(prepared,detail,probe,options):detail;
    });
    for(const [backend,number] of [['gpu',gpu],['cpu',threads]]){
      if(number==null)continue;
      signal?.throwIfAborted();
      const runner=new Runner(dir,['--'+backend,String(number)]);
      try{
        const run=batchSeeds=>runner.runMany(tables,batchSeeds,{summary,signal,timeoutMs});
        const checked=await run(probe);
        for(const [i,gold] of expected.entries()){
          if(summary){
            if(checked[i]?.length!==gold.length||gold.some((value,k)=>checked[i][k]!==value))
              throw Error('Combat batch summary mismatch: '+i);
          }else assertMatch(gold,checked[i],inputs[i],probe);
        }
        const results=probe.length===seeds.length?checked:await run(seeds);
        signal?.throwIfAborted();
        return {backend,failures,fleets:inputs.map(({prepared,options,table},i)=>
          readResults(prepared,options,seeds,summary,results[i],table[1]))};
      }catch(error){failures.push({backend,reason:error.message});}
      finally{await runner.close();signal?.throwIfAborted();}
    }
  }
  const fleets=[];
  for(const {prepared,options} of inputs){
    signal?.throwIfAborted();
    const {backend,failures:unused,...row}=await simulateBatch({prepared,options,seeds,threads:null,summary,signal});
    fleets.push(row);
  }
  return {backend:'js',failures,fleets};
}
module.exports={listDevices,Runner,simulateBatch,simulateMany};
