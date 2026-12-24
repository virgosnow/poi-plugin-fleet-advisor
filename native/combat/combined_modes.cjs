'use strict';
const {scenarioPower}=require('../../src/domain/combat/combat_battle');
const {canContact}=require('../../src/domain/combat/practice_night_contact');
const enemy=require('../../src/domain/combat/enemy_air_combat');
const {states}=require('./day.cjs');
const {nightTests,contactBonuses}=require('./night.cjs');
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const finite=n=>Number.isFinite(n)&&n>=0;
const fraction=n=>finite(n)&&n<=1;
function threshold(p){
  const limit=Math.ceil(p*2**32);
  return [limit>>>0,Number(limit===2**32)];
}
function append(t,data,damage){
  const offset=t.length;
  damage?.morale?.place(data,offset);
  for(const n of data)t.push(n);
  return offset;
}

// Extended v6: a shared mode layout for ordered day tests and night recipes.
// Each test has a two-word threshold, hit count, then rows by scout bonus,
// damage tier and target (global enemy index, not component-local position).
function compileModes(t,p,o,plan,shot,damage,dynamic,launches){
  const {allies,foes,mainCount}=p;
  const header=[0,0,Number(!!o.specialUsed),launches,0,...Array(12+6*7+12*2).fill(0)];
  function shots(data,s,phase,power,salvo=false){
    const own=s.side==='own',bonus=own&&phase==='shelling'?plan.proficiency[s.index]:null;
    for(const target of own?foes:allies){
      const k=data.length;data.push(0,0,0);
      // Explicit salvos keep their original phase even if pickTarget chooses
      // a submarine. Numeric zero skips; an object with power zero strikes.
      if(power===null||target.submarine&&!salvo)continue;
      if(!shot(k,s,target,phase,power,bonus,data,true))return false;
    }
    return true;
  }
  for(const s of allies.concat(foes)){
    const own=s.side==='own',i=s.index,cache=new Map();
    const formation=own?p.ownFormation:p.enemyFormation,adjust=own?5:i<mainCount?10:-5;
    function day(rows){
      if(rows==null)return 0;
      if(!Array.isArray(rows)||rows.length>12)return null;
      if(!rows.length)return 0;
      const data=[rows.length];
      for(const row of rows){
        if(!fraction(row?.chance)||!integer(row.hits,1,3)||!finite(row.multiplier))return null;
        data.push(...threshold(row.chance),row.hits);
        for(const hp of [s.hp,s.hp*.5]){
          const power=scenarioPower(s,hp,'shelling',formation,null,adjust);
          if(!finite(power)||!shots(data,s,'shelling',Math.floor(power*row.multiplier)))return null;
        }
      }
      return append(t,data,damage);
    }
    if(own){
      for(let state=0;state<7;state++){
        const rows=p.ownDay?p.ownDay[i]?.[states[state]??null]:p.ownSpotting?.[i];
        if(!cache.has(rows))cache.set(rows,day(rows));
        if(cache.get(rows)===null)return null;
        header[17+7*i+state]=cache.get(rows);
      }
      continue;
    }
    const attacks=plan.carrierSlots[i];
    if(attacks?.length){
      let mask=0;
      for(const slot of attacks){
        if(!integer(slot.i,0,5))return null;
        if(slot.count!==0)mask|=1<<slot.i;
      }
      header[5+i]=mask||64;
    }
    if(!p.enemyDay||enemy.enemyCapability(s.id)!==true)continue;
    // The enemy CI check only reads live/depleted bits, not counts. Compile
    // only relevant subsets of this hull's slots; share identical recipes.
    let active=0;
    for(const [slot,type] of enemy.loadout(s.id).types.entries())if([6,7,8,10,11,56,57,58].includes(type)){
      if(slot>=6)return null;
      active|=1<<slot;
    }
    for(const state of [5,6]){
      const variants=[];
      for(let mask=0;mask<64;mask++){
        if(mask&~active){variants.push(variants[mask&active]);continue;}
        const remaining=new Map();
        for(let k=0;k<6;k++)if(mask&(1<<k))remaining.set(i+':'+k,0);
        const rows=enemy.modes(s.id,i,remaining,states[state]),key=JSON.stringify(rows);
        if(!cache.has(key))cache.set(key,day(rows));
        if(cache.get(key)===null)return null;
        variants.push(cache.get(key));
      }
      if(variants.some(Boolean))header[59+2*i+state-5]=append(t,variants);
    }
  }
  if(p.special){
    const spec=p.special,night=p.includeNight&&spec.phase==='day-night';
    if(!spec.available||spec.formation!==p.ownFormation||!['day','day-night'].includes(spec.phase)||
      !fraction(spec.rate)||!Array.isArray(spec.hpLimits)||!Array.isArray(spec.attacks)||
      !integer(spec.attacks.length,1,3)||allies[0].carrier)return null;
    const data=[...threshold(spec.rate),Number(!!night),spec.attacks.length,...Array(6).fill(0)];
    for(const row of spec.hpLimits){
      if(!Array.isArray(row)||row.length!==2||!integer(row[0],0,allies.length-1)||!fraction(row[1]))return null;
      const [i,f]=row;
      data[4+i]=Math.max(data[4+i],Math.floor(allies[i].hp*f)+1);
    }
    for(const a of spec.attacks){
      if(!integer(a?.index,0,allies.length-1)||!integer(a.hits,1,3)||allies[a.index].carrier)return null;
      data[4+a.index]=Math.max(1,data[4+a.index]);
      data.push(a.index,a.hits);
      for(const phase of night?['shelling','night']:['shelling']){
        const power=phase==='night'?a.nightPower:a.power;
        if(!integer(power,0,65535)||!shots(data,allies[a.index],phase,power===0?null:power,true))return null;
      }
    }
    header[1]=append(t,data,damage);
  }
  if(p.includeNight){
    const contact=p.practiceNightContact,air=contact?.states??[];
    if(!Array.isArray(air)||air.length>16||contact&&!air.length)return null;
    const night=[air.length,0,0,0,0,...Array(18).fill(0)];
    for(const state of air){
      const mask=Number(canContact('own',state))|Number(canContact('enemy',state))<<1;
      if(!mask)return null;
      night.push(mask);
    }
    for(const side of [0,1]){
      const fleet=side?foes:allies,formation=side?p.enemyFormation:p.ownFormation;
      const candidates=contact?.[side?'enemy':'own']?.candidates??[];
      if(!Array.isArray(candidates)||candidates.length>36)return null;
      const bonuses=contactBonuses(candidates);
      night[1+side]=candidates.length;night[3+side]=bonuses.length;
      for(const row of candidates){
        if(!fraction(row?.rate)||![5,7,9].includes(row.bonus)||
          row.shipIndex!=null&&!integer(row.shipIndex,0,fleet.length-1))return null;
        night.push(row.shipIndex==null?18:side*6+row.shipIndex,...threshold(row.rate),bonuses.indexOf(row.bonus));
      }
      for(const s of fleet){
        const rates=nightTests(s);
        if(!rates)return null;
        const data=[rates.length];
        for(let mode=0;mode<=rates.length;mode++){
          data.push(...threshold(rates[mode]??0));
          const count=data.length;data.push(0);
          for(const bonus of bonuses)for(const hp of [s.hp,s.hp*.5]){
            // The final row is unconditional. One extra draw after a successful
            // surface CI is the variable 1/2-hit test, not another mode roll.
            let draws=0;
            const value=scenarioPower(s,hp,'night',formation,()=>draws++===mode&&mode<rates.length?-1:1,0,bonus);
            if(value!==0&&(!integer(value?.power,0,65535)||!integer(value.hits,1,3)))return null;
            data[count]=value===0?0:mode<rates.length&&draws===mode+2?4:value.hits;
            if(!shots(data,s,'night',value===0?null:value.power))return null;
          }
        }
        night[5+6*side+s.index]=append(t,data,damage);
      }
    }
    header[4]=append(t,night);
  }
  if(dynamic){
    header[0]=require('./dynamic.cjs').compileDynamic(t,p,o,plan,damage);
    if(!header[0])return null;
  }
  return append(t,header);
}
module.exports={compileModes};
