'use strict';
const {waveGroups,scouts}=require('./base.cjs');

// After one global index per local slot, each distinct squadron stores:
//   slots, recon (2 words), [effective AA (2), bonus (2), power[0..18]] per slot,
//   floor(total * recon)[0..sum(power[18])].
// The binary64 operands let the host verify every entry. Only the integer
// curves are read on device: e.g. floor(100 * 1.15) is 114 in JS, not 115.
function journeyBase(prep,indices){
  const base=prep?.landBase,groups=waveGroups(base?.waves,base?.routeCounts===true);
  if(!groups||!Array.isArray(indices)&&!(indices instanceof Uint32Array)||
    indices.length!==groups.reduce((n,g)=>n+g.wave.slots.length,0))return null;
  const data=Array.from(indices);
  if(new Set(data).size!==data.length||data.some(i=>!Number.isInteger(i)||i<0||i>=12))return null;
  const bits=new DataView(new ArrayBuffer(8));
  function operand(value){
    bits.setFloat64(0,value,true);
    data.push(bits.getUint32(0,true),bits.getUint32(4,true));
  }
  for(const {wave} of groups){
    data.push(wave.slots.length);
    operand(wave.reconMultiplier);
    let maximum=0;
    for(const s of wave.slots){
      // Match enemy_land_air.basePower, not land_base.airCombat: type 91
      // draws for losses but contributes no power, just like types 25/26.
      const active=scouts.has(s.type)||[6,7,8,11,45,56,47,48,53].includes(s.type);
      const aa=active?s.aa:0,bonus=active?(s.proficiency[0]+s.proficiency[1])/2:0;
      operand(aa);operand(bonus);
      data.push(0);
      for(let n=1;n<=18;n++)data.push(Math.floor(aa*Math.sqrt(n)+bonus));
      maximum+=data.at(-1);
    }
    if(maximum>65535||Math.floor(maximum*wave.reconMultiplier)>65535)return null;
    for(let sum=0;sum<=maximum;sum++)data.push(Math.floor(sum*wave.reconMultiplier));
  }
  return Uint32Array.from(data);
}
module.exports={journeyBase};
