'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {compileAir}=require('../../native/combat/air.cjs');
const {compileBase,compileWaves,createBaseTemplates}=require('../../native/combat/base.cjs');
const {compile,packet}=require('../../native/combat/packet.cjs');
const {moraleTables,materialize}=require('../../native/combat/morale_tables.cjs');
const {scenarioPlan}=require('../../src/domain/combat/combat_battle');
const {dynamicAirCases}=require('../../tools/bench/dynamic-air-cases.cjs');
const {baseCases}=require('../../tools/bench/base-cases.cjs');
const {advancedBaseCases}=require('../../tools/bench/advanced-base-cases.cjs');
const cases=dynamicAirCases().filter(x=>x.prepared.area==='6-4');
const raid=cases.find(x=>x.name==='installation-raid-base');

function capture(p,o,fn,native,prefix=68,plan=scenarioPlan(p)){
  const table=Array(prefix).fill(0),rows=[],known=new Map();
  table[1]=fn===compileBase?4:5;table[7]=prefix;table.push(0x53435231);
  let calls=0;
  function damage(target,power,ammo,asw,penetration,bonus=0){
    calls++;
    assert.equal(ammo,1);assert.equal(penetration,0);assert.equal(bonus,0);
    const armor=Math.max(asw?1:0,target.armor),key=armor+':'+power;
    if(!known.has(key)){
      known.set(key,table.length);table.push(0x41520000|armor,power,Math.floor(power*1.5));
    }
    return known.get(key);
  }
  damage.baseTemplates=createBaseTemplates();
  if(native)damage.recipes={aviation(offset,words,payload){rows.push({offset,words,payload});}};
  const offset=fn===compileAir?fn(table,p,o,plan,damage,undefined,true):fn(table,p,o,plan,damage,true);
  table[6]=table.length;
  return {table:Uint32Array.from(table),rows,calls,offset};
}

function ranges(table,rows){
  let end=table[7]+1;
  for(const {offset,words,payload} of rows){
    assert(offset>=end&&offset+words<=table[6]);end=offset+words;
    assert(words>0&&words<=4096&&payload instanceof Uint32Array&&payload.length>0&&payload.length<=128);
    assert(table.subarray(offset,end).every(x=>!x));
  }
}

test('6-4 uses bounded, disjoint AR and pointer runs without a JS damage call per survivor',()=>{
  for(const {prepared:p,options:o} of [...cases,...baseCases()]){
    const rows=[],before=compile(p,o),after=compile(p,o,null,{recipes:{aviation(offset,words,payload){
      rows.push({offset,words,payload});
    }}});
    assert(before&&after&&rows.length);ranges(after,rows);
    assert(after.length<=1.25*before.length);
    for(const fn of [compileAir,p.landBase&&(after[1]===4?compileBase:compileWaves)]){
      if(!fn||fn===compileAir&&!scenarioPlan(p).air.hasEnemy)continue;
      const a=capture(p,o,fn,true),b=capture(p,o,fn,true,253);
      assert(a.offset&&a.rows.length);assert.equal(a.calls,0);ranges(a.table,a.rows);
      for(const [i,row] of a.rows.entries())if(row.payload[0]<8){
        assert.notEqual(row.offset,b.rows[i].offset);
        assert.deepEqual(row.payload,b.rows[i].payload);
      }
    }
  }
});

test('rebasing reserves only attack curves and leaves every independently compiled morale tier intact',()=>{
  const {prepared:p,options:o}=raid,conditions=[18,29,33,53].map(n=>p.allies.map(()=>n));
  const morale=moraleTables(conditions),recipes={aviation(){}};
  const first=compile(p,{...o,conditions:conditions[0]},null,{morale,recipes});
  const patches=morale.finish(first),tiers=materialize(first,patches);
  assert(patches.length>4);
  for(const [i,values] of conditions.entries())assert.deepEqual(tiers[i],compile(p,{...o,conditions:values},null,{recipes}));
});

