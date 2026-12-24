'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync,execFileSync}=require('node:child_process');
const {createRoutePool}=require('../../native/combat/route_pool.cjs');
const {routePacket,HEADER}=require('../../native/combat/route_packet.cjs');
const {MAX_WORDS}=require('../../native/combat/batch.cjs');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const {dynamicAirCases}=require('../../tools/bench/dynamic-air-cases.cjs');
const {scenarioPlan}=require('../../src/domain/combat/combat_battle');

const context=edgeCases()[1].context,samples=8;
const packet=(c,opening)=>routePacket(c,7,samples,null,null,opening).data;
const narrow=packet(context),changed=structuredClone(context);
changed.steps[0].ammo=.2; // changes the absolute address, not the bytes, of row two
const partial=packet(changed);
const prep=dynamicAirCases()[7].prepared,fleet=prep.allies;
const combined={...context,fleet,steps:context.steps.map(step=>({...step,prep,plan:scenarioPlan(prep),
  fuelByShip:fleet.map(()=>step.supplyBefore.fuel)}))};
const wide=packet(combined),states=new Uint32Array(13*samples);
for(let i=0;i<samples;i++)states.set([0,...fleet.map(s=>s.initialHp),...fleet.map(s=>s.condition)],13*i);
const resume=packet(combined,{skip:1,states});
function alter(data,at,value=data[at]^1){const copy=data.slice();copy[at]=value;return copy;}
const refs=data=>2+data[HEADER];

test('row references compare exact bytes under CRC collisions and retain only private copies',t=>{
  t.mock.method(require('node:zlib'),'crc32',()=>0);
  for(const data of [narrow,wide,resume]){
    const pool=createRoutePool(),source=new Uint32Array(data.length+3).subarray(3);
    source.set(data);
    const first=pool.pack({data:source});
    assert.equal(first.reused,0);assert.equal(first.savedWords,0);
    assert.deepEqual(first.payload.subarray(2),data);
    first.payload.fill(1);source.fill(2);
    const next=alter(data,HEADER+5*data[6]); // independent random draw
    if(data===resume)next[data[HEADER]-1]--; // independent arrival morale
    const {payload,reused,savedWords}=pool.pack({data:next});
    assert.equal(reused,data[6]);assert.equal(savedWords,data.length-payload.length);
    assert.deepEqual(payload.subarray(2,refs(data)),next.subarray(0,data[HEADER]));
    assert.equal(payload.length,refs(data)+2*reused);
    for(let i=0;i<reused;i++)assert.deepEqual([...payload.slice(refs(data)+2*i,refs(data)+2*i+2)],[1,i]);
  }
  const patch=wide[36]+wide[37];
  assert.equal(wide[patch],5);assert(wide[patch+4]>5);assert(wide[38]>0);
  for(const [data,at] of [[narrow,narrow[31]+4*narrow[32]-1],[wide,patch+6],[wide,wide.length-1],[wide,34]]){
    const pool=createRoutePool();pool.pack({data});
    const modified=alter(data,at);
    assert.equal(pool.pack({data:modified}).reused,1);
    assert.equal(pool.pack({data}).reused,2); // find the earlier collision, not just the latest row
  }
});

test('only previous frames are visible; eviction, version switches and failures never recycle generations',()=>{
  const pool=createRoutePool(),pack=data=>pool.pack({data});
  assert.notEqual(narrow[36],partial[36]);
  const duplicate=narrow.slice();duplicate.copyWithin(duplicate[36],duplicate[31],duplicate[36]);
  assert.equal(pack(duplicate).reused,0);
  assert.equal(pack(narrow).reused,1);
  for(let i=1;i<=4;i++)pack(alter(narrow,narrow.length-1,i));
  assert.equal(pack(narrow).reused,1);
  assert.equal(pack(wide).reused,0);assert.equal(pack(narrow).reused,0);
  const generation=pack(narrow).payload[1];pool.clear();
  assert.equal(pool.pack({data:narrow},MAX_WORDS-narrow.length-1),null);
  const fit=pool.pack({data:narrow},MAX_WORDS-narrow.length-2);
  assert.equal(fit.payload[1],generation+1);assert.equal(fit.reused,0);
  assert.equal(pool.pack({data:narrow},MAX_WORDS-narrow.length+1),null);
  for(const data of [null,new Uint32Array(MAX_WORDS+1),narrow.subarray(0,-1),
    ...[0,1,2,3,4,5,6,31,32,33,34,35,36].map(i=>alter(narrow,i,0xffffffff)),
    alter(wide,wide[36]+wide[37]+4,0xffffffff),alter(resume,31,resume[31]-13*samples)]){
    assert.equal(pack(data),null);assert.equal(pack(narrow).reused,0);
  }
});

test('the word budget evicts whole frames even before the frame limit',()=>{
  const pool=createRoutePool(),row=narrow.subarray(narrow[31],narrow[36]);
  const count=Math.floor(MAX_WORDS/(2*row.length))+1,prefix=HEADER+5*count+4;
  const data=new Uint32Array(prefix+count*row.length);
  data.set(narrow.subarray(0,HEADER));data.set([data.length,1,1,narrow[5],count],2);
  for(let i=0;i<count;i++){
    const start=prefix+i*row.length;
    data.set([start,...narrow.subarray(32,36)],HEADER+i*5);data.set(row,start);
  }
  assert.equal(pool.pack({data}).reused,0);
  for(let i=0;i<count;i++)data[prefix+(i+1)*row.length-1]++;
  assert.equal(pool.pack({data}).reused,0);
  assert.equal(pool.pack({data:narrow}).reused,0);
});

