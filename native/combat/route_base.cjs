'use strict';
const {isDeepStrictEqual}=require('node:util');
const {resolveWave,proportionalLoss,fixedLoss}=require('../../src/domain/combat/enemy_land_air');

// Supplement an already compiled v4 base, not a second copy of its damage
// tables. Layout: global indices[4], positive air power masks[4], then one
// [fixed, proportional(1)..proportional(18)] row per node AA profile.
function routeBase(prepared,slotIndices){
  const base=prepared?.landBase,waves=base?.waves,wave=waves?.[0],slots=wave?.slots;
  const profiles=base?.antiAir?.profiles;
  if(!Array.isArray(waves)||!waves.length||waves.length>2||waves.length===2&&!isDeepStrictEqual(wave,waves[1])||
    !Array.isArray(slots)||!slots.length||slots.length>4||wave.reconMultiplier!==1||
    !Array.isArray(base.enemySlots)||base.enemySlots.length||base.enemyAirPower!==0||
    base.antiAir?.status!=='known'||!Array.isArray(profiles)||!profiles.length||profiles.length>6||
    !Array.isArray(slotIndices)||slotIndices.length!==slots.length||new Set(slotIndices).size!==slots.length)return null;
  const data=new Uint32Array(8+19*profiles.length);
  for(const [i,slot] of slots.entries()){
    const index=slotIndices[i];
    if(!Number.isInteger(index)||index<0||index>=12||slot?.type!==47||
      !Number.isInteger(slot.count)||slot.count<1||slot.count>18)return null;
    data[i]=index;
    // With no enemy planes and no recon multiplier the wave has z=1 iff
    // at least one individual slot has positive (already floored) power.
    const one={...wave,slots:[slot]},key=`${wave.rid}:${slot.slotId}:${slot.itemId}`;
    const counts=new Map();
    for(let n=1;n<=slot.count;n++){
      counts.set(key,n);
      if(resolveWave(one,counts,[],0))data[4+i]|=1<<n;
    }
  }
  for(const [i,profile] of profiles.entries()){
    const row=8+19*i;
    data[row]=Math.min(18,fixedLoss(profile));
    for(let n=1;n<=18;n++)data[row+n]=Math.min(n,proportionalLoss(n,profile));
  }
  return data;
}
module.exports={routeBase};