test('fractional, unknown, oversized or unsupported curves take the original JS path before reservation',()=>{
  function check(p,o,fn,plan){
    const before=capture(p,o,fn,false,68,plan),after=capture(p,o,fn,true,68,plan);
    assert.deepEqual(after,before);assert.equal(after.rows.length,0);
  }
  for(const mutate of [p=>{p.foes[0].armor+=.5;},p=>{p.landBase.waves[0].reconAttackMultiplier=2;},
    p=>{p.landBase.waves[0].slots[0].fire=undefined;},p=>{p.landBase.waves[0].slots[0].fire=65535;}]){
    const {prepared:p,options:o}=structuredClone(raid);p.landBase.waves=[p.landBase.waves[0]];
    mutate(p);check(p,o,compileWaves);
  }
  for(const {prepared:p,options:o} of advancedBaseCases().filter(c=>c.prepared.foes.some(s=>s.submarine)))check(p,o,compileWaves);
  for(const patch of [{planesMax:65},{aircraftStat:2.5},{aircraftStat:NaN},{aircraftType:58}]){
    const {prepared:p,options:o}=structuredClone(raid),plan=scenarioPlan(p);
    Object.assign(plan.air.list.at(-1).p,patch);check(p,o,compileAir,plan);
  }
});

// Feed independent FAC1 frames and isolated sections to the actual C++17
// header. A guarded destination catches writes past either side of a recipe.
const host=`#include <algorithm>
#include "aviation_builder.hpp"
#include "validate.hpp"
#include <cstdio>
#ifdef _WIN32
#include <io.h>
#include <fcntl.h>
#endif
int main(){
#ifdef _WIN32
    _setmode(_fileno(stdin),_O_BINARY);_setmode(_fileno(stdout),_O_BINARY);
#endif
    using compiler::buildAviation;
    std::uint32_t h[3], p[128], out[4098];
    while(std::fread(h,4,3,stdin)==3){
        const unsigned n=h[0], recipes=h[1], full=h[2];
        std::vector<std::uint32_t> table(n);
        if(std::fread(table.data(),4,n,stdin)!=n)return 1;
        for(unsigned j=0;j<recipes;++j){
            if(std::fread(h,4,3,stdin)!=3)return 2;
            const unsigned at=h[0],w=h[1],len=h[2];
            if(!w||w>4096||at>n||w>n-at||len>128||std::fread(p,4,len,stdin)!=len)return 3;
            std::fill_n(out,w+2,0xdeadbeefu);
            if(!buildAviation(out+1,w,p,len)||out[0]!=0xdeadbeefu||out[w+1]!=0xdeadbeefu)return 4;
            std::copy_n(out+1,w,table.data()+at);
            if(buildAviation(out+1,w-1,p,len)||buildAviation(out+1,w,p,len-1))return 5;
            const unsigned k=p[0];p[0]=11;
            if(buildAviation(out+1,w,p,len))return 6;
            p[0]=k;p[2]=0xffffffffu;
            if(buildAviation(out+1,w,p,len))return 7;
            p[1]=0;
            if(buildAviation(out+1,w,p,len))return 8;
        }
        if(full&&!validate(table))return 9;
        if(std::fwrite(table.data(),4,n,stdout)!=n)return 10;
    }
}`;
function build(t){
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'fa-aviation-'));
  t.after(()=>fs.rmSync(cwd,{force:true,recursive:true,maxRetries:5}));
  const win=process.platform==='win32',include=path.resolve(__dirname,'../../native/combat');
  const compiler=process.env.CXX||(win?'cl.exe':'c++'),exe=path.join(cwd,win?'aviation.exe':'aviation');
  fs.writeFileSync(path.join(cwd,'aviation.cpp'),host);
  const args=win&&/^cl(\.exe)?$/i.test(path.basename(compiler))?
    ['/nologo','/std:c++17','/EHsc','/utf-8','/O2','/I',include,'aviation.cpp']:
    ['-std=c++17','-O2','-I',include,'aviation.cpp','-o',exe];
  const result=spawnSync(compiler,args,{cwd,windowsHide:true,encoding:'utf8'});
  if(result.error?.code==='ENOENT'&&!process.env.CXX)return t.skip('Requires a C++17 compiler on PATH');
  assert.equal(result.status,0,result.error?.message||result.stdout+result.stderr);
  return exe;
}

