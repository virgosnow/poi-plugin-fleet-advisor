'use strict';
const path=require('node:path');
const {execFile}=require('node:child_process');
const {catalog,packet,qualify,VERSION,PROJECTION,MAX_WORDS,digest,check}=require('./score_rules.cjs');
const {withAffinityProvider,affinityScore}=require('../../src/recommendation/loadout/combat_value');
const {withProjectionProvider}=require('../../src/domain/combat/combat_projection');
const {projectionProvider,qualifySlots}=require('./score_projection.cjs');
const metrics=['hits','misses','contextualHits','binds','bindHits','projectionBuilds','projectionHits','projectionMisses','slotBuilds','slotHits'];
const metricIndex=Object.fromEntries(metrics.map((name,i)=>[name,i]));
const FASG=0x46415347,FIT_WORDS=112;
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
// Equal numeric rows on unrelated hulls are common. Bind the hull metadata
// and row order as well as the payload, not just a checksum of identical zeros.
const checksum=(data,hulls,incremental)=>incremental?digest(JSON.stringify([hulls,digest(bytes(data))])):digest(bytes(data));
function shared(a){
  const copy=new Int32Array(new SharedArrayBuffer(a.byteLength));copy.set(a);return copy;
}
function exchange(dir,input){
  check(path.isAbsolute(dir));
  return new Promise((resolve,reject)=>{
    const child=execFile(path.join(dir,'combat.exe'),['--score'],{
      encoding:'buffer',windowsHide:true,timeout:30000,maxBuffer:4*(MAX_WORDS+FIT_WORDS+4096*8)
    },(error,stdout)=>error?reject(error):resolve(stdout));
    // Wait for close even if a rejected frame closes the input pipe early.
    child.stdin?.on('error',()=>child.kill());child.stdin?.end(bytes(input));
  });
}
function createScoreBatch(store,{dir,incremental=false}={}){
  incremental=incremental===true;
  const run=incremental?require('node:crypto').randomUUID():null;
  const counters=shared(new Int32Array(incremental?metrics.length:3)),blocks=[],seen=new Set();
  const stats={batches:0,candidates:0,hulls:0,uniqueHulls:0,groups:0,rows:0,errors:0,sentBytes:0,receivedBytes:0,
    prepareMs:0,exchangeMs:0,checkMs:0};
  for(let i=0;i<counters.length;i++)Object.defineProperty(stats,metrics[i],{enumerable:true,get:()=>Atomics.load(counters,i)});
  if(incremental)stats.nativeSlots=0;
  let c,gunFits,improvements,failed=false;
  async function prepare(items){
    if(failed)return null;
    const started=performance.now(),elapsed=stats.exchangeMs;
    try{
      c??=catalog(store,incremental);stats.groups=c.groups.length;stats.candidates+=items.length;
      const hulls=[],added=new Set();
      for(const ids of items)for(const id of ids){
        stats.hulls++;
        const mid=store.info.ships[id]?.api_ship_id;
        if(seen.has(mid)||added.has(mid))continue;
        added.add(mid);
        const row=c.hull(mid);if(row)hulls.push(row);
      }
      if(hulls.length&&c.groups.length){
        check(c.groups.length<=4096&&(seen.size+hulls.length)*c.groups.length<=262144);
        const input=packet(c,hulls),tag=input[0];input[0]=FASG;
        stats.batches++;stats.sentBytes+=input.byteLength;
        const begin=performance.now();let output;
        try{output=await exchange(dir,input);}finally{stats.exchangeMs+=performance.now()-begin;}
        stats.receivedBytes+=output.length;
        const validate=performance.now();
        check(output.length%4===0&&output.length>=(6+FIT_WORDS)*4);
        const reply=new Int32Array(output.buffer,output.byteOffset,output.length/4);
        const tail=incremental?8*c.groups.length:0;
        check(reply[0]===FASG&&reply[2]>=6&&reply[2]===reply.length-FIT_WORDS-tail);
        const data=reply.subarray(0,reply[2]);data[0]=tag;
        const offsets=qualify(c,hulls,data);
        if(incremental){
          const words=reply.subarray(data.length,data.length+tail);
          qualifySlots(store,c,words);improvements??=shared(words);stats.nativeSlots+=c.groups.length;
        }
        gunFits=shared(reply.subarray(data.length+tail));
        const block={hulls,data:shared(data),offsets:shared(offsets),checksum:checksum(data,hulls,incremental)};
        blocks.push(block);
        for(const [id] of hulls)seen.add(id);
        stats.rows+=offsets.length;stats.uniqueHulls=seen.size;
        stats.checkMs+=performance.now()-validate;
      }
      return blocks.length?{version:c.version,signature:c.signature,blocks:blocks.slice(),counters,gunFits,
        ...(incremental?{improvements,run}:{})}:null;
    }catch(_){stats.errors++;failed=true;return null;}
    finally{stats.prepareMs+=performance.now()-started-(stats.exchangeMs-elapsed);}
  }
  return {prepare,stats};
}

