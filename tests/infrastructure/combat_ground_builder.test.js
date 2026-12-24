'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {compile,CONTROL,MAX_ENEMY_HP}=require('../../native/combat/packet.cjs');
const {groundCases,capitalGroundCases}=require('../../tools/bench/ground-cases.cjs');
const {groundAirCase}=require('../../tools/bench/ground-air-cases.cjs');
const ground=require('../../src/domain/combat/combat_ground');

function capture(p,o){
  const blocks=[],recipes={ground(offset,words,payload){blocks.push({offset,words,payload});}};
  const table=compile(p,o,null,{recipes});
  return {blocks,table};
}
function contacts(p){
  p.practiceNightContact={states:[p.kind==='nightBattle'?'openingNight':'superiority'],
    own:{candidates:[9,7,9,5].map((bonus,shipIndex)=>({bonus,shipIndex,rate:.3}))},enemy:{candidates:[]}};
}

test('6-4 reserves one independent, zero-filled recipe per eligible phase without calling JS ground power',t=>{
  const {prepared:p,options:o}=capitalGroundCases()[0];
  contacts(p);p.foes[0].hp=MAX_ENEMY_HP;p.foes[0].armor=512;
  t.mock.method(ground,'groundAttackPower',()=>assert.fail('JS ground calculation'));
  const {blocks,table}=capture(p,o);
  assert.equal(blocks.length,32);
  assert.equal(Math.max(...blocks.map(b=>b.words)),1040);
  assert.equal(table[table[7]],0x53435231);
  let next=table[7]+1;
  for(const {offset,words,payload} of blocks){
    assert(payload instanceof Uint32Array&&payload.length<=32);
    assert(offset>=next&&offset+words<=table[table[CONTROL+1]+19]&&offset+words<=table[6]);
    assert(table.subarray(offset,offset+words).every(v=>v===0));
    next=offset+words;
  }
});

test('unknown, ineligible and non-6-4 attacks keep JS decisions; fractional armor retains the legacy rows',()=>{
  const {prepared,options}=capitalGroundCases()[0];
  for(const change of [r=>r.aircraftUncertain=true,r=>r.day.effect.status='unknown',r=>r.day.base.value=null,
    r=>r.night.eligible=null,r=>r.night.specialKnown=false,r=>r.night.mode.hits=3,
    r=>r.night.mode.id='mainTorpedoRadar',r=>r.night.base.fit=NaN,
    r=>Object.assign(r.night,{bare:true,torpedo:{value:100}})]){
    const p=structuredClone(prepared);change(p.allies[1].ground[0]);
    assert.equal(compile(p,options),null,String(change));
    assert.equal(capture(p,options).table,null,String(change));
  }
  for(const change of [p=>p.area='4-5',p=>p.foes[0].armor=114.5,p=>{
    for(const actor of p.allies)actor.ground[0].day.eligible=false;
  }]){
    const {prepared:p,options:o}=groundCases()[0];change(p);
    const {table,blocks}=capture(p,o);
    assert.deepEqual(table,compile(p,o));assert.equal(blocks.length,0);
  }
});

// Compare by FAC1 pointer position: the original damage dictionary interns
// equal powers, so physically contiguous blocks need not share its offsets.
function compare(p,o,input){
  const expected=compile(p,o),{table,blocks}=capture(p,o);
  assert(expected&&table&&blocks.length);
  const start=table[table[CONTROL+1]+19],ref=expected[expected[CONTROL+1]+19];
  const stride=table[1]===5?14:5;
  const variants=new Set([0,...(p.practiceNightContact?.own?.candidates??[]).map(r=>r.bonus)]).size;
  const pointers=new Map();
  for(let i=0;i<36*(stride+4*(variants-1));i++){
    const ptr=table[start+i],old=expected[ref+i];
    if(i<36*stride&&![2,3,4,7,8,12,13].includes(i%stride)||!old){
      assert.equal(ptr,old,`ground control word ${i}`);continue;
    }
    assert(!pointers.has(ptr));pointers.set(ptr,old);
  }
  for(const {offset,words,payload} of blocks){
    input.push(payload.length,words,...payload);
    let at=offset;
    while(at<offset+words){
      const old=pointers.get(at);assert(old);pointers.delete(at);
      const tag=expected[old],size=tag>>>16===0x4152?3:tag>>>16===0x414d?1+4*Math.ceil((tag&65535)/32):1+3*tag;
      input.push(...expected.subarray(old,old+size));at+=size;
    }
    assert.equal(at,offset+words);
  }
  assert.equal(pointers.size,0);
  return blocks.length;
}