// Compare every non-pointer word, then dereference every pointer (including
// repeated modes, repeated targets and zero padding) against the JS section.
function compare(actual,section,expected){
  const {offset,rows,table}=section;
  const wanted=expected.table.slice(expected.offset),used=new Set();
  for(const row of rows){
    if(row.offset<offset)continue;
    for(let j=row.offset;j<row.offset+row.words;j++){
      const ptr=actual[j],ref=wanted[j-offset];
      if(!ref){assert.equal(ptr,0);continue;}
      assert(ptr>table[7]&&ptr+3<=offset);
      for(let k=0;k<3;k++)assert.equal(actual[ptr+k],expected.table[ref+k]);
      used.add(ptr);wanted[j-offset]=ptr;
    }
  }
  assert.deepEqual(actual.subarray(offset),wanted);
  assert.equal(used.size*3,offset-table[7]-1);
}

test('C++ fills every AR and reference word like JS, rejects malformed recipes and passes the FAC1 validator',t=>{
  const exe=build(t);if(!exe)return;
  const chunks=[],checks=[];
  function send(section,expected){
    const {table,rows}=section;
    assert(rows.length);ranges(table,rows);
    chunks.push(Uint32Array.of(table.length,rows.length,Number(!expected)),table);
    for(const {offset,words,payload} of rows)chunks.push(Uint32Array.of(offset,words,payload.length),payload);
    checks.push({section,expected});
  }
  function check(p,o,fn,plan){
    send(capture(p,o,fn,true,68,plan),capture(p,o,fn,false,68,plan));
  }
  for(const {prepared:p,options:o} of [...cases,...baseCases()]){
    const rows=[],compiled=compile(p,o,null,{recipes:{aviation(offset,words,payload){rows.push({offset,words,payload});}}});
    send({rows,table:packet(compiled,Uint32Array.of(123))});
    if(p.landBase)check(p,o,compiled[1]===4?compileBase:compileWaves);
    if(scenarioPlan(p).air.hasEnemy)check(p,o,compileAir);
  }
  for(let i=0;i<32;i++){
    const {prepared:p,options:o}=structuredClone(raid),plan=scenarioPlan(p);
    for(const [j,{p:slot}] of plan.air.list.entries())Object.assign(slot,{
      aircraftType:[7,8,11,57][(i+j)%4],aircraftStat:3+(i*7+j)%62,planesMax:j?64:0});
    p.allies[0].armor=i%2?512:0;check(p,o,compileAir,plan);
    const wave=p.landBase.waves[0];p.landBase.waves=[wave];p.landBase.routeCounts=true;
    wave.reconAttackMultiplier=[1,1.125,1.15][i%3];
    for(const [j,s] of wave.slots.entries())Object.assign(s,{type:[47,53,7,11][j],rank:(i+j)%8,stars:i%11,
      torpedo:1+(i*7+j)%64,fire:1+(i*11+j)%64,count:j===3&&i%2?0:18});
    check(p,o,compileWaves);
  }
  const result=spawnSync(exe,[],{input:Buffer.concat(chunks.map(x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength))),
    maxBuffer:16*1024*1024,windowsHide:true});
  assert.equal(result.status,0,result.error?.message||`status ${result.status}: ${result.stderr}`);
  const output=new Uint32Array(result.stdout.buffer,result.stdout.byteOffset,result.stdout.length/4);
  let at=0;
  for(const {section,expected} of checks){
    const next=at+section.table.length;
    if(expected)compare(output.subarray(at,next),section,expected);
    at=next;
  }
  assert.equal(at,output.length);
});
