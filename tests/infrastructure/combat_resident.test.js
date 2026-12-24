'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync,execFileSync}=require('node:child_process');
const {TAG,createResident}=require('../../native/combat/resident.cjs');
const {ROUTE,routePacket}=require('../../native/combat/route_packet.cjs');
const {MAX_WORDS}=require('../../native/combat/batch.cjs');
const {edgeCases}=require('../../tools/bench/route-edge-cases.cjs');
const {dynamicAirCases}=require('../../tools/bench/dynamic-air-cases.cjs');
const {scenarioPlan}=require('../../src/domain/combat/combat_battle');

const context=edgeCases()[1].context,prep=dynamicAirCases()[7].prepared,fleet=prep.allies;
const combined={...context,fleet,steps:context.steps.map(s=>({...s,prep,plan:scenarioPlan(prep),
  fuelByShip:fleet.map(()=>s.supplyBefore.fuel)}))};
const states=new Uint32Array(8*13);
for(let i=0;i<8;i++)states.set([0,...fleet.map(s=>s.initialHp),...fleet.map(s=>s.condition)],13*i);
const narrow=routePacket(context,7,8).data,wide=routePacket(combined,7,8).data;
const resume=routePacket(combined,7,8,null,null,{skip:1,states}).data;
const entry=(data,extra=new Uint32Array())=>({data,extra});
const change=(a,i,value=a[i]^1)=>{const b=a.slice();b[i]=value;return b;};
const extra=Uint32Array.from({length:513},(_,i)=>i+1);

test('FAI1 retains private static pages, never the FAP1 header, choices or v3 arrival state',()=>{
  assert.deepEqual([narrow[1],wide[1],resume[1]],[1,2,3]);
  for(const data of [narrow,wide,resume]){
    const pool=createResident(),prefix=data[31];
    const src=new Uint32Array(data.length+2).subarray(2),recipe=extra.slice();src.set(data);
    const first=pool.pack([entry(src,recipe)]);
    assert.deepEqual([...first.data.subarray(0,7)],[TAG,1,first.data.length,8,1,1,data.length+extra.length]);
    first.data.fill(0);src.fill(1);recipe.fill(2);
    const next=data.slice();next[7]--;next[13]--;next[31+5*next[6]]++;
    if(next[1]===3){next[prefix-12]--;next[prefix-6]--;}
    const hit=pool.pack([entry(next,extra)]);
    assert.deepEqual(hit.data.subarray(8,8+prefix),next.subarray(0,prefix));
    assert.equal(hit.literalWords,prefix);assert.equal(hit.reusedWords,data.length+extra.length-prefix);
    const changed=entry(change(next,prefix+77),extra);
    const delta=pool.pack([changed]);
    assert.equal(delta.literalWords,prefix+1);assert.equal(delta.data.length,hit.data.length+3);
    assert.equal(pool.pack([changed]).literalWords,prefix);
    const recipeDelta=pool.pack([entry(changed.data,change(extra,42))]);
    assert.equal(recipeDelta.literalWords,prefix+1);assert.equal(recipeDelta.data.length,delta.data.length);
    const isolated=createResident().pack([entry(data,extra)]);
    assert.equal(isolated.data[4],1);assert(isolated.literalWords>hit.literalWords);
  }
});

test('FAI1 commits only a complete prefix and charges both streams to the two budgets',()=>{
  const a=entry(narrow),b=entry(wide,extra),pool=createResident(),other=createResident();
  const one=other.pack([a]),limit=one.data.length;
  for(const invalid of [0,limit-1,1.5,MAX_WORDS+1])assert.equal(pool.pack([a],invalid),null);
  for(const invalid of [[],Array(65).fill(a),[entry(change(resume,31,resume[31]-13*8))],
    [entry(change(narrow,32,0xffffffff))],[entry(change(wide,1,4))],[entry(narrow,[])]])
    assert.equal(pool.pack(invalid),null);
  const two=createResident().pack([a,b]);
  assert.deepEqual(pool.pack([a,b],two.data.length-1),one);
  assert.equal(pool.pack([b],10),null);
  assert.deepEqual(pool.pack([b]),other.pack([b])); // no generation or pages leaked from either failed try
  assert.deepEqual(createResident().pack([a],limit),one);
  const total=4*MAX_WORDS,full=entry(narrow,new Uint32Array(total/64-narrow.length));
  const list=Array(64).fill(full),fit=createResident().pack(list);
  assert.equal(fit.count,64);assert.equal(fit.literalWords+fit.reusedWords,total);
  list[63]=entry(narrow,new Uint32Array(full.extra.length+1));
  assert.equal(createResident().pack(list).count,63);
});

