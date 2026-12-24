'use strict';
const {apMultiplier,groundAviation,groundBombingValue}=require('../../src/domain/combat/attack_power');
const {groundBomber}=require('../../src/domain/combat/installation_attack');
const within=(n,max)=>Number.isFinite(n)&&n>=0&&n<=max;

// One independent damage block per pair and phase. Keep the equipment and
// eligibility decisions in JS; send binary64 inputs, not rounded shot powers.
// The bounds also keep the largest post-cap power below 65536 for every tier.
function groundBuilder(t,recipes,reading,dark,test,bonuses,formation,armor,ammo,bonus,remaining){
  const {target}=reading,part=dark?reading.night:reading.day,{base,effect,mode}=part;
  if(reading.aircraftUncertain||test&&part.specialKnown===false||!Number.isInteger(armor)||!within(armor,512)||
    !within(base.value,1024)||!within(bonus,1)||!within(formation,1.2))return null;
  const bare=dark&&part.bare,air=!dark&&groundAviation(target.master,target.items);
  const torpedo=bare?part.torpedo?.value:0;
  if(bare&&(!within(torpedo,1024)||[2,3,13,14].includes(Number(target.master.api_stype))))return null;
  if(!bare&&(effect.status!=='known'||!within(base.fit,32)||!within(effect.hullMultiplier,2)||
    !within(effect.hullAddition,64)||!within(effect.multiplier,128)||!within(effect.addition,2048)||
    !within(effect.postMultiplier,32)))return null;
  const bomb=air?groundBombingValue(target.master,target.items,groundBomber):0;
  if(!within(bomb,256))return null;
  let hits=1,multiplier=1,contacts=0;
  if(test&&!bare){
    multiplier=mode.multiplier;
    if(!within(multiplier,2))return null;
    if(mode.id==='mainTorpedoRadar'&&mode.hits==='1–2')hits=3;
    else if(mode.hits===1||mode.hits===2)hits=mode.hits;
    else return null;
  }
  if(dark)for(let i=1;i<bonuses.length;i++){
    if(i>3||![5,7,9].includes(bonuses[i]))return null;
    contacts|=bonuses[i]<<((i-1)*8);
  }
  // AR at full ammo, AM otherwise (zero armor uses the one explicit roll).
  const step=ammo===1?3:armor?1+4*Math.ceil(armor/32):4;
  const words=step*(dark?bonuses.length*(test?4:2):3),offset=t.length;
  if(words>remaining||!(offset>t[7]))return null;
  const values=new Float64Array(dark?11:13),payload=new Uint32Array(values.buffer);
  payload[0]=armor|(dark?1024:0)|(test?2048:0)|(bare?4096:0)|(air?8192:0);
  payload[1]=contacts;
  values[1]=ammo;values[2]=base.value;
  if(!bare){
    values[3]=base.fit;values[4]=effect.hullMultiplier;values[5]=effect.hullAddition;
    values[6]=effect.multiplier;values[7]=effect.addition;values[8]=effect.postMultiplier;
  }
  values[9]=dark?multiplier:formation;
  values[10]=dark?torpedo:apMultiplier(target);
  if(!dark){values[11]=bonus;values[12]=bomb;}
  for(let i=0;i<words;i++)t.push(0);
  recipes.ground(offset,words,payload);
  return {offset,step,hits};
}
module.exports={groundBuilder};
