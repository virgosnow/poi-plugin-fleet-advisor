'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {cases}=require('../../tools/bench/combat-cases.cjs');
const {compile}=require('../../native/combat/packet.cjs');
const battle=require('../../src/domain/combat/combat_battle');
const gun=68+2*12*3*6*4;

test('only profitable damage recipes replace rows, without touching the damage cache or computing rolls',t=>{
  const {prepared:p,options:o}=cases()[2];
  const cache={scratch:(_,build)=>build(),damage:()=>assert.fail('unexpected damage cache access')};
  const hit=t.mock.method(battle,'hitDamage');
  for(const [armor,ammo,words] of [[512,1,0],[0,.8,0],[64,.8,0],[65,.8,13],[512,0,65],
    [1.9,1,0],[2.1,1,10],[511.25,.6,1537]]){
    const options={...o,ammo},rows=[];
    p.foes[0].armor=armor;
    const original=compile(p,options);
    assert.deepEqual(compile(p,options,null,{recipes:{}}),original);
    hit.mock.resetCalls();
    const table=compile(p,options,words?cache:null,{recipes:{damage:(...args)=>rows.push(args)}});
    assert.equal(rows.length>0,!!words);
    if(words){
      assert.equal(hit.mock.callCount(),0);
      assert.equal(rows[0][0],original[gun+3]);
      for(const [offset,a,power,m,critical,n] of rows){
        assert.deepEqual([a,m,critical,n],[armor,ammo,Math.floor(power*1.5),words]);
        assert.notEqual(original[offset],0);
        original.fill(0,offset,offset+n);
      }
    }
    assert.deepEqual(table,original);
  }
});

test('ASW recipes use effective armor and share identical rows across targets',()=>{
  const {prepared:p}=cases()[1],rows=[];
  p.allies[0].asw.penetration=Math.sqrt(7);
  const table=compile(p,{},null,{recipes:{damage:(...args)=>rows.push(args)}});
  assert.equal(rows[0][1],p.foes[0].armor-Math.sqrt(7));
  assert.equal(table[68+4+3],table[68+8+3]);
  assert.equal(rows.filter(([offset])=>offset===table[68+4+3]).length,1);
});

// Compare the old JS compiler's actual rows, not a second implementation of
// its boundary and packing algorithms. Build the host outside the repository.
const host=`#include "damage_builder.hpp"
#include <algorithm>
#include <cstdio>
#ifdef _WIN32
#include <io.h>
#include <fcntl.h>
#endif
int main() {
#ifdef _WIN32
    _setmode(_fileno(stdin),_O_BINARY);
#endif
    using compiler::buildDamage;
    if (buildDamage(nullptr,5,1,1,.5,1)) return 1;
    unsigned count = 0;
    double args[3];
    while (std::fread(args,sizeof(double),3,stdin) == 3) {
        unsigned h[3];
        if (std::fread(h,4,3,stdin) != 3) return 2;
        const unsigned critical=h[0], words=h[1], expected=h[2];
        std::uint32_t buf[1539], ref[1539];
        std::fill_n(buf,1539,0xdeadbeefu);
        std::fill_n(ref,1539,0xdeadbeefu);
        if (expected>1537 || std::fread(ref+1,4,expected,stdin)!=expected) return 3;
        const bool ok=buildDamage(buf+1,words,args[0],args[1],args[2],critical);
        if (ok!=bool(expected) || !std::equal(buf,buf+1539,ref)) {
            std::fprintf(stderr,"row %u: armor %.17g power %.17g ammo %.17g critical %u words %u ok %d",
                         count,args[0],args[1],args[2],critical,words,ok);
            return 4;
        }
        ++count;
    }
    std::printf("%u",count);
}`;
function build(t){
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'fa-damage-'));
  t.after(()=>fs.rmSync(cwd,{force:true,recursive:true,maxRetries:5}));
  const include=path.resolve(__dirname,'../../native/combat'),win=process.platform==='win32';
  const exe=path.join(cwd,win?'damage.exe':'damage');
  fs.writeFileSync(path.join(cwd,'damage.cpp'),host);
  const compiler=process.env.CXX||(win?'cl.exe':'c++');
  const flags=win&&/^cl(\.exe)?$/i.test(path.basename(compiler))?
    ['/nologo','/std:c++17','/EHsc','/utf-8','/O2','/I',include,'damage.cpp']:
    ['-std=c++17','-O2','-I',include,'damage.cpp','-o',exe];
  const result=spawnSync(compiler,flags,{cwd,windowsHide:true,encoding:'utf8'});
  if(result.error?.code==='ENOENT'&&!process.env.CXX)return t.skip('Requires a C++17 compiler on PATH');
  assert.equal(result.status,0,result.error?.message||result.stdout+result.stderr);
  return exe;
}

test('C++17 matches JS for every armor size, fractional boundaries, ammo extremes and malformed rows',t=>{
  const exe=build(t);if(!exe)return;
  const parts=[];
  function send(armor,power,ammo,critical,words,expected=[]){
    const row=Buffer.allocUnsafe(36+4*expected.length);
    row.writeDoubleLE(armor);row.writeDoubleLE(power,8);row.writeDoubleLE(ammo,16);
    row.writeUInt32LE(critical,24);row.writeUInt32LE(words,28);row.writeUInt32LE(expected.length,32);
    for(let i=0;i<expected.length;i++)row.writeUInt32LE(expected[i],36+i*4);
    parts.push(row);
  }
  const {prepared:p,options:o}=cases()[2],s=p.allies[0];
  s.fire=350;
  const power=battle.scenarioPower(s,s.hp,'shelling',p.ownFormation,null,0,0,o.engagement);
  function check(armor,ammo){
    p.foes[0].armor=armor;
    const table=compile(p,{...o,ammo}),start=table[gun+3];
    const words=armor&&Number.isInteger(armor)?1+4*Math.ceil(armor/32):1+3*table[start];
    send(armor,power,ammo,Math.floor(power*1.5),words,table.subarray(start,start+words));
  }
  for(let i=0;i<=512;i++){
    for(const ammo of [0,.1,.6,.88,1-Number.EPSILON/2])check(i,ammo);
    if(i){check(i-.25,1);check(i-1+2**-44,.7);}
  }
  // Division rounds in opposite directions; each correction loop is required.
  for(const armor of [18.250000006727834,18.250000002028006,511.99999999999994])check(armor,.99);
  send(2,5.5,1,9,7,[2,0x7fffffff,4,7,0xffffffff,3,7]);
  send(1,65535,.5,196605,5,[0x414d0001,32767,98302,0,0]);
  send(1,0,0,0,5,[0x414d0001,0,0,0,0]);
  for(const words of [0,4,6,0xffffffff])send(32,10,.6,15,words);
  for(const words of [0,9,11,0xffffffff])send(2.5,10,1,15,words);
  for(const bad of [-1,NaN,Infinity,-Infinity]){
    send(bad,10,.6,15,4);send(1.5,bad,.6,15,7);send(1.5,10,bad,15,7);
  }
  send(1,1,1,1,5);send(0,1,1,1,4);send(513,1,.6,1,69);
  send(1.5,65536,.6,15,7);send(1.5,1,1.1,1,7);send(1,1,.6,196606,5);
  const result=spawnSync(exe,[],{input:Buffer.concat(parts),windowsHide:true,encoding:'utf8'});
  assert.equal(result.status,0,result.error?.message||result.stderr);
  assert.equal(Number(result.stdout),parts.length);
});
