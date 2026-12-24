'use strict';
const {isProxy}=require('node:util').types;
const packet=require('./packet.cjs');

// A bucket is only a search hint. Never use an object identity, abbreviated
// key, or hash as proof that two mutable battle inputs are the same.
function field(x,k){
  if(x&&typeof x==='object'&&!isProxy(x))return Object.getOwnPropertyDescriptor(x,k)?.value;
}
function bucket(p,o){
  const a=field(p,'allies'),b=field(p,'foes');
  return [field(p,'kind'),field(p,'area'),field(p,'nodeId'),field(a,'length'),field(b,'length'),
    ...Array.from({length:6},(_,i)=>field(field(a,i),'id')),field(field(b,0),'id'),field(o,'engagement'),field(o,'smokeLevel')]
    .map(v=>typeof v==='string'?v.slice(0,32):typeof v==='number'?v:'').join(':');
}

// Keep the keys alongside their detached values. Hits only walk the incoming
// data, without serializing it or making another input copy. Accessors, proxies,
// custom prototypes and non-data values bypass reuse rather than being coerced.
const skip=Symbol('skip');
function snapshot(input,limit,freeze=false){
  let bytes=0;
  const seen=new Map();
  function copy(x,depth){
    bytes+=16;
    if(bytes>limit||depth>64)throw skip;
    if(typeof x==='string')bytes+=2*x.length;
    if(x==null||['number','boolean','string'].includes(typeof x))return x;
    if(typeof x!=='object'||isProxy(x))throw skip;
    if(seen.has(x))return seen.get(x);
    const proto=Object.getPrototypeOf(x),array=Array.isArray(x);
    if(proto!==(array?Array.prototype:Object.prototype))throw skip;
    const keys=Object.getOwnPropertyNames(x),values=[];
    bytes+=96+keys.length*24;
    if(bytes>limit||Object.getOwnPropertySymbols(x).length)throw skip;
    const result=freeze?(array?[]:{}):{proto,keys,values};
    seen.set(x,result);
    for(const key of keys){
      const d=Object.getOwnPropertyDescriptor(x,key);
      if(typeof key!=='string'||!('value' in d)||!d.enumerable&&!(array&&key==='length'))throw skip;
      bytes+=2*key.length;
      const value=copy(d.value,depth+1);
      if(freeze)Object.defineProperty(result,key,{...d,value});
      else values.push(value);
    }
    return freeze?Object.freeze(result):result;
  }
  try{
    const value=copy(input,0);
    if(bytes<=limit)return {value,bytes};
  }catch(e){if(e!==skip)throw e;}
}
function matches(x,saved,seen){
  if(!saved||typeof saved!=='object')return Object.is(x,saved);
  if(!x||typeof x!=='object'||isProxy(x)||Object.getPrototypeOf(x)!==saved.proto)return false;
  if(seen.has(saved))return seen.get(saved)===x;
  seen.set(saved,x);
  const {keys,values}=saved;
  if(Object.getOwnPropertyNames(x).length!==keys.length||Object.getOwnPropertySymbols(x).length)return false;
  for(let i=0;i<keys.length;i++){
    const d=Object.getOwnPropertyDescriptor(x,keys[i]);
    if(!d||!('value' in d)||!d.enumerable&&!(keys[i]==='length'&&Array.isArray(x))||
      !matches(d.value,values[i],seen))return false;
  }
  return true;
}

function createReuse({maxBytes=32*1024*1024,maxEntries=8192}={}){
  if(!Number.isSafeInteger(maxBytes)||maxBytes<0||!Number.isSafeInteger(maxEntries)||maxEntries<0)
    throw RangeError('Invalid combat reuse limit');
  const lru=new Set(),indexes={table:new Map(),scratch:new Map(),damage:new Map(),actor:new Map()};
  let bytes,evictions,bypasses,stats;
  function clear(){
    lru.clear();bytes=evictions=bypasses=0;stats={};
    for(const [kind,index] of Object.entries(indexes)){
      index.clear();stats[kind]={hits:0,misses:0,entries:0,bytes:0};
    }
  }
  clear();
  function touch(entry){
    stats[entry.kind].hits++;lru.delete(entry);lru.add(entry);
    return entry.value;
  }
  function evict(entry){
    const {kind,key,size}=entry,index=indexes[kind];
    if(kind==='table'){
      const rows=index.get(key);rows.splice(rows.indexOf(entry),1);
      if(!rows.length)index.delete(key);
    }else index.delete(key);
    lru.delete(entry);bytes-=size;evictions++;
    stats[kind].entries--;stats[kind].bytes-=size;
  }
  function store(entry){
    const {size,kind,key}=entry,index=indexes[kind];
    while(bytes+size>maxBytes||lru.size>=maxEntries)evict(lru.values().next().value);
    if(kind==='table'){
      const rows=index.get(key)||[];
      // Bound the cost even when many fits share the same coarse hint.
      if(rows.length===8)evict(rows[7]);
      rows.unshift(entry);index.set(key,rows);
    }else index.set(key,entry);
    lru.add(entry);bytes+=size;stats[kind].entries++;stats[kind].bytes+=size;
  }
  function compile(prepared,options={},templatesOnly=false,context){
    if(!maxEntries||!maxBytes){bypasses++;return packet.compile(prepared,options,undefined,context);}
    const key=templatesOnly?null:bucket(prepared,options),rows=indexes.table.get(key),args=[options,prepared];
    if(rows)for(const [i,row] of rows.entries()){
      if(!matches(args,row.input,new Map()))continue;
      if(i){rows.splice(i,1);rows.unshift(row);}
      return touch(row).slice();
    }
    if(!templatesOnly)stats.table.misses++;
    // A later phase can still reject the entire node. Stage misses until the
    // compiler succeeds, without displacing live entries for unsupported nodes.
    const pending=[],local=new Map();
    let remaining=maxBytes;
    function template(kind,key,build){
      const entry=indexes[kind].get(key);
      if(entry)return touch(entry);
      const id=kind+':'+key,prior=local.get(id);
      if(prior)return prior.value;
      stats[kind].misses++;
      const raw=build(),overhead=192+String(key).length*2;
      if(raw==null||pending.length>=maxEntries||overhead>remaining){bypasses++;return raw;}
      // Only the internal compiler sees these read-only templates. Copy once on
      // admission (never retain a builder's array or view of a larger buffer).
      const saved=kind==='actor'?snapshot(raw,remaining-overhead,true):
        raw.length*4<=remaining-overhead?{value:new Uint32Array(raw),bytes:raw.length*4}:null;
      if(!saved){bypasses++;return raw;}
      const item={kind,key,value:saved.value,size:overhead+saved.bytes};
      remaining-=item.size;pending.push(item);local.set(id,item);
      return item.value;
    }
    const table=packet.compile(prepared,options,{
      scratch:(hp,build)=>template('scratch',hp,build),
      damage:(key,build)=>template('damage',key,build),
      actor:(key,build)=>template('actor',key,build)
    },context);
    if(!table)return table;
    for(const item of pending)store(item);
    if(templatesOnly)return table;
    const overhead=256+2*key.length+table.byteLength;
    const input=overhead<=maxBytes&&snapshot(args,maxBytes-overhead);
    if(input)store({kind:'table',key,size:overhead+input.bytes,input:input.value,value:table.slice()});
    else bypasses++;
    return table;
  }
  return {compile,clear,get stats(){
    return {maxBytes,maxEntries,bytes,entries:lru.size,evictions,bypasses,...structuredClone(stats)};
  }};
}
module.exports={createReuse};
