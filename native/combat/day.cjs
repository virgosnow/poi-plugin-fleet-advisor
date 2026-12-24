'use strict';
const battle=require('../../src/domain/combat/combat_battle');
const {writeRates}=require('./morale_tables.cjs');
const {referenceHit,fallbackHit}=require('../../src/domain/combat/combat_hit');
const {salvoPower}=require('../../src/domain/combat/special_attacks');
const planes=require('../../src/domain/combat/enemy_land_air');
const enemy=require('../../src/domain/combat/enemy_air_combat');
const {compileLaunch}=require('./launch.cjs');

const states=[undefined,null,'supremacy','superiority','parity','disadvantage','loss'];
const modes=['','doubleAttack','mainMain','mainAp','mainRadar','mainSecondary','FBA','BBA','BA'];
const integer=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
const finite=n=>Number.isFinite(n)&&n>=0;
const limit=p=>Math.ceil(p*2**32);
function threshold(p){
  const n=limit(p);
  return [n>>>0,Number(n===2**32)];
}
// Version 4 appends independent phase tables to the version 3 directory.
// Keep the old wire format for ordinary fleets, including smoke-only refits.
function jointBattle(p){
  return !!(p.ownJet||p.landBase||p.practiceNightContact||p.fleetAirDefense||p.foes.some(s=>s.installation||s.submarine||s.carrier)||
    p.allies.some(s=>s.carrier&&p.includeNight)||p.kind!=='battle');
}
function capitalBattle(p){
  return ['battle','asw','nightBattle'].includes(p.kind)&&!!(p.ownJet||p.special||p.ownDay||p.enemyDay||p.ownSpotting||
    p.landBase||p.practiceNightContact||p.fleetAirDefense||p.foes.some(s=>s.installation||s.carrier||s.battleship)||
    p.allies.some(s=>s.stype!==2||s.carrier||s.battleship||s.hasAircraft));
}
// Missing loss bounds can leave a partial reading with fully resolved
// midpoint launches. Require the actual reference counts and powers; never
// replace an unknown aircraft slot with an empty deck or a range endpoint.
function resolvedAir(reading){
  if(reading?.status==='known')return true;
  return reading?.status==='partial'&&!reading.unresolvedAttack&&Array.isArray(reading.attacks)&&
    reading.attacks.length>0&&reading.attacks.every(s=>integer(s?.referencePlanes,0,256)&&
      Array.isArray(s.referencePowers)&&integer(s.referencePowers.length,1,2)&&
      s.referencePowers.every(power=>integer(power,0,65535)));
}
// A submarine tender in a surface fleet uses the ordinary gun/night rows.
// Other ships may launch jets, but never infer an empty tender slot from a
// missing air reading. Keep the existing submarine escort path independent.
function supportsTender(p,s,i){
  if(s.stype!==20)return false;
  if(p.allies.some(a=>a.submarine))return p.area==='6-1';
  const air=p.ownAir?.[i],jet=p.ownJet?.[i];
  return p.kind==='battle'&&!p.combined&&!p.landBase&&!p.special&&!p.practiceNightContact&&
    !p.foes.some(a=>a.submarine||a.installation)&&s.status==='known'&&!s.battleship&&
    s.asw?.status==='known'&&s.asw.opening===false&&s.asw.normal===false&&
    !s.aswCapable&&!s.nightAswCapable&&s.openingTorpedo===false&&
    air?.status==='known'&&!air.unresolvedAttack&&Array.isArray(air.attacks)&&!air.attacks.length&&
    (!p.ownJet||Array.isArray(jet?.attacks)&&!jet.attacks.length&&!jet.unresolvedAttack&&
      (jet.status===undefined||jet.status==='known'));
}
function eligible(p){
  const night=p.kind==='nightBattle',mixed=p.foes.some(s=>s.submarine),ground=p.foes.some(s=>s.installation);
  if(p.foes.some((s,i)=>s.grounded||p.enemyAir?.[i]?.unresolvedAttack)||
    p.allies.some((s,i)=>![1,2,3,4,5,6,7,8,9,10,11,13,14,16,17,18,21,22].includes(s.stype)&&
      !supportsTender(p,s,i)||
      s.carrier!==[7,11,18].includes(s.stype)||s.grounded&&!s.carrier||
      s.carrier&&(night||p.includeNight)&&typeof s.nightCarrier!=='boolean'||
      !night&&(s.carrier||s.hasAircraft)&&!resolvedAir(p.ownAir?.[i])))return false;
  // prepareBattle excludes installations. Mixed fleets instead decide the
  // flagship phase and each participant's target class from live HP on device.
  if(p.special&&ground)return false;
  if(ground&&mixed)return false;
  // compileBase owns the slot restrictions for pre-fleet air control.
  if(p.landBase&&night)return false;
  if(night&&(p.ownDay||p.enemyDay||p.ownSpotting||p.fleetAirDefense))return false;
  if(p.ownDay&&(!Array.isArray(p.ownDay)||p.ownDay.length!==p.allies.length))return false;
  if(p.ownSpotting&&(!Array.isArray(p.ownSpotting)||p.ownSpotting.length!==p.allies.length))return false;
  return true;
}
function airState(p){
  if(!p.enemyDay)return 0;
  const {slots,ownAir}=p.enemyDay;
  if(p.kind!=='battle'||!Array.isArray(slots)||!finite(ownAir)||slots.some(s=>!s||!integer(s.shipIndex,0,p.foes.length-1)||
    !finite(s.count)||!finite(s.aa)))return -1;
  const state=planes.stateFor(ownAir,planes.power(slots,false));
  return states.indexOf(state==='none'?null:state);
}