// Standalone host, not combat.exe. Check byte equality before running the real
// route validator, then clobber both buffers to expose accidental borrowed rows.
const host=`
#include "route_pool.hpp"
#include <cstdio>
#ifdef _WIN32
#include <io.h>
#include <fcntl.h>
#endif
int main() {
#ifdef _WIN32
    _setmode(_fileno(stdin),_O_BINARY);
#endif
    route::RowPool pool;
    unsigned h[2], n = 0;
    batch::Words input;
    while (std::fread(h,sizeof(unsigned),2,stdin) == 2) {
        ++n;
        if (!h[0]) { pool.clear(); continue; }
        batch::Words payload(h[0]), expected(h[1]);
        if (std::fread(payload.data(),4,h[0],stdin) != h[0] ||
            std::fread(expected.data(),4,h[1],stdin) != h[1]) return 1;
        const bool ok = pool.expand(payload.data(),h[0],input);
        std::vector<unsigned> owners;
        if (ok != bool(h[1]) || input != expected ||
            (ok && !route::validatePacket(input,&owners,true,route::compactFull))) {
            std::fprintf(stderr,"Unexpected pool result at frame %u (expanded=%d)\\n",n,ok);return 2;
        }
        std::fill(input.begin(),input.end(),0);
        std::fill(payload.begin(),payload.end(),0);
    }
    std::printf("%u",n);
}`;
function compile(t){
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'fa-rows-'));
  t.after(()=>fs.rmSync(cwd,{force:true,recursive:true,maxRetries:5}));
  const include=path.resolve(__dirname,'../../native/combat'),win=process.platform==='win32';
  const exe=path.join(cwd,win?'pool.exe':'pool');
  fs.writeFileSync(path.join(cwd,'pool.cpp'),host);
  const compiler=process.env.CXX||(win?'cl.exe':'c++');
  const flags=win&&/^cl(\.exe)?$/i.test(path.basename(compiler))?
    ['/nologo','/std:c++17','/EHsc','/utf-8','/I',include,'pool.cpp']:
    ['-std=c++17','-I',include,'pool.cpp','-o',exe];
  const result=spawnSync(compiler,flags,{cwd,windowsHide:true,encoding:'utf8'});
  if(result.error?.code==='ENOENT'&&!process.env.CXX)return t.skip('Requires a C++17 compiler on PATH');
  assert.equal(result.status,0,result.error?.message||result.stdout+result.stderr);
  return exe;
}

test('standalone C++ expands JS v1/v2/v3 and rejects malformed, stale, future or unpublished references',t=>{
  const exe=compile(t);if(!exe)return;
  const parts=[];
  function send(payload=[],expected=[]){
    const bytes=a=>a.length?Buffer.from(a.buffer,a.byteOffset,a.byteLength):Buffer.alloc(0);
    parts.push(bytes(Uint32Array.of(payload.length,expected.length)),bytes(payload),bytes(expected));
  }
  const pool=createRoutePool();
  function good(data){const {payload}=pool.pack({data});send(payload,data);return payload;}
  good(narrow);good(partial);good(narrow);good(wide);good(alter(wide,41));
  good(resume);good(alter(resume,resume[31]-1,resume[resume[31]-1]-1));
  const original=good(narrow),ref=refs(narrow);
  const replay=good(narrow);
  for(let i=0;i<4;i++)good(narrow);
  const expired=alter(replay,1,replay[1]+5);send(expired);
  send(alter(expired,ref,replay[1]+4)); // failure cleared even the most recent frame
  pool.clear();send();
  const raw=good(narrow);
  pool.clear();send();send(alter(replay,1,raw[1]+1));
  for(const [at,value] of [[0,2],[1,0],[1,0xffffffff],[4,MAX_WORDS+1],[5,0xffffffff],[8,513],
    [33,narrow[31]-1],[34,0xffffffff],[35,0xffffffff],[36,1],[38,0xffffffff],
    [ref,0xffffffff],[ref+1,2],[ref+2,0],[ref+2,'current'],[ref+2,'future']]){
    const prior=good(narrow);
    const frame=pool.pack({data:narrow}).payload;
    const bad=alter(frame,at,typeof value==='number'?value:prior[1]+(value==='current'?1:2));
    send(bad);
    // Rejected frames consume no generation. Send the original as raw instead
    // to synchronize this host with the sender's already advanced counter.
    send(alter(original,1,frame[1]),narrow);pool.clear();send();
  }
  const next=pool.pack({data:wide}).payload;
  send(next.subarray(0,-1));send(alter(next,2+wide[36]+wide[37]+4,0xffffffff));send(next,wide);
  const indexed=pool.pack({data:wide}).payload;
  send(indexed.subarray(0,-1));send(indexed);
  const output=execFileSync(exe,[],{input:Buffer.concat(parts),windowsHide:true,timeout:15000});
  assert.equal(Number(output),parts.length/3);
});
