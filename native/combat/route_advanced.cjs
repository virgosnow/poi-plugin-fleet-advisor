'use strict';
const {compile,packet,decode,baseKeys,baseCounts,ADVANCED,COMBINED}=require('./packet.cjs');
const {airCombat,reconAttackMultiplier}=require('../../src/domain/combat/land_base');
const {scouts}=require('./base.cjs');

// simulateWaves reads both recon multipliers from the original squadron, but
// resolves air control and attack power with the node's arrival counts. Never
// remove an empty slot: it still participates in the stage-one RNG sequence.
function arrivalWave(wave,counts){
  const slots=wave.slots.map(s=>{
    const key=`${wave.rid}:${s.slotId}:${s.itemId}`;
    const count=Object.hasOwn(counts,key)?counts[key]:s.count;
    if(!Number.isInteger(s.count)||s.count<1||s.count>18||!Number.isInteger(count)||count<0||count>s.count)return null;
    return {...s,count};
  });
  if(slots.includes(null))return null;
  const power=side=>Math.floor(slots.reduce((sum,s)=>sum+(s.count&&(airCombat.has(s.type)||scouts.has(s.type))?
    Math.floor(s.aa*Math.sqrt(s.count)+s.proficiency[side]):0),0)*wave.reconMultiplier);
  return {...wave,slots,airPower:{min:power(0),max:power(1)},
    reconAttackMultiplier:wave.reconAttackMultiplier??reconAttackMultiplier(wave.slots)};
}

function build(prep,options,counts){
  try{
    let prepared=prep;
    if(prep.landBase){
      const waves=prep.landBase.waves.map(w=>arrivalWave(w,counts));
      if(waves.includes(null))return null;
      prepared={...prep,landBase:{...prep.landBase,waves,routeCounts:true}};
    }
    const table=compile(prepared,options);
    if(!table||table[1]!==ADVANCED&&table[1]!==COMBINED)return null;
    return {table,node:{prepared,options,keys:prepared.landBase?baseKeys(prepared):[]}};
  }catch{return null;}
}
function prepareAdvanced(prep,options={},counts={}){
  return build(prep,options,counts)?.node??null;
}

// Only the last executed departure writes to the journey. A skipped group
// (all targets sunk, or no capable ASW slot) must not even introduce a key.
function advanceAdvanced(prepared,words,index,counts,result,keys){
  if(!prepared.landBase||result.stopped)return counts;
  return Object.assign(counts,baseCounts(prepared,words,index,keys));
}

async function runAdvanced(runner,prep,options={},counts={},seeds,{signal}={}){
  signal?.throwIfAborted();
  const built=build(prep,options,counts);
  if(!built)return null;
  const {table,node}=built,initial={...counts};
  const words=await runner.run(packet(table,seeds),{signal});
  signal?.throwIfAborted();
  return Array.from(seeds,(_,index)=>{
    const result=decode(node.prepared,node.options,words,index);
    const baseCounts=advanceAdvanced(node.prepared,words,index,{...initial},result,node.keys);
    return {result,baseCounts};
  });
}
module.exports={arrivalWave,prepareAdvanced,advanceAdvanced,runAdvanced};
