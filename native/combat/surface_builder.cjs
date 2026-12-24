'use strict';
// Only regular single-fleet AR rows. All hit/power calculations, including
// rounding between multipliers, live on the other side of this descriptor.
const formations=['lineAhead','doubleLine','diamond','echelon','lineAbreast'];
const engagements=[.6,.8,1,1.2];
const uint=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
const bounded=v=>Number.isFinite(v)&&Math.abs(v)<=65535;
const band=v=>v<29?0:v<33?1:v<53?2:3;

function surfaceBuilder(t,p,o,{recipes,morale},s,stage){
  const own=s.side==='own',torpedo=stage!==2;
  if(s.carrier||s.installation||s.submarine)return null;
  // These are explicit numeric-zero returns before scenarioPower considers
  // damage state. A launched opening torpedo at severe HP is NOT a skip.
  if(stage===1&&s.openingTorpedo===false||stage===3&&bounded(s.torpedo)&&s.torpedo>=0&&
      (own?s.intrinsicTorpedo===0:s.torpedo===0)){
    return (_,first)=>{
      t[first]=1;
      if(stage===1)t[first+24]=t[first+48]=1;
      return true;
    };
  }
  if(own&&(o.ammoByShip?.[s.index]??o.ammo??1)!==1)return null;
  const from=formations.indexOf(own?p.ownFormation:p.enemyFormation);
  const to=formations.indexOf(own?p.enemyFormation:p.ownFormation);
  if(from<0||to<0||morale&&morale.conditions.length>4)return null;
  if(torpedo){
    if(stage===1&&!s.openingTorpedo||!bounded(s.torpedo)||s.torpedo<0)return null;
    if(stage===3&&(own?!(Number.isFinite(s.intrinsicTorpedo)&&s.intrinsicTorpedo>0):!s.torpedo))return null;
  }else if(!bounded(s.fire)||s.fire<0)return null;
  const base=torpedo?(own?s.torpedoRaw:s.torpedoRaw??s.torpedo+5):s.fire+5;
  const fit=torpedo?0:own?s.dayFit:s.dayFit??0;
  // At the lowest formation and engagement even the weakest non-scratch
  // attack must round to >=1. Smaller values may skip and stay in JS.
  if(!bounded(base)||base<(torpedo?4:7)||!bounded(fit)||fit<0)return null;
  const stats=own?s:torpedo?s.torpedoReferenceStats:null;
  const level=stats?.level,luck=stats?.luck;
  const equipment=own?(torpedo?s.accuracy?.torpedo:s.accuracy?.shelling):torpedo?stats?.equipmentAccuracy:0;
  const hitFit=own&&!torpedo?s.accuracy?.fit:0;
  const innate=!own&&torpedo?s.torpedoAccuracyBonus:0;
  if((own||torpedo)&&(!uint(level,1023)||!uint(luck,1023))||!uint(innate,255)||!bounded(equipment)||!bounded(hitFit))return null;
  const flags=(torpedo?4:0)|(own?8:0)|(s.radar&&!torpedo?16:0)|(own&&!torpedo&&s.stype===1?32:0);
  const modifiers=from<<15|to<<18|engagements.indexOf(o.engagement??1)<<21|(o.smokeLevel??0)<<23;
  const storage=recipes.grouped?new Float64Array(6):null;
  const views=storage?[1,2,3,4].map(n=>new Uint32Array(storage.buffer,4,3+2*n)):null;
  return (target,first)=>{
    const ship=own?s:target,index=ship.index;
    const defenseFit=!own&&torpedo?target.torpedoEvasionBonus:fit;
    if(!uint(target.armor,512)||!uint(target.evasion,2047)||!uint(target.luck,2047)||!bounded(defenseFit))return false;
    const condition=o.conditions?.[index]??ship.condition;
    if(!uint(condition,100))return false;
    const initial=band(condition);
    let bands=initial;
    for(let k=1;k<4;k++){
      const value=morale&&k<morale.conditions.length?morale.conditions[k][index]:condition;
      if(!uint(value,100))return false;
      bands|=band(value)<<(2*k);
    }
    const fuel=own?1:o.fuelByShip?.[index]??o.fuel??1;
    const penalty=Math.max(0,75-Math.floor(fuel*100+1e-8));
    // Three packed words then 1..4 binary64 values (trailing zeros omitted).
    // Keep a single immutable payload for all HP slots of the same volley.
    const count=hitFit?4:defenseFit?3:equipment?2:1;
    const values=storage??new Float64Array(2+count);
    const payload=views?views[count-1]:new Uint32Array(values.buffer,4); // align first double after word 2
    payload[0]=target.armor|target.evasion<<10|target.luck<<21;
    payload[1]=own||torpedo?level|luck<<10|innate<<20:0;
    payload[2]=modifiers|penalty<<8|bands;
    values[2]=base;
    if(count>1)values[3]=equipment;
    if(count>2)values[4]=defenseFit;
    if(count>3)values[5]=hitFit;
    const tiers=stage===3?1:3;
    if(recipes.grouped)recipes.surface(first,t.length,payload,flags,tiers);
    for(let tier=0;tier<tiers;tier++){
      const slot=first+tier*24,offset=t.length;
      t[slot]=2;t[slot+1]=0;t[slot+2]=0;t[slot+3]=offset;
      t.push(0,0,0);
      if(!recipes.grouped)recipes.surface(slot,offset,payload,flags|tier);
      for(let k=1;k<(morale?.conditions.length??1);k++){
        if(((bands>>(2*k))&3)===initial)continue;
        morale.change(t,k,slot+1,0);morale.change(t,k,slot+2,0);
      }
    }
    return true;
  };
}
module.exports={surfaceBuilder};
