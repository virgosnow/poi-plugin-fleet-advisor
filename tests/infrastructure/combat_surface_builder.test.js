'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const packet=require('../../native/combat/packet.cjs');
const {moraleTables}=require('../../native/combat/morale_tables.cjs');
const {cases}=require('../../tools/bench/combat-cases.cjs');
const solo=cases().find(x=>x.name==='surface-solo').prepared;

function capture(p,o={},conditions){
  const rows=[],morale=conditions&&moraleTables(conditions);
  const recipes={surface(slot,offset,payload,flags){rows.push({slot,offset,payload,flags});}};
  const first=packet.compile(p,conditions?{...o,conditions:conditions[0]}:o,null,{morale,recipes});
  return {rows,first,patches:first&&morale?.finish(first)};
}

test('eligible shots reserve one AR row and only the necessary morale tiers without JS power or hit calls',t=>{
  const p=structuredClone(solo),hit=require('../../src/domain/combat/combat_hit');
  p.allies[0].openingTorpedo=p.foes[0].openingTorpedo=true;
  const unexpected=()=>assert.fail('fell back on an eligible shot');
  t.mock.method(require('../../src/domain/combat/combat_battle'),'scenarioPower',unexpected);
  for(const name of ['referenceHit','friendlySurfaceHit'])t.mock.method(hit,name,unexpected);
  const {first,patches,rows}=capture(p,{},[[29],[29],[33],[53]]);
  assert.equal(rows.length,14);
  assert.equal(patches[1],4);
  for(const {slot,offset,payload,flags} of rows){
    assert.deepEqual([...first.subarray(slot,slot+4)],[2,0,0,offset]);
    assert.deepEqual([...first.subarray(offset,offset+3)],[0,0,0]);
    assert(payload instanceof Uint32Array&&payload.length<=11&&flags<=65535);
    for(let tier=2;tier<4;tier++){
      const start=patches[tier-1],end=patches[tier];
      assert.equal(end-start,4*rows.length);
      for(const pos of [slot+1,slot+2]){
        const at=patches.indexOf(pos,start);assert(at>=start&&at<end);assert.equal(patches[at+1],0);
      }
    }
  }
  assert.equal(rows[0].payload,rows[2].payload);
  // Ordinary ships with no opening launch also need no JS power lookups.
  assert.equal(capture(solo).rows.length,8);
});

test('unsupported and missing data retain JS rejection, fallback rates and numeric-zero skips',()=>{
  for(const modify of [
    p=>{p.allies[0].armor=p.foes[0].armor=3.5;},
    p=>{p.foes[0].evasion=p.allies[0].evasion=null;},
    p=>{p.allies[0].accuracy=null;p.allies[0].armor=.5;},
    p=>{p.foes[0].armor=.5;p.foes[0].fire=0;p.foes[0].torpedo=0;},
    p=>{p.allies[0].torpedoEvasionBonus=null;},
    p=>{p.allies[0].intrinsicTorpedo=null;}
  ]){
    const p=structuredClone(solo);modify(p);
    const {first,rows}=capture(p);
    assert.deepEqual(first,packet.compile(p));
    if(first)assert.equal(rows.length,0);
  }
  const {rows}=capture(solo,{ammoByShip:[.9]});
  assert.equal(rows.length,4);assert(rows.every(r=>!(r.flags&8)));
});