// Fighters consume their own two rolls before the attack slots. Only the
// live/depleted distinction affects enemy mode selection in this node.
function fighterRows(t,p,state){
  const rows=[];
  if(state>=5)for(const slot of p.enemyDay.slots){
    if(![6,56].includes(slot.type)||!slot.count||!enemy.loadout(p.foes[slot.shipIndex].id)?.carrierCiConfirmed)continue;
    if(!integer(slot.slotIndex,0,5)||!integer(slot.count,1,256))return null;
    rows.push(slot.shipIndex,slot.slotIndex,slot.count);
  }
  if(rows.length>108)return null;
  const ptr=t.length;t.push(rows.length/3,...rows);return ptr;
}

// Each explicit shot stores hit, critical and damage pointer for every target.
// Spotting and salvos use the explicit-power accuracy path, not ordinary guns.
function compileDay(t,p,o,plan,damage,reuse){
  if(!eligible(p)||plan.air.hasEnemy&&!p.fleetAirDefense&&p.kind!=='nightBattle')return null;
  const state=airState(p);
  if(state<0)return null;
  const joint=jointBattle(p),openingNight=p.kind==='nightBattle';
  const dynamic=t[1]===5&&!!(p.landBase||p.ownJet);
  const air=dynamic?require('./dynamic.cjs').compileDynamic(t,p,o,plan,damage):0;
  if(dynamic&&!air)return null;
  const launch=dynamic?t[air+1]:openingNight?t.length:compileLaunch(t,p,o,plan,damage);
  if(openingNight)t.push(0,2);
  if(!launch)return null;
  const header=[launch,Number(plan.secondRound),state,0,Number(!!o.specialUsed),...Array(12).fill(0)];
  const {allies,foes}=p,engagement=o.engagement??1;
  if(joint){
    header.push(...Array(17).fill(0));
    if(t[1]===5)header.push(dynamic?t[air+2]:0);
    if(dynamic){
      header[2]=7;header[17]=t[air+3];header[20]=t[air];
      header[21]=t.length;t.push(air,...Array(7*12).fill(0));
    }else if(!openingNight&&plan.air.hasEnemy){
      header[17]=require('./air.cjs').compileAir(t,p,o,plan,damage,states[state]||undefined);
      if(!header[17])return null;
    }else if(p.fleetAirDefense)return null;
    if(p.practiceNightContact||(p.includeNight||openingNight)&&allies.some(s=>s.carrier)){
      header[18]=require('./night.cjs').compileNight(t,p,o,plan,damage);
      if(!header[18])return null;
    }
    if(foes.some(s=>s.installation)){
      header[19]=require('./ground.cjs').compileGround(t,p,o,plan,damage);
      if(!header[19])return null;
    }
    if(p.landBase&&!dynamic){
      header[20]=require('./base.cjs').compileBase(t,p,o,plan,damage);
      if(!header[20])return null;
    }
    if(!dynamic)header[21]=fighterRows(t,p,state);
    if(!header[21])return null;
    for(const [i,s] of foes.entries())if(s.carrier&&!openingNight){
      const slots=plan.carrierSlots[i];
      if(!slots?.length||!header[17])return null;
      let mask=0;
      for(const slot of slots){
        if(!integer(slot.i,0,5))return null;
        if(slot.count!==0)mask|=1<<slot.i;
      }
      header[22+i]=mask||64;
    }
  }
  function shot(data,id,power,phase='shelling'){
    if(!integer(power,0,65535))return false;
    const own=id<6,targets=own?foes:allies;
    const bonus=own&&phase==='shelling'?plan.proficiency[id]:null;
    for(const [i,target] of targets.entries()){
      const fallback=fallbackHit(own?allies[id]:foes[id-6],phase,o.smokeLevel);
      const rateAt=condition=>own?fallback:referenceHit(foes[id-6],target,{phase,special:true,attackerFormation:p.enemyFormation,
        defenderFormation:p.ownFormation,fuel:o.fuelByShip?.[i]??o.fuel??1,condition,attackPower:power,smokeLevel:o.smokeLevel})??fallback;
      if(!writeRates(data,data.length,damage,own?id:i,phase,rateAt,bonus?.rateBonus))return false;
      const ammo=own?o.ammoByShip?.[id]??o.ammo??1:1;
      data.push(damage(target,power,ammo,false,0,bonus?.damageBonus));
    }
    return true;
  }
  for(const [base,actors] of [[0,allies],[6,foes]])for(const [i,s] of actors.entries()){
    const cache=new Map();
    function writeModes(rows){
      if(rows==null)return 0;
      if(!Array.isArray(rows)||rows.length>12)return null;
      if(!rows.length)return 0;
      const key=JSON.stringify(rows.map(r=>[r?.id,r?.hits,r?.multiplier,r?.chance]));
      if(cache.has(key))return cache.get(key);
      const data=[rows.length];
      for(const row of rows){
        const code=modes.indexOf(row?.id);
        if(code<=0||!integer(row.hits,1,3)||!finite(row.chance)||row.chance>1||!finite(row.multiplier))return null;
        data.push(...threshold(row.chance),code,row.hits);
        for(const hp of [s.hp,s.hp*.5]){
          const power=battle.scenarioPower(s,hp,'shelling',base?p.enemyFormation:p.ownFormation,null,0,0,engagement);
          if(!finite(power)||!shot(data,base+i,Math.floor(power*row.multiplier)))return null;
        }
      }
      const at=t.length;damage.morale?.place(data,at);
      t.push(...data);cache.set(key,at);return at;
    }
    const possible=dynamic?new Set(t.slice(air+7,air+8+t[air+5])):[state];
    for(const level of possible){
      const directory=dynamic?header[21]+1+level*12:0;
      if(base&&level>=5&&(dynamic||joint&&header[17])){
        const variants=[];
        const observed=plan.air.list.reduce((mask,row)=>row.side==='enemy'&&row.i===i?mask|(1<<row.p.slot):mask,0);
        const active=dynamic?(p.landBase?.enemySlots||[]).reduce((mask,row)=>
          row.shipIndex===i?mask|(1<<row.slotIndex):mask,observed):observed;
        for(let mask=0;mask<64;mask++){
          if(mask&~active){variants.push(variants[mask&active]);continue;}
          const lookup=()=>{
            const remaining=new Map();
            for(let k=0;k<6;k++)if(mask&(1<<k))remaining.set(i+':'+k,0);
            return enemy.modes(s.id,i,remaining,states[level])||[];
          };
          const ptr=writeModes(reuse?reuse.actor('enemy:'+s.id+':'+level+':'+mask,lookup):lookup());
          if(ptr===null)return null;
          variants.push(ptr);
        }
        if(variants.some(Boolean)){
          if(dynamic)t[directory+base+i]=t.length;else header[28+i]=t.length;
          t.push(...variants);
        }
      }else{
        const rows=base?(level>1?enemy.modes(s.id,i,new Map(),states[level]):null):
          p.ownDay?p.ownDay[i]?.[states[level]??null]:p.ownSpotting?.[i];
        const ptr=writeModes(rows);if(ptr===null)return null;
        if(dynamic)t[directory+base+i]=ptr;else header[5+base+i]=ptr;
      }
    }
  }
  const spec=p.special;
  if(spec){
    if(!spec.available||spec.formation!==p.ownFormation||!['day','day-night'].includes(spec.phase)||
      !finite(spec.rate)||spec.rate>1||!Array.isArray(spec.hpLimits)||!Array.isArray(spec.attacks)||
      !integer(spec.attacks.length,1,3)||allies[0].carrier)return null;
    // Night contact still rolls before the turn. A salvo supplies explicit
    // nightPower, bypassing ordinary contact bonuses and carrier/CI rolls.
    const night=spec.phase==='day-night'&&(openingNight||p.includeNight);
    const data=[...threshold(spec.rate),Number(!!night),spec.attacks.length,...Array(6).fill(0)];
    for(const entry of spec.hpLimits){
      if(!Array.isArray(entry)||entry.length!==2)return null;
      const [i,fraction]=entry;
      if(!integer(i,0,allies.length-1)||!finite(fraction)||fraction>1)return null;
      data[4+i]=Math.max(data[4+i],Math.floor(allies[i].hp*fraction)+1);
    }
    for(const a of spec.attacks){
      if(!a||!integer(a.index,0,allies.length-1)||!integer(a.hits,1,3)||allies[a.index].carrier)return null;
      data[4+a.index]=Math.max(1,data[4+a.index]);
      data.push(a.index,a.hits);
      const power=engagement!==1&&finite(a.dayBase)?salvoPower(a.dayBase,a.dayFit,a.multiplier,engagement):a.power;
      // Explicit numeric zero means select a target but skip the attack.
      for(const phase of night?['shelling','night']:['shelling']){
        const value=phase==='night'?a.nightPower:power;
        if(value===0)data.push(...Array(3*foes.length).fill(0));
        else if(!shot(data,a.index,value,phase))return null;
      }
    }
    header[3]=t.length;damage.morale?.place(data,t.length);t.push(...data);
  }
  const offset=t.length;t.push(...header);
  return t.length<=4194304-524288?offset:null;
}
module.exports={jointBattle,capitalBattle,compileDay,states,modes};
