'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {compileWaves,createBaseTemplates}=require('../../native/combat/base.cjs');
const {compile}=require('../../native/combat/packet.cjs');
const {advancedBaseCases}=require('../../tools/bench/advanced-base-cases.cjs');

// Encode every damage call in order, with addresses relative to this frame.
function frame(p,templates,prefix=2,options={}){
  const table=Array(prefix).fill(0);
  function damage(target,value,ammo,asw,penetration,bonus){
    const ptr=table.length;
    table.push(p.foes.indexOf(target),target.armor,value,ammo,Number(asw),penetration,bonus);
    return ptr;
  }
  if(templates)damage.baseTemplates=templates;
  const offset=compileWaves(table,p,options,{air:{list:[]}},damage,true);
  return offset?{table,offset}:null;
}

test('packet compilation reuses waves across engagement and morale variants without changing a word',()=>{
  const baseTemplates=createBaseTemplates();
  for(const {prepared:p,options} of advancedBaseCases()){
    for(const [engagement,condition] of [[.6,19],[1.2,53]]){
      const opts={...options,engagement,conditions:p.allies.map(()=>condition)};
      const expected=compile(p,opts),before=baseTemplates.stats;
      assert(expected);assert.deepEqual(compile(p,opts,undefined,{baseTemplates}),expected);
      assert(baseTemplates.stats.hits>before.hits);
    }
  }
});

test('wave templates share only static curves, not damage addresses or actors',()=>{
  const cache=createBaseTemplates();
  for(const {prepared:p} of advancedBaseCases()){
    const copy=structuredClone(p),first=frame(p,cache);
    assert(first&&first.offset>2);assert.deepEqual(first,frame(p));
    assert.deepEqual(p,copy);first.table.fill(0);
    const before=cache.stats;
    copy.foes[0].armor+=.5;copy.allies[0].fire++;
    const options={engagement:.6,conditions:copy.allies.map(()=>19)};
    assert.deepEqual(frame(copy,cache,53,options),frame(copy,null,53,options));
    assert.equal(cache.stats.entries,before.entries);assert(cache.stats.hits>before.hits);
    assert.equal(compileWaves([0,5],copy,options,{air:{list:[]}},
      Object.assign(()=>0,{baseTemplates:cache}),true),null);
  }
});

function mixed(){
  const [{prepared:p}]=advancedBaseCases();
  const wave=p.landBase.waves[2];
  p.landBase.waves=[wave];delete wave.reconAttackMultiplier;
  Object.assign(p.foes[0],{installation:true,id:1666});p.foes[1].submarine=true;
  return p;
}
test('in-place edits rekey strike, recon, interception and air curves; invalid inputs still fail',()=>{
  const p=mixed(),cache=createBaseTemplates(),original=frame(p,cache);
  assert(original);
  for(const patch of [
    s=>s.fire+=5,s=>s.torpedo+=5,s=>s.asw+=5,s=>s.stars=0,s=>s.rank=0,s=>s.type=8,
    s=>s.count--,s=>s.aa+=6,s=>s.proficiency[1]+=20,
    (_,w)=>w.reconMultiplier=1,(_,w)=>w.reconAttackMultiplier=1,(_,w)=>w.slots[3].masterId=311,
    (_,w,b)=>b.enemySlots[0].aa++,(_,w,b)=>b.enemySlots[0].count--,
    (_,w,b)=>b.antiAir.profiles[0].weighted=400,(_,w,b)=>b.antiAir.profiles[0].defense=400,
    (_,w,b,x)=>x.foes[0].id=1653,(_,w,b,x)=>x.foes[0].installation=false,
    (_,w,b,x)=>x.foes[1].submarine=false,
    (_,w,b,x)=>{x.combined=true;x.mainCount=3;b.antiAir.profiles.forEach((a,i)=>a.combinedFactor=i<3?.8:.48);}
  ]){
    const x=structuredClone(p),b=x.landBase,[w]=b.waves;
    frame(x,cache);patch(w.slots[1],w,b,x);
    const expected=frame(x);
    assert(expected);assert.notDeepEqual(expected,original,String(patch));
    assert.deepEqual(frame(x,cache),expected,String(patch));
  }
  const [wave]=p.landBase.waves;
  const slot=wave.slots[1],aa=slot.aa;
  slot.aa=NaN;assert.equal(frame(p,cache),null);slot.aa=aa;
  p.landBase.routeCounts=true;slot.count=0;
  assert.deepEqual(frame(p,cache),frame(p));
  p.landBase.routeCounts=false;assert.equal(frame(p,cache),null);
  slot.count=18;wave.reconAttackMultiplier=65535;slot.torpedo=65535;
  assert.equal(frame(p),null);assert.equal(frame(p,cache),null);
});

test('wave cache has bounded capacity and clears independently of other finalists',()=>{
  const a=createBaseTemplates(),b=createBaseTemplates(),p=mixed();
  const [wave]=p.landBase.waves;
  wave.slots=[wave.slots[1]];wave.slots[0].count=1;
  const expected=frame(p,a);assert.deepEqual(b.stats,{entries:0,hits:0});
  assert.deepEqual(frame(p,b),expected);const before=b.stats;
  for(let n=1;n<=300;n++){
    wave.slots[0].fire=n;
    assert.deepEqual(frame(p,a),frame(p));
  }
  assert.equal(a.stats.entries,256);a.clear();
  assert.deepEqual(a.stats,{entries:0,hits:0});assert.deepEqual(b.stats,before);
  assert.deepEqual(frame(p,a),frame(p));
});