// A separate host verifies every expanded word against the original JS input,
// not a mirror decoder. Mutate outputs as the in-place native compiler would.
const host=`#include "resident.hpp"
#include <cstdio>
#ifdef _WIN32
#include <io.h>
#include <fcntl.h>
#endif
int main() {
#ifdef _WIN32
    _setmode(_fileno(stdin),_O_BINARY);
#endif
    resident::Pool pool;
    std::vector<resident::Member> members;
    unsigned h[2], n=0;
    while(std::fread(h,4,2,stdin)==2){
        ++n;
        std::vector<std::uint32_t> wire(h[0]);
        if(std::fread(wire.data(),4,h[0],stdin)!=h[0])return 1;
        if(pool.expand(wire,members)!=bool(h[1]) || members.size()!=h[1]){
            std::fprintf(stderr,"wrong acceptance at frame %u",n);return 2;
        }
        for(auto& m:members)for(auto* a:{&m.data,&m.extra}){
            unsigned size;
            if(std::fread(&size,4,1,stdin)!=1 || a->size()!=size)return 3;
            std::vector<std::uint32_t> expected(size);
            if(size && (std::fread(expected.data(),4,size,stdin)!=size || expected!=*a)){
                std::fprintf(stderr,"wrong bytes at frame %u",n);return 4;
            }
            std::fill(a->begin(),a->end(),123);
        }
    }
    std::printf("%u",n);
}`;
function compile(t){
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'fa-resident-'));
  t.after(()=>fs.rmSync(cwd,{force:true,recursive:true,maxRetries:5}));
  const include=path.resolve(__dirname,'../../native/combat'),win=process.platform==='win32';
  const exe=path.join(cwd,win?'resident.exe':'resident');
  fs.writeFileSync(path.join(cwd,'resident.cpp'),host);
  const compiler=process.env.CXX||(win?'cl.exe':'c++');
  const flags=win&&/^cl(\.exe)?$/i.test(path.basename(compiler))?
    ['/nologo','/std:c++17','/EHsc','/utf-8','/I',include,'resident.cpp']:
    ['-std=c++17','-I',include,'resident.cpp','-o',exe];
  const result=spawnSync(compiler,flags,{cwd,windowsHide:true,encoding:'utf8'});
  if(result.error?.code==='ENOENT'&&!process.env.CXX)return t.skip('Requires a C++17 compiler on PATH');
  assert.equal(result.status,0,result.error?.message||result.stdout+result.stderr);
  return exe;
}

test('C++ reconstructs v1/v2/v3 across frames and rejects stale, duplicate, invalid or over-budget deltas',t=>{
  const exe=compile(t);if(!exe)return;
  const parts=[],pool=createResident();let frames=0;
  const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
  function send(wire,expected=[]){
    frames++;parts.push(bytes(Uint32Array.of(wire.length,expected.length)),bytes(wire));
    for(const {data,extra} of expected)for(const a of [data,extra])parts.push(bytes(Uint32Array.of(a.length)),bytes(a));
  }
  const good=(...list)=>{const {data,count}=pool.pack(list);assert.equal(count,list.length);send(data,list);return data;};
  const a=entry(narrow,extra),b=entry(wide),c=entry(resume,extra);
  const first=good(a),replay=good(a),ref=8+narrow[31];
  send(first);send(replay); // spent generations
  const modified=change(change(narrow,narrow[31]+6),narrow[31]+11),d=entry(modified,extra);
  const delta=pool.pack([d]).data;
  assert.equal(delta[ref]>>>31,1);assert.equal(delta[ref+1],2);
  for(const [offset,value] of [[0,0],[1,2],[2,1],[3,1],[4,0],[4,4],[5,0],[5,65],[6,4*MAX_WORDS+1],
    [6,delta[6]-1],[6,delta[6]+1],[7,0xffffffff],[8+31,0],[ref,0x80000000],[ref,0x7fffffff],
    [ref,delta.at(-2)],[ref+1,0],[ref+1,0xffffffff],[ref+2,512],[ref+3,narrow[narrow[31]+6]],
    [ref+4,delta[ref+2]],[ref+4,0]])send(change(delta,offset,value));
  send(change(delta.subarray(0,-1),2,delta.length-1));
  const oversized=new Uint32Array(MAX_WORDS+1);oversized.set(delta);oversized[2]=oversized.length;send(oversized);
  send(delta,[d]);
  good(b,c,entry(change(resume,resume[31]-5),change(extra,1)),a);
  // Force full CRC collisions; equal fingerprints never permit unequal bytes.
  const crc=t.mock.method(require('node:zlib'),'crc32',()=>1);
  good(c,b,d,a);good(b,c,a);crc.mock.restore();
  // More than 8192 distinct small page images evict the first ring slot.
  const rows=512,prefix=31+5*rows+4*8;
  for(let k=0;k<9;k++){
    const data=new Uint32Array(prefix+rows*72);data.set([ROUTE,2,data.length,8,1,1,rows]);
    for(let i=0;i<rows;i++){
      const start=prefix+72*i;
      data.set([start,68,0,0,0],31+5*i);data[start]=1+i+k*rows;
      data.set([4,4,4,4],start+68);data[start+71]+=i+k*rows;
    }
    good(entry(data));
  }
  const after=pool.pack([a]).data;
  send(change(replay,4,after[4])); // right generation but expired page IDs
  send(after,[a]);good(a);
  const output=execFileSync(exe,[],{input:Buffer.concat(parts),windowsHide:true,timeout:20000});
  assert.equal(Number(output),frames);
});