// Use the same C++17 header as the packet compiler. Check the output before
// scatter: the legacy table interns AR entries and may have different offsets.
const host=`#include "surface_builder.hpp"
#include <cstdio>
#ifdef _WIN32
#include <io.h>
#include <fcntl.h>
#endif
int main(){
#ifdef _WIN32
    _setmode(_fileno(stdin),_O_BINARY);
#endif
    std::uint32_t h[2], payload[64], expected[11], out[11];
    unsigned n=0;
    while(std::fread(h,4,2,stdin)==2){
        if(h[0]>64 || std::fread(payload,4,h[0],stdin)!=h[0] || std::fread(expected,4,11,stdin)!=11)return 1;
        if(!compiler::buildSurface(payload,h[0],h[1],out,out+3))return 2;
        for(unsigned i=0;i<11;++i)if(out[i]!=expected[i]){
            std::fprintf(stderr,"row %u word %u got %u expected %u",n,i,out[i],expected[i]);return 3;
        }
        if(compiler::buildSurface(payload,h[0]-1,h[1],out,out+3) ||
           compiler::buildSurface(payload,h[0],h[1]|64,out,out+3))return 4;
        ++n;
    }
    std::printf("%u",n);
}`;
function compile(t){
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'fa-surface-'));
  t.after(()=>fs.rmSync(cwd,{force:true,recursive:true,maxRetries:5}));
  const win=process.platform==='win32',include=path.resolve(__dirname,'../../native/combat');
  const compiler=process.env.CXX||(win?'cl.exe':'c++'),exe=path.join(cwd,win?'surface.exe':'surface');
  fs.writeFileSync(path.join(cwd,'surface.cpp'),host);
  const args=win&&/^cl(\.exe)?$/i.test(path.basename(compiler))?
    ['/nologo','/std:c++17','/EHsc','/utf-8','/O2','/I',include,'surface.cpp']:
    ['-std=c++17','-O2','-I',include,'surface.cpp','-o',exe];
  const result=spawnSync(compiler,args,{cwd,windowsHide:true,encoding:'utf8'});
  if(result.error?.code==='ENOENT'&&!process.env.CXX)return t.skip('Requires a C++17 compiler on PATH');
  assert.equal(result.status,0,result.error?.message||result.stdout+result.stderr);
  return exe;
}

test('C++ AR power, critical damage and all hit/crit draws match independent JS compilations',t=>{
  const exe=compile(t);if(!exe)return;
  const words=[],formations=['lineAhead','doubleLine','diamond','echelon','lineAbreast'];
  let count=0;
  function check(p,o,conditions){
    const tables=conditions?conditions.map(values=>packet.compile(p,{...o,conditions:values})):
      Array(4).fill(packet.compile(p,o));
    const {rows}=capture(p,o,conditions);
    assert.equal(rows.length,14);
    for(const {slot,payload,flags} of rows){
      const offset=tables[0][slot+3];
      assert.equal(tables[0][slot],2);
      words.push(payload.length,flags,...payload,...tables[0].subarray(offset,offset+3));
      for(const table of tables)words.push(table[slot+1],table[slot+2]);
      count++;
    }
  }
  const p=structuredClone(solo),a=p.allies[0],b=p.foes[0];
  a.openingTorpedo=b.openingTorpedo=true;
  check(p,{});
  let i=0;
  for(const from of formations)for(const to of formations)for(const engagement of [.6,.8,1,1.2])for(let smokeLevel=0;smokeLevel<=3;smokeLevel++){
    p.ownFormation=from;p.enemyFormation=to;
    a.radar=!!(i&4);b.radar=!!(i&8);
    a.fire=i%2?230.25:67;a.dayFit=Math.sqrt(i%5);b.fire=i%3?39:332;
    a.torpedoRaw=i%3?99+1.2*Math.sqrt(3):298;b.torpedo=i%5?69:311;
    a.accuracy={fit:i%4-2.5,shelling:Math.sqrt(i%8),torpedo:-3.2};
    a.torpedoEvasionBonus=1.5*Math.sqrt(i%11);b.torpedoAccuracyBonus=i%71;
    a.evasion=i%110;b.evasion=(i*13)%110;
    a.armor=i%2?0:512;b.armor=i%100;
    check(p,{engagement,smokeLevel,fuelByShip:[(i%101)/100]},i%5?[[28],[29],[33],[53]]:[[53],[52],[32],[53]]);
    i++;
  }
  const result=spawnSync(exe,[],{input:Buffer.from(Uint32Array.from(words).buffer),encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.error?.message||result.stderr);assert.equal(Number(result.stdout),count);
});
