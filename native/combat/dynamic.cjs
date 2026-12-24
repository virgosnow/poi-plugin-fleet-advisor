'use strict';
const {compileLaunch}=require('./launch.cjs');
const {compileAir}=require('./air.cjs');
const {compileWaves,scouts}=require('./base.cjs');
const {power}=require('../../src/domain/combat/enemy_land_air');
const {loadout}=require('../../src/domain/combat/enemy_air_combat');
const int=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;

// Resolve exact JS boundaries once. A wiped fighter contributes zero even
// when its carrier survived; recon contributes to LBAS only, never fleet AP.
function state(ours,theirs){
  if(!theirs)return ours>0?2:1;
  return ours>=theirs*3?2:ours>=theirs*1.5?3:ours>theirs*2/3?4:ours>theirs/3?5:6;
}
const slotId=s=>s.shipIndex*6+s.slotIndex;
function compileDynamic(t,p,o,plan,damage){
  if(!['battle','asw','aerialRaid','aerialCombat'].includes(p.kind)||p.allies.some(s=>s.submarine)||
    p.ownJet&&p.kind!=='battle'||p.combined&&p.ownJet)return null;
  const day=p.kind==='battle'?p.enemyDay:null,slots=day?.slots??[],bases=p.landBase?.enemySlots??[];
  if(!Array.isArray(slots)||!Array.isArray(bases)||slots.length>72||bases.length>36||
    day&&(!Array.isArray(day.slots)||!Number.isFinite(day.ownAir)||day.ownAir<0))return null;
  const source=new Map(bases.map((s,i)=>[slotId(s),i+1])),seen=new Set();
  for(const slot of slots){
    if(!int(slot.shipIndex,p.foes.length-1)||!int(slot.slotIndex,5)||!int(slot.count,256)||
      !Number.isFinite(slot.aa)||slot.aa<0||slot.recon!==scouts.has(slot.type)||seen.has(slotId(slot)))return null;
    seen.add(slotId(slot));
    const pos=source.get(slotId(slot));
    if(pos&&bases[pos-1].count!==slot.count)return null;
  }
  const max=power(slots,false);
  if(!int(max,4096))return null;
  const base=p.landBase?compileWaves(t,p,o,plan,damage,true):0;
  const launch=compileLaunch(t,p,o,plan,damage,false,true);
  const jet=p.ownJet?compileLaunch(t,p,o,plan,damage,true,true):0;
  const air=plan.air.hasEnemy?compileAir(t,p,o,plan,damage,undefined,true):0;
  if(!launch||p.ownJet&&!jet||p.landBase&&!base||plan.air.hasEnemy&&!air)return null;
  const data=[base,launch,jet,air,slots.length,max,p.kind==='aerialCombat'?2:1];
  for(let n=0;n<=max;n++)data.push(day?state(day.ownAir,n):0);
  for(const slot of slots){
    const {shipIndex:i,slotIndex:j,count,type}=slot;
    const fighter=[6,56].includes(type)&&loadout(p.foes[i].id)?.carrierCiConfirmed;
    data.push(i,j,count,source.get(slotId(slot))??0,Number(!!fighter));
    for(let n=0;n<=count;n++)data.push(power([{...slot,count:n}],false));
  }
  // launch order differs from enemyDay order. Never substitute a guessed
  // post-base count for an attacking slot absent from the LBAS slot list.
  for(const row of plan.air.list)if(row.side==='enemy'){
    const pos=source.get(6*row.i+row.p.slot)??0;
    if(p.landBase&&(!pos||bases[pos-1].count>row.p.planesMax))return null;
    data.push(pos);
  }
  const offset=t.length;
  for(const value of data)t.push(value);
  return offset;
}
module.exports={compileDynamic};
