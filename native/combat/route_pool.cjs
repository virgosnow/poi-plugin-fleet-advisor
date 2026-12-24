'use strict';
const zlib=require('node:zlib');
const {MAX_WORDS}=require('./batch.cjs');
const {ROUTE,HEADER}=require('./route_packet.cjs');
const FRAMES=4,ENTRY=5;

// The directory's absolute offsets, choices and optional arrivals always travel
// with the request. A row ends after all morale tiers/patches AND its appendix.
function layout(data){
  if(!(data instanceof Uint32Array)||!(data.buffer instanceof ArrayBuffer)||data.length<HEADER||data.length>=MAX_WORDS||
    data[0]!==ROUTE||data[1]<1||data[1]>3||data[2]!==data.length)return null;
  const samples=data[3],steps=data[4],own=data[5],count=data[6];
  if(!samples||samples>16384||!steps||steps>12||!own||own>6||!count||count>512)return null;
  const prefix=HEADER+count*ENTRY+samples*(steps*4+(data[1]===3?13:0));
  if(prefix>=data.length||data[HEADER]!==prefix)return null;
  const rows=[];
  for(let i=0;i<count;i++){
    const at=HEADER+i*ENTRY,start=data[at],end=i+1<count?data[at+ENTRY]:data.length;
    const width=data[at+1],extra=data[at+2],kind=data[at+3],triple=data[at+4];
    const body=end-start-extra;
    if(end>data.length||width<68||width>body||kind>2||triple>1)return null;
    if(data[1]===1){
      if(body!==4*width)return null;
    }else{
      const p=start+width,tiers=data[start+1]===6?5:4;
      if(body<width+tiers||data[p]!==tiers||data[p+tiers-1]!==body-width)return null;
      for(let j=1;j<tiers;j++)if(data[p+j]<data[p+j-1]||(data[p+j]-data[p+j-1])%2)return null;
    }
    const bytes=Buffer.from(data.buffer,data.byteOffset+start*4,(end-start)*4);
    rows.push({start,end,bytes,key:`${width}:${extra}:${kind}:${triple}:${zlib.crc32(bytes)}`});
  }
  return {rows,prefix};
}

// [mode, generation, FAP1 prefix, ...]. Raw (0) appends the original suffix.
// Indexed (1) appends one (generation, zero-based row) pair per directory entry,
// then the literal rows in order. Only (0,0) denotes a literal. See route_pool.hpp.
function createRoutePool(){
  const frames=[];
  let generation=0,words=0;
  // Per child, never recycle a generation, even across protocol switches.
  function clear(){frames.length=0;words=0;}
  function pack(request,overhead=0){
    const data=request?.data;
    if(!Number.isInteger(overhead)||overhead<0||overhead>MAX_WORDS||data?.length>MAX_WORDS-overhead||
      request?.owner||generation===0xffffffff){clear();return null;}
    const parts=layout(data);
    if(!parts){clear();return null;}
    if(frames.length&&frames[0].version!==data[1])clear();
    const {rows,prefix}=parts,index=new Map(),refs=new Uint32Array(2*rows.length);
    let reused=0,omitted=0;
    const stored=Buffer.from(data.buffer,data.byteOffset+prefix*4,(data.length-prefix)*4);
    const snapshot=Buffer.allocUnsafeSlow(stored.length);stored.copy(snapshot);
    for(const [i,{key,bytes,start,end}] of rows.entries()){
      // CRC only narrows the search. Do not expose even an earlier literal in
      // this frame to lookup, or retain the caller's backing store on a miss.
      for(const frame of frames){
        const hit=frame.index.get(key)?.find(row=>row.bytes.equals(bytes));
        if(!hit)continue;
        refs[2*i]=frame.generation;refs[2*i+1]=hit.id;
        reused++;omitted+=end-start;break;
      }
      if(!index.has(key))index.set(key,[]);
      index.get(key).push({id:i,bytes:snapshot.subarray((start-prefix)*4,(end-prefix)*4)});
    }
    const indexed=omitted>refs.length+2;
    const length=data.length+2+(indexed?refs.length-omitted:0);
    if(length>MAX_WORDS-overhead){clear();return null;}
    // Reserve the envelope in the same allocation. The caller fills it
    // without copying the payload into another multi-megabyte buffer.
    const payload=new Uint32Array(length+overhead).subarray(overhead);
    payload[0]=Number(indexed);payload[1]=generation+1;
    if(!indexed)payload.set(data,2);
    else{
      payload.set(data.subarray(0,prefix),2);
      payload.set(refs,2+prefix);
      let pos=2+prefix+refs.length;
      for(const [i,{start,end}] of rows.entries())if(!refs[2*i]){
        payload.set(data.subarray(start,end),pos);pos+=end-start;
      }
    }
    // Synchronous stream: a failed exchange/validation must clear both peers
    // before the next call. Charge hits too, independent of shared storage.
    const size=data.length-prefix;
    frames.unshift({version:data[1],generation:++generation,index,size});words+=size;
    while(frames.length>FRAMES||words>MAX_WORDS)words-=frames.pop().size;
    return {payload,reused:indexed?reused:0,savedWords:Math.max(0,data.length-length)};
  }
  return {pack,clear};
}
module.exports={createRoutePool};