const host=`#include "ground_builder.hpp"
#include <cstdio>
#ifdef _WIN32
#include <io.h>
#include <fcntl.h>
#endif
int main(){
#ifdef _WIN32
    _setmode(_fileno(stdin),_O_BINARY);
#endif
    std::uint32_t h[2], payload[32], expected[1040], out[1042];
    unsigned n=0;
    while(std::fread(h,4,2,stdin)==2){
        const auto len=h[0], words=h[1];
        if(len>32 || words>1040 || std::fread(payload,4,len,stdin)!=len || std::fread(expected,4,words,stdin)!=words)return 1;
        out[0]=out[words+1]=0xabcdef01;
        if(!compiler::buildGround(out+1,words,payload,len))return 2;
        for(unsigned i=0;i<words;++i)if(out[i+1]!=expected[i]){
            std::fprintf(stderr,"block %u word %u got %u expected %u",n,i,out[i+1],expected[i]);return 3;
        }
        if(compiler::buildGround(out+1,words-1,payload,len) || compiler::buildGround(out+1,words,payload,len-1))return 4;
        payload[0]|=0x80000000u;
        if(compiler::buildGround(out+1,words,payload,len))return 5;
        payload[0]&=0x7fffffffu;payload[1]=0x090907;
        if(compiler::buildGround(out+1,words,payload,len))return 6;
        payload[1]=0;payload[3]=0x7ff80000;
        if(compiler::buildGround(out+1,words,payload,len))return 7;
        if(out[0]!=0xabcdef01 || out[words+1]!=0xabcdef01)return 8;
        ++n;
    }
    std::printf("%u",n);
}`;
function build(t){
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'fa-ground-'));
  t.after(()=>fs.rmSync(cwd,{force:true,recursive:true,maxRetries:5}));
  const win=process.platform==='win32',include=path.resolve(__dirname,'../../native/combat');
  const compiler=process.env.CXX||(win?'cl.exe':'c++'),exe=path.join(cwd,win?'ground.exe':'ground');
  fs.writeFileSync(path.join(cwd,'ground.cpp'),host);
  const args=win&&/^cl(\.exe)?$/i.test(path.basename(compiler))?
    ['/nologo','/std:c++17','/EHsc','/utf-8','/O2','/fp:precise','/I',include,'ground.cpp']:
    ['-std=c++17','-O2','-I',include,'ground.cpp','-o',exe];
  const result=spawnSync(compiler,args,{cwd,windowsHide:true,encoding:'utf8'});
  if(result.error?.code==='ENOENT'&&!process.env.CXX)return t.skip('Requires a C++17 compiler on PATH');
  assert.equal(result.status,0,result.error?.message||result.stdout+result.stderr);
  return exe;
}

test('C++ ground blocks exactly match JS day, night, AP, proficiency, contact, HP tiers and ammo rounding',t=>{
  const exe=build(t);if(!exe)return;
  const input=[];let n=0;
  const capital=capitalGroundCases(),air=groundAirCase('6-4','N',3);
  for(const {prepared,options} of [...groundCases(),...capital,air])n+=compare(prepared,options,input);
  const {prepared:p,options:o}=capital[0];contacts(p);
  p.foes[0].hp=MAX_ENEMY_HP;p.foes[0].armor=512;p.foes[1].armor=0;
  const [bb,dd,plain]=p.allies;
  // Bare night bypasses even unknown equipment effects, including fit.
  Object.assign(bb.ground[0].night,{bare:true,torpedo:{value:219},effect:{status:'unknown'}});
  dd.nightModes=[{id:'mainTorpedoRadar',coefficient:130,hits:'1–2',multiplier:1.3}];
  dd.ground[0].night.mode=dd.nightModes[0];
  dd.ground[1].night.mode={...dd.nightModes[0],hits:1};
  Object.assign(plain.ground[0].night,{singleOnly:true,specialKnown:false});
  for(const part of [bb.ground[1].day,bb.ground[1].night]){
    part.base.fit=Math.sqrt(2);part.effect.hullAddition=30;part.effect.addition=33.5;
    part.effect.multiplier=1.4;part.effect.postMultiplier=1.25;
  }
  bb.ground[1].target.items.push({type:4,master:{}});
  bb.ground[2].target.items.push({type:12,master:{}});
  const hay=bb.ground[3].target;
  hay.master={...hay.master,api_id:352,api_stype:22};
  hay.items=[{type:8,master:{api_baku:5}},{type:11,master:{api_baku:8}}];
  for(const ownFormation of ['lineAhead','doubleLine','diamond','echelon','lineAbreast']){
    p.ownFormation=ownFormation;
    for(const engagement of [.6,.8,1,1.2]){
      n+=compare(p,{...o,engagement,ammoByShip:[.8,1,.1+.2,0]},input);
      n+=compare(p,{...o,engagement,ammoByShip:[1,.6,1,1]},input);
    }
  }
  const result=spawnSync(exe,[],{input:Buffer.from(Uint32Array.from(input).buffer),encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.error?.message||result.stderr);assert.equal(Number(result.stdout),n);
});
