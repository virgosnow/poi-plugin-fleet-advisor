'use strict';
const {scenarioPower}=require('../../src/domain/combat/combat_battle');
const {referenceHit,fallbackHit}=require('../../src/domain/combat/combat_hit');
const {writeRates}=require('./morale_tables.cjs');
const {canContact}=require('../../src/domain/combat/practice_night_contact');

const MAX_DATA=4194304-524288;
const states=['openingNight','supremacy','superiority','parity','disadvantage','loss','noAirBattle'];
const finite=n=>Number.isFinite(n)&&n>=0;
const fraction=n=>finite(n)&&n<=1;
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const limit=p=>Math.ceil(p*2**32);
// A certain outcome still consumes its draw. Store the carry separately.
const threshold=p=>[limit(p)>>>0,Number(limit(p)===2**32)];

// Ordered conditional tests, followed by an implicit ordinary shot. Only
// friendly aviation tries multiple recipes; surface ships test the first one.
function tests(s){
  if(s.carrier&&!s.nightCarrier)return [];
  if(s.carrier&&s.side==='own'){
    const options=s.nightOptions??[],range=s.nightPowerRange;
    if(!Array.isArray(options)||options.length>12||range!=null&&(!Array.isArray(range)||range.length!==2||
      !finite(range[0])||!finite(range[1])||range[0]>range[1]))return null;
    const rates=range?[.5]:[];
    for(const row of options){
      if(!finite(row?.power)||!fraction(row.rate)||!integer(row.hits??1,1,3))return null;
      rates.push(row.rate);
    }
    return rates;
  }
  let mode=s.nightMode;
  if(s.side==='own'&&s.nightModes?.length){
    const raw=s.nightModes[0],fixed=s.nightFixed?.term;
    if(!raw)return null;
    const rate=raw.coefficient&&finite(fixed)?Math.min(1,(fixed+(s.index===0?15:0))/raw.coefficient):
      raw.coefficient?.4:s.doubleAttackRate??.7;
    mode={...raw,rate};
  }
  if(!mode)return [];
  if(!fraction(mode.rate)||!finite(mode.multiplier)||typeof mode.hits==='number'&&!integer(mode.hits,1,3))return null;
  return [mode.rate];
}

// Ground shots and surface shots share one scout roll. Keep the variant
// order tied to candidate priority, including repeated bonuses on different ships.
function contactBonuses(candidates){
  return [...new Set([0,...candidates.map(row=>row?.bonus)])];
}

// Damage tables precede this contiguous block. All offsets inside the block
// except damage pointers are relative to its start. Bonus index 0 means none.
function compileNight(t,p,o,plan,damage){
  if(!t.length||p.combined||p.hitModel!=='route'||p.blockingReasonCodes?.length||
    !integer(p.allies?.length,1,6)||!integer(p.foes?.length,1,6)||
    p.allies.some(s=>s.installation||s.submarine&&t[1]!==4)||p.foes.some(s=>s.installation)&&t[1]!==5)return null;
  const contact=p.practiceNightContact,air=contact?.states??[];
  if(!Array.isArray(air)||air.length>16||contact&&!air.length)return null;
  const data=[0,air.length,0,0,0,0,...Array(12).fill(0)];
  for(const state of air){
    if(!states.includes(state))return null;
    data.push(Number(canContact('own',state))|Number(canContact('enemy',state))<<1);
  }
  const bonuses=[],fleets=[p.allies,p.foes];
  for(const side of [0,1]){
    const candidates=contact?.[side?'enemy':'own']?.candidates??[];
    if(!Array.isArray(candidates)||candidates.length>36)return null;
    bonuses[side]=contactBonuses(candidates);
    for(const row of candidates){
      if(!fraction(row?.rate)||![5,7,9].includes(row.bonus)||
        row.shipIndex!=null&&!integer(row.shipIndex,0,fleets[side].length-1))return null;
      data.push(row.shipIndex==null?12:6*side+row.shipIndex,...threshold(row.rate),bonuses[side].indexOf(row.bonus));
    }
    data[2+side]=candidates.length;data[4+side]=bonuses[side].length;
  }
  const smokeLevel=integer(o.smokeLevel,1,3)?o.smokeLevel:0;
  for(const side of [0,1])for(const [i,s] of fleets[side].entries()){
    const rates=tests(s),targets=fleets[1-side],formation=side?p.enemyFormation:p.ownFormation;
    if(!rates)return null;
    const ammo=side?1:o.ammoByShip?.[i]??o.ammo??1;
    if(!fraction(ammo))return null;
    data[6+6*side+i]=data.length;
    data.push(rates.length);
    for(let mode=0;mode<=rates.length;mode++){
      data.push(...threshold(rates[mode]??0));
      const count=data.length;data.push(0);
      for(const bonus of bonuses[side])for(const hp of [s.hp,s.hp*.5]){
        // Force just this branch, even at rate 0 or 1. A further draw after
        // activation denotes surface 1–2 hits, never another CI test.
        let draws=0;
        const value=scenarioPower(s,hp,'night',formation,()=>draws++===mode&&mode<rates.length?-1:1,0,bonus);
        const variable=mode<rates.length&&draws===mode+2;
        if(value!==0&&(!integer(value?.power,0,65535)||!integer(value.hits,1,3)))return null;
        data[count]=value===0?0:variable?4:value.hits;
        for(const [j,target] of targets.entries()){
          // Ground shots use their own eligibility, activation and power.
          if(value===0||target.submarine||target.installation){data.push(0,0,0);continue;}
          const rateAt=condition=>(side?referenceHit(s,target,{phase:'night',special:true,attackerFormation:formation,
            defenderFormation:p.ownFormation,condition,fuel:o.fuelByShip?.[j]??o.fuel??1,
            attackPower:value.power,smokeLevel}):null)??(smokeLevel?fallbackHit(s,'night',smokeLevel):.75);
          if(!writeRates(data,data.length,damage,side?j:i,'night',rateAt))return null;
          const ptr=damage(target,value.power,ammo,false,0,0);
          if(!integer(ptr,1,MAX_DATA)||t.length>MAX_DATA)return null;
          data.push(ptr);
        }
      }
    }
  }
  const offset=t.length;
  if(offset+data.length>MAX_DATA)return null;
  data[0]=data.length;
  damage.morale?.place(data,offset);
  for(const word of data)t.push(word);
  return offset;
}
module.exports={compileNight,contactBonuses,nightTests:tests};
