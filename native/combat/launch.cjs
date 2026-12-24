'use strict';
const {chance}=require('../../src/domain/combat/critical_reference');
const MAX_DATA=4194304-524288;
const bounded=(v,max)=>Number.isFinite(v)&&v>=0&&v<=max;
const integer=(v,max)=>Number.isInteger(v)&&bounded(v,max);
const cutoff=p=>Math.ceil(p*2**32);

// Air control is compiled once, so a jet kill must not remove any enemy
// contribution. Scouts count for land bases but not for fleet air control.
function supportsJet({kind,foes,enemyAir,enemyDay,landBase}){
  if(kind!=='battle'||landBase?.enemySlots?.length||landBase?.enemyAirPower>0)return false;
  for(const [i,ship] of foes.entries()){
    const air=enemyAir?.[i];
    if(ship.submarine||ship.carrier||air?.attacks?.length||air?.status==='unknown'||
      ship.aircraft>0&&air?.status!=='known')return false;
  }
  return !enemyDay||Array.isArray(enemyDay.slots)&&enemyDay.slots.every(s=>s?.recon===true||s?.count===0);
}

function compileLaunch(t,prepared,options,plan,damage,jet=false,dynamic=false){
  const {allies,foes}=prepared,phase=jet?plan?.jet:plan?.air;
  if(prepared.hitModel!=='route'||prepared.combined&&!dynamic||!Array.isArray(phase?.list)||
    !allies.length||allies.length>6||!foes.length||foes.length>(prepared.combined?12:6)||
    allies.some(s=>s.installation||s.submarine&&(jet||dynamic||t[1]>4))||foes.some((s,i)=>prepared.enemyAir?.[i]?.unresolvedAttack)||
    jet&&(!phase.list.length||phase.hasEnemy||!dynamic&&!supportsJet(prepared)))return null;
  const list=jet?phase.list:phase.list.filter(row=>row?.side!=='enemy');
  if(list.length>36)return null;

  // Section size includes both header words. Each mode has one damage pointer
  // per enemy; an all-zero mode consumes the power draw but never picks a target.
  const data=[list.length,0],hit=.75,seen=new Set();
  for(const launch of list){
    const {side,i,p,bonus}=launch||{};
    if(side!=='own'||!integer(i,allies.length-1)||!integer(p?.slot,5)||seen.has(i*8+p.slot)||
      !bounded(p.powerMin,65535)||!bounded(p.powerMax,65535)||p.powerMin>p.powerMax)return null;
    seen.add(i*8+p.slot);
    // routeJetAttacks already resolved interception and the reference count.
    // Never substitute ordinary survivors or reconstruct a full hangar here.
    const ref=p.referencePowers;
    if(jet&&(!integer(p.referencePlanes,256)||!p.referencePlanes||!Array.isArray(ref)||ref.length!==1||
      !ref[0]||ref[0]!==p.powerMin||ref[0]!==p.powerMax))return null;
    const powers=ref??[p.powerMin,p.powerMax];
    if(!Array.isArray(powers)||!powers.length||powers.length>2)return null;
    const ammo=options.ammoByShip?.[i]??options.ammo??1;
    const {rateBonus=0,damageBonus=0}=bonus??{};
    if(!bounded(ammo,1)||!bounded(rateBonus,100)||!bounded(damageBonus,1))return null;
    data.push(i,powers.length,cutoff(hit),cutoff(chance('air',hit,rateBonus)));
    for(const power of powers){
      if(!integer(power,65535))return null;
      for(const defender of foes){
        if(!power){data.push(0);continue;}
        const ptr=damage(defender,power,ammo,false,0,damageBonus);
        if(!integer(ptr,MAX_DATA)||!ptr||t.length>MAX_DATA)return null;
        data.push(ptr);
      }
    }
  }
  const offset=t.length;
  if(offset+data.length>MAX_DATA)return null;
  data[1]=data.length;
  t.push(...data);
  return offset;
}
module.exports={compileLaunch};
