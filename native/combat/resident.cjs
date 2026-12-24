'use strict';
const zlib=require('node:zlib');
const {MAX_WORDS}=require('./batch.cjs');
const {ROUTE,HEADER}=require('./route_packet.cjs');
const TAG=0x46414931,PAGE=512,SLOTS=8192,PATCH=0x80000000;
const words=a=>a instanceof Uint32Array&&a.buffer instanceof ArrayBuffer;

// In FAP1 even the initial HP and morale are per request. Keep everything up
// through the last draw / v3 arrival out of both the dictionary and its index.
function prefixLength(data,samples){
  const version=data[1],steps=data[4],rows=data[6];
  if(data[0]!==ROUTE||version<1||version>3||data[2]!==data.length||data[3]!==samples||
    !samples||samples>16384||!steps||steps>12||!data[5]||data[5]>6||!rows||rows>512)return 0;
  const prefix=HEADER+5*rows+samples*(4*steps+(version===3?13:0));
  return prefix<data.length&&data[HEADER]===prefix?prefix:0;
}

// One synchronous encoder per child. Only new page images consume a ring slot
// (16 MiB of values). A hit neither copies the image nor advances the page ID.
function createResident(){
  // One backing slab per process, not an ArrayBuffer allocation per changed
  // page. Publish only after the complete frame has been encoded.
  const ring=[],index=new Map(),diff=new Uint32Array(PAGE),slab=new Uint32Array(PAGE*SLOTS);
  const backing=Buffer.from(slab.buffer);
  let last=0,generation=0,previous=[[],[]];
  function pack(entries,limit=MAX_WORDS){
    if(!Array.isArray(entries)||!entries.length||entries.length>64||generation===0xffffffff||
      !Number.isInteger(limit)||limit<7||limit>MAX_WORDS)return null;
    const samples=entries[0]?.data?.[3],pending=[],local=new Map();
    const expected=entries.reduce((sum,e)=>sum+(e?.data?.length??0)+(e?.extra?.length??0),0);
    let wire=new Uint32Array(Math.min(limit,Math.max(4096,expected>>>2))),pos=7,reused=0,source=previous;
    function reserve(n){
      if(pos+n>limit)return false;
      if(pos+n>wire.length){
        const next=new Uint32Array(Math.min(limit,Math.max(pos+n,wire.length*2)));
        next.set(wire);wire=next;
      }
      return true;
    }
    // Restart the page grid for each FAC1 table, then the row's remaining
    // overlays/appendix, and independently for the opaque compiler recipe.
    function segment(src,start,end,recipe,hints){
      const prior=source[recipe];
      for(let at=start;at<end;at+=PAGE){
        const size=Math.min(PAGE,end-at),latest=last+pending.length;
        const bytes=Buffer.from(src.buffer,src.byteOffset+at*4,size*4);
        const hint=prior[hints.length];
        const base=hint&&latest-hint<SLOTS?(hint>last?pending[hint-last-1]:ring[hint%SLOTS]):null;
        // Fast path for repeated candidates; CRC is only an index for moved
        // pages. Both paths compare all bytes, even under a hash collision.
        if(base&&base.bytes.equals(bytes)){
          if(!reserve(1))return false;
          wire[pos++]=hint;hints.push(hint);reused+=size;continue;
        }
        const key=zlib.crc32(bytes)+recipe*0x100000000;
        const hit=local.get(key)??index.get(key);
        if(hit&&latest-hit.id<SLOTS&&hit.bytes.equals(bytes)){
          if(!reserve(1))return false;
          wire[pos++]=hit.id;hints.push(hit.id);reused+=size;continue;
        }
        if(latest===PATCH-1)return false;
        // Literal: 0, words. Sparse replacement: high bit | base ID, number
        // of changes, sorted (offset,value) pairs. Both publish one new ID.
        let n=0;
        if(base&&base.bytes.length===size*4){
          // Dense differences cost less to send literally. Stop early; a
          // word-for-word scan of two dissimilar 2 KiB pages saves little.
          const stop=Math.min(64,size);
          for(let j=0;j<size;j++)if(src[at+j]!==base.values[j]){
            diff[n++]=j;diff[n++]=src[at+j];
            if(n>=stop){n=0;break;}
          }
        }
        if(n&&n<size){
          if(!reserve(2+n))return false;
          wire[pos++]=PATCH+hint;wire[pos++]=n/2;
          wire.set(diff.subarray(0,n),pos);pos+=n;reused+=size-n/2;
        }else{
          if(!reserve(1+size))return false;
          wire[pos++]=0;wire.set(src.subarray(at,at+size),pos);pos+=size;
        }
        const image={key,id:latest+1,bytes,values:src.subarray(at,at+size)};
        pending.push(image);local.set(key,image);hints.push(image.id);
      }
      return true;
    }
    let count=0,expanded=0,length=0,reusedWords=0,added=0;
    members:for(const entry of entries){
      const {data,extra}=entry??{};
      if(!words(data)||!words(extra)||expanded+data.length+extra.length>4*MAX_WORDS)break;
      const prefix=prefixLength(data,samples),tiers=data[1]===1?4:1;
      if(!prefix||!reserve(1+prefix))break;
      wire[pos++]=extra.length;wire.set(data.subarray(0,prefix),pos);pos+=prefix;
      const hints=[[],[]];
      for(let i=0;i<data[6];i++){
        const row=HEADER+5*i,end=i+1===data[6]?data.length:data[row+5],width=data[row+1];
        let start=data[row];
        if(end>data.length||!width||start+tiers*width+data[row+2]>end||data[row+3]>2||data[row+4]>1)break members;
        for(let j=0;j<tiers;j++,start+=width)if(!segment(data,start,start+width,0,hints[0]))break members;
        if(!segment(data,start,end,0,hints[0]))break members;
      }
      if(!segment(extra,0,extra.length,1,hints[1]))break;
      source=hints;count++;expanded+=data.length+extra.length;
      length=pos;reusedWords=reused;added=pending.length;
    }
    if(!count)return null;
    // Publish only the complete prefix. Never retain the caller's buffers or
    // the wire, including for a sparse image whose base has since been evicted.
    for(let i=Math.max(0,added-SLOTS);i<added;i++){
      const image=pending[i],slot=image.id%SLOTS,old=ring[slot];
      if(old&&index.get(old.key)===old)index.delete(old.key);
      const start=slot*PAGE,end=start+image.values.length;
      slab.set(image.values,start);
      image.values=slab.subarray(start,end);
      image.bytes=backing.subarray(start*4,end*4);
      ring[slot]=image;index.set(image.key,image);
    }
    previous=source;last+=added;
    wire.set([TAG,1,length,samples,++generation,count,expanded]);
    return {data:wire.subarray(0,length),count,reusedWords,literalWords:expanded-reusedWords};
  }
  return {pack};
}
module.exports={TAG,createResident};