// A rule can be activated by the new item as either a fitted copy OR a
// partner. The five additive counts in score.hpp handle both simultaneously.
function multiplier(rule,f){
  const n=f&7;
  if(!n||n<rule.num||rule.need&&(((f>>3)&7)<rule.need||!(f&448))||
      rule.radar&&!(f&3584)||rule.r.requiresType&&!(f&28672))return 0;
  return rule.num?1:n;
}
const catalogs=new WeakMap(),providers=new WeakMap(),lanes=new WeakMap();
function bind(store,batch,lane){
  const incremental=batch.version===PROJECTION;
  check((incremental||batch.version===VERSION)&&batch.counters instanceof Int32Array&&batch.counters.length===(incremental?metrics.length:3)&&
    batch.counters.buffer instanceof SharedArrayBuffer&&batch.gunFits instanceof Int32Array&&batch.gunFits.length===FIT_WORDS);
  const c=lane?lane.catalog:catalogs.get(store)??catalog(store);
  if(!incremental)catalogs.set(store,c);
  check(batch.signature===c.signature&&Array.isArray(batch.blocks)&&batch.blocks.length>0);
  const width=c.groups.length,end=c.end;
  const count=name=>Atomics.add(batch.counters,metricIndex[name],1);
  const hulls=new Map();
  for(const block of batch.blocks){
    const cached=lane?.blocks.get(block.checksum);
    if(cached){
      for(const [id,row] of cached.rows){check(!hulls.has(id));hulls.set(id,row);}
      continue;
    }
    const {data,offsets}=block;
    check(data instanceof Int32Array&&offsets instanceof Int32Array&&offsets.length===block.hulls.length*width&&
      data[2]===data.length&&checksum(data,block.hulls,incremental)===block.checksum);
    check(data[1]===c.version&&data[3]===block.hulls.length&&data[4]===width&&data[5]===c.rules.length);
    let at=6;
    for(let i=0;i<offsets.length;i++){check(offsets[i]===at);at=data[at+end];}
    check(at===data.length);
    const rows=new Map();
    for(const [i,h] of block.hulls.entries()){
      check(!hulls.has(h[0])&&JSON.stringify(c.hull(h[0]))===JSON.stringify(h));
      const row={data,offsets,base:i*width};
      hulls.set(h[0],row);rows.set(h[0],row);
    }
    if(lane)lane.blocks.set(block.checksum,{rows,hulls:JSON.stringify(block.hulls)});
  }
  const group=id=>{
    const e=store.info.equips[id];
    return Number.isInteger(e?.api_level)&&e.api_level>=0&&e.api_level<=10&&Number.isInteger(e.api_slotitem_id)?
      c.index.get(e.api_slotitem_id*11+e.api_level):undefined;
  };
  const counts=new Int32Array(c.rules.length),changes=new Int32Array(7),touched=[];
  const miss=()=>{Atomics.add(batch.counters,1,1);};
  function context(entry,slot){
    const ship=store.info.ships[entry.id],h=hulls.get(ship?.api_ship_id);
    if(!h||entry.slots.length>5)return miss;
    const {data,offsets,base}=h;
    for(const r of touched)counts[r]=0;touched.length=0;
    let occupied=false;
    for(let i=0;i<=entry.slots.length;i++){
      const ex=i===entry.slots.length;
      if(ex?slot==='ex':i===slot)continue;
      const id=ex?entry.ex??ship.api_slot_ex:entry.slots[i];
      if(!(id>0))continue;
      const g=group(id);if(g===undefined)return miss;
      occupied=true;
      const start=offsets[base+g];
      for(let j=start+end+1;j<data[start+end];j++){
        const r=data[j]>>15;
        if(!counts[r])touched.push(r);
        counts[r]+=data[j]&32767;
      }
    }
    return (item,air,asw)=>{
      const g=group(item.id);if(g===undefined)return miss();
      const start=offsets[base+g];
      for(let k=0;k<7;k++)changes[k]=data[start+k];
      if(occupied){
        for(let j=start+end+1;j<data[start+end];j++){
          const r=data[j]>>15,f=data[j]&32767,before=counts[r];
          if(!before)continue;
          const rule=c.rules[r];
          // The native empty-outfit sum already includes the candidate alone.
          const delta=multiplier(rule,before+f)-multiplier(rule,before)-multiplier(rule,f);
          if(delta)for(let k=0;k<7;k++)changes[k]+=delta*rule.values[k];
        }
        Atomics.add(batch.counters,2,1);
      }
      Atomics.add(batch.counters,0,1);
      const value=affinityScore(changes[0],changes[1],changes[2],changes[3],changes[4],changes[5],air);
      return asw?value+changes[6]:value;
    };
  }
  const provider={context,namespace:'combatValue.offline.'+c.version+'.'+c.signature,gunFits:batch.gunFits};
  if(incremental){
    lane.values??=qualifySlots(store,c,batch.improvements);
    provider.project=projectionProvider(store,c,hulls,group,lane.values,multiplier,count,lane.memo);
    count('binds');
  }
  return provider;
}
// postMessage clones the JS wrappers, even for the same shared buffers.
// Bind once per immutable recommendation generation in this worker. Never
// consume unverified replacement rows on a hit: use the original bound view.
function resident(store,batch){
  check(typeof batch.run==='string'&&batch.run.length===36&&Array.isArray(batch.blocks)&&batch.blocks.length>0);
  const sharedWords=a=>a instanceof Int32Array&&a.buffer instanceof SharedArrayBuffer;
  check(sharedWords(batch.counters)&&batch.counters.length===metrics.length&&sharedWords(batch.improvements)&&
    sharedWords(batch.gunFits)&&batch.gunFits.length===FIT_WORDS);
  let lane=lanes.get(store);
  if(!lane||lane.run!==batch.run)lane={run:batch.run,catalog:catalog(store,true),blocks:new Map(),
    memo:{cache:new Map(),baselines:new Map(),slots:new Map()}};
  check(batch.signature===lane.catalog.signature&&batch.improvements.length===lane.catalog.groups.length*8);
  const key=batch.blocks.map(block=>{
    check(sharedWords(block.data)&&sharedWords(block.offsets)&&block.data.length===block.data[2]&&
      block.offsets.length===block.hulls.length*lane.catalog.groups.length);
    check(typeof block.checksum==='string'&&block.checksum.length===64&&block.data[1]===PROJECTION&&
      block.data[3]===block.hulls.length&&block.data[4]===lane.catalog.groups.length&&block.data[5]===lane.catalog.rules.length);
    const cached=lane.blocks.get(block.checksum);
    if(cached)check(cached.hulls===JSON.stringify(block.hulls));
    return block.checksum;
  }).join(':');
  if(lane.key===key){Atomics.add(batch.counters,metricIndex.bindHits,1);return lane.value;}
  const value=bind(store,batch,lane);
  lanes.set(store,{...lane,key,value});return value;
}
function withScoreBatch(store,batch,normal){
  if(!batch)return normal();
  let provider=providers.get(batch);
  if(provider?.store===store&&provider.value.project)Atomics.add(batch.counters,metricIndex.bindHits,1);
  if(!provider||provider.store!==store){
    try{provider={store,value:batch.version===PROJECTION?resident(store,batch):bind(store,batch)};providers.set(batch,provider);}
    catch(_){return normal();}
  }
  // Do not catch the underlying recommendation's own failures or run it twice.
  const {value}=provider;
  return withAffinityProvider(store,value,value.project?()=>withProjectionProvider(store,value.project,normal):normal);
}
module.exports={createScoreBatch,withScoreBatch};
