'use strict';
const {serialize}=require('node:v8');
const {crc32}=require('node:zlib');
const {isDeepStrictEqual}=require('node:util');
const {createReuse}=require('./reuse.cjs');
const {moraleTables}=require('./morale_tables.cjs');
const {createBaseTemplates,waveGroups}=require('./base.cjs');
const {MAGIC,ADVANCED,COMBINED,CONTROL}=require('./packet.cjs');

// Only a validated concentration can discard its second, identical wave.
// Keep the whole preparation except for diagnostics, including slot instances.
function singleGroupKey(p,wave){
  const {landBase,reasons,assumptions,formationCompared,...node}=p;
  const {waves,reasons:baseReasons,...base}=landBase;
  return serialize([node,base,wave]);
}

// Follow the same directories as route_validate.hpp. In compileWaves the
// enemy curves and AA profiles precede the group; the journey's global slot
// indices are in a separate appendix and never part of the saved table.
function waveOffsets(t,{wave,repeats}){
  if(t[0]!==MAGIC||t[6]!==t.length)return null;
  let base;
  if(t[1]===ADVANCED)base=t[t[CONTROL+1]+20];
  else if(t[1]===COMBINED&&(t[48]>>>24)===0x80)base=t[t[t[48]&0xffffff]];
  else return null;
  if(!base||base<t[7]||t[base]!==repeats||t[base+1]!==wave.slots.length||t[base+2]>36||t[base+3]>12)return null;
  const end=base+t[base+5];
  let group=base+55+t[5]+19*t[base+3];
  for(let i=0;i<t[base+2];i++)group+=4+t[base+18+i];
  if(end>t.length||group+5>end||group+t[group+4]!==end||t[group]!==wave.rid||
    t[group+1]!==repeats||t[group+2]!==wave.slots.length)return null;
  return {base,repeat:group+1};
}

// Internal to the batch planner: inputs are private JS preparations built
// after admission, not caller-provided objects. Index the preparation apart
// from the options and morale tiers. The per-route index never spans packets.
// Keep a single bounded generation of exact tables, sharing equal 1 KiB pages.
function routeTemplates(maxBytes=24*1024*1024){
  const templates=createReuse({maxBytes:8*1024*1024});
  const nodes=new Map(),pages=new Map(),baseTemplates=createBaseTemplates();
  let bytes=0,generation=0;
  function clear(){nodes.clear();pages.clear();bytes=0;generation++;templates.clear();baseTemplates.clear();}
  function save(table){
    const data=Buffer.from(table.buffer,table.byteOffset,table.byteLength),parts=[];
    for(let at=0;at<data.length;at+=1024){
      const part=data.subarray(at,at+1024),key=crc32(part);
      let page=pages.get(key);
      while(page&&!page.data.equals(part))page=page.prior;
      if(!page){
        const copy=Buffer.allocUnsafeSlow(part.length);part.copy(copy);
        page={data:copy,prior:pages.get(key)};pages.set(key,page);bytes+=part.length+192;
      }
      parts.push(page.data);
    }
    bytes+=parts.length*16+128;
    return {parts,length:table.length};
  }
  function load({parts,length}){
    const table=new Uint32Array(length),dst=Buffer.from(table.buffer);
    for(let i=0;i<parts.length;i++)parts[i].copy(dst,i*1024);
    return table;
  }
  function compiler(){
    // A route owns a private set of immutable preparations for this single
    // synchronous compilation. Direct calls always recheck mutable inputs.
    function build(p,options,conditions,privateNodes){
      const base=p?.landBase;
      const indexed=privateNodes?.get(p);
      let group=indexed?.group;
      if(!indexed&&base?.routeCounts===true){
        const groups=waveGroups(base.waves,true),profiles=base.antiAir?.profiles;
        // Dynamic slot lookup runs before compileWaves, and Array.some skips holes.
        if(!groups||base.status==='unknown'||!Array.isArray(base.enemySlots)||base.enemySlots.includes(null)||
          base.enemySlots.includes(undefined)||Array.isArray(profiles)&&profiles.includes(undefined))return null;
        if(groups.length===1)group=groups[0];
      }
      let node=indexed?.node;
      if(node?.generation!==generation){
        const key=group?singleGroupKey(p,group.wave):serialize(p),bucket=crc32(key);
        node=nodes.get(bucket);
        while(node&&!node.key.equals(key))node=node.prior;
        if(!node){
          if(bytes+key.length+256>maxBytes)clear();
          node={key,generation,prior:nodes.get(bucket),variants:[]};
          if(key.length+256<=maxBytes){nodes.set(bucket,node);bytes+=key.length+256;}
        }
        privateNodes?.set(p,{node,group});
      }
      const hit=node.variants.find(row=>isDeepStrictEqual(row.options,options)&&isDeepStrictEqual(row.conditions,conditions));
      if(hit){
        const first=load(hit);
        if(group)first[hit.offsets.base]=first[hit.offsets.repeat]=group.repeats;
        return conditions?{first,overlays:load(hit.patches)}:first;
      }
      const morale=conditions&&moraleTables(conditions);
      const opts=conditions?{...options,conditions:conditions[0]}:options;
      const first=templates.compile(p,opts,true,{morale,baseTemplates});
      if(!first)return null;
      const offsets=group&&waveOffsets(first,group);
      if(group&&!offsets)return null;
      const overlays=morale?.finish(first);
      const overhead=conditions?2048:1024;
      if(node.variants.length<64&&bytes+first.byteLength+(overlays?.byteLength??0)+overhead<=maxBytes){
        node.variants.push({...structuredClone({options,conditions}),...save(first),offsets,patches:overlays&&save(overlays)});
        bytes+=overhead;
      }
      if(bytes>maxBytes)clear();
      return conditions?{first,overlays}:first;
    }
    function compileMorale(p,options,conditions,privateNodes){
      if(!Array.isArray(conditions)||conditions.length!==(p?.combined?5:4)||!Array.from(conditions).every(row=>
        Array.isArray(row)&&row.length===p?.allies?.length&&Array.from(row).every(n=>Number.isInteger(n)&&n>=0&&n<=100)))return null;
      return build(p,options,conditions,privateNodes);
    }
    return {compile:(p,options)=>build(p,options),compileMorale,forRoute(){
      const index=new WeakMap();
      return {compileMorale:(p,options,conditions)=>compileMorale(p,options,conditions,index)};
    }};
  }
  return {compiler,clear};
}
module.exports={routeTemplates};
