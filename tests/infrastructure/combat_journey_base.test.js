'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {advancedBaseCases}=require('../../tools/bench/advanced-base-cases.cjs');
const {baseKeys}=require('../../native/combat/packet.cjs');
const {journeyBase}=require('../../native/combat/journey_base.cjs');
const {resolveWave}=require('../../src/domain/combat/enemy_land_air');

// Interpret only the integer fields read by prepareJourneyBase. Each pair of
// concentrated waves must consume one group, regardless of the slot IDs.
function powers(data,own,global){
  const result=[];
  let row=own,slot=0;
  while(slot<own){
    const slots=data[row];
    assert(slots>=1&&slots<=4);
    row+=3;
    let sum=0,max=0;
    for(let i=0;i<slots;i++,slot++,row+=23){
      const n=global[data[slot]]&31;
      sum+=data[row+4+n];max+=data[row+22];
    }
    result.push(data[row+sum]);
    row+=max+1;
  }
  assert.equal(row,data.length);
  return result;
}

function check(prep){
  const keys=baseKeys(prep),indices=keys.map((_,i)=>(5*i+11)%12);
  const data=journeyBase(prep,indices);
  assert(data instanceof Uint32Array);
  assert.deepEqual([...data.slice(0,keys.length)],indices);
  const waves=prep.landBase.waves,groups=[...new Set(waves.map(w=>w.rid))];
  for(let i=0;i<keys.length;i++)for(let n=0;n<=18;n++){
    const global=new Uint32Array(12),counts=new Map();
    for(const [j,key] of keys.entries()){
      const count=j===i?n:(j*3+n)%19;
      global[indices[j]]=count|(j%2?32:0);
      counts.set(key,count);
    }
    const actual=powers(data,keys.length,global);
    assert.equal(actual.length,groups.length);
    for(const wave of waves){
      const ap=actual[groups.indexOf(wave.rid)];
      // At enemy = 3*ap the JS result first becomes loss. The two adjacent
      // integer points uniquely determine the exact friendly power.
      if(!ap)assert.equal(resolveWave(wave,counts,null,0),0);
      else{
        assert.equal(resolveWave(wave,counts,null,3*ap-1),7);
        assert.equal(resolveWave(wave,counts,null,3*ap),10);
      }
    }
  }
}

test('journey air curves match resolveWave across depleted, permuted, recon and concentrated slots',()=>{
  for(const {prepared} of advancedBaseCases()){
    const before=structuredClone(prepared);
    check(prepared);
    assert.deepEqual(prepared,before);
  }
});

test('journey rounds after summing floored contributions, omits nonparticipants and retains recon at zero',()=>{
  const [{prepared:p}]=advancedBaseCases(),[wave]=p.landBase.waves;
  p.landBase.waves=[wave];
  wave.reconMultiplier=1.15;
  for(const [i,s] of wave.slots.entries())Object.assign(s,{type:[6,49,91,26][i],aa:99,proficiency:[0,3]});
  const data=journeyBase(p,Uint32Array.of(2,1,3,0));
  assert.deepEqual(powers(data,4,[18,0,1,18]),[114]);
  assert.deepEqual(powers(data,4,[18,1,0,18]),[114]);
  assert.deepEqual(powers(data,4,[18,0,0,18]),[0]);
  assert.deepEqual(powers(data,4,[0,1,1,0]),[229]);
  check(p);
});

test('journey appendix rejects invalid mappings, ambiguous repeats, bad slot data and overflowing curves',()=>{
  const [{prepared:p}]=advancedBaseCases(),[wave]=p.landBase.waves;
  p.landBase.waves=[wave];
  const ok=[11,9,1,0];
  for(const bad of [null,[],[1,2,3],[0,1,1,2],[0,1,2,12],[0,-1,2,3],[0,1.5,2,3]])
    assert.equal(journeyBase(p,bad),null);
  assert.equal(journeyBase({},[]),null);
  p.landBase.waves.push({...wave,reconMultiplier:1.18});
  assert.equal(journeyBase(p,ok),null);
  p.landBase.waves.pop();
  for(const patch of [{aa:NaN},{aa:65535},{proficiency:[1,Infinity]},{type:999},{count:19}]){
    const copy=structuredClone(p);
    Object.assign(copy.landBase.waves[0].slots[0],patch);
    assert.equal(journeyBase(copy,ok),null);
  }
  wave.slots[0].count=0;
  assert.equal(journeyBase(p,ok),null);
  p.landBase.routeCounts=true;
  assert(journeyBase(p,ok));
});
