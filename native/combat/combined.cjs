'use strict';
const {scenarioPower}=require('../../src/domain/combat/combat_battle');
const {MAX_ENEMY_HP}=require('./packet.cjs');
const {referenceHit,friendlyAswHit,fallbackHit}=require('../../src/domain/combat/combat_hit');
const {writeRates}=require('./morale_tables.cjs');
const {mapBonus}=require('../../src/domain/combat/asw_combat');

// FAC1 v6: 0..7 common, 8 main length, 9 night, 10..27 initial HP,
// 28..45 max HP, 46 second shelling, 47 track morale/MVP, 48 air slots
// or (if >72) directory offset in bits 0..23 and LBAS outputs in bit 31.
// Directory: dynamic, salvo, prior salvo, static launches, night, 12 attack
// masks, 6x7 own day modes, 12x2 enemy day mask tables (disadvantage/loss).
// Each actor has flags, range-order id, range, night roll kind/threshold/hits.
// Action rows are [hit,critical,damage pointer]; a zero pointer means no shot
// *after* selecting a target. Air slots follow, then scratch and damage tables.
const SHIPS=49,ACTIONS=SHIPS+18*6,AIR=ACTIONS+6*18*3*12*3;
const phases=['openingAsw','openingTorpedo','shelling','torpedo','night','night'];
const UNIT=2**32,cutoff=p=>Math.ceil(p*UNIT);
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const fraction=n=>Number.isFinite(n)&&n>=0&&n<=1;
function supports(p,o,plan){
  if(!p?.combined||p.kind!=='battle'||p.hitModel!=='route'||!['partial','estimated'].includes(p.status)||
    p.blockingReasonCodes?.length||o.plan||o.trace||o.landBaseState||p.practiceNightContact&&!p.includeNight||
    [p.ownDay,p.ownSpotting].some(rows=>rows!=null&&(!Array.isArray(rows)||rows.length!==p.allies.length))||
    p.ownDay?.some(row=>row!=null&&(typeof row!=='object'||Array.isArray(row)))||
    !integer(p.mainCount,1,6)||!integer(p.foes?.length-p.mainCount,1,6)||!integer(p.allies?.length,1,6)||
    !integer(plan?.air?.list?.length,0,72)||!integer(o.smokeLevel??0,0,3)||!fraction(o.ammo??1)||!fraction(o.fuel??1))return false;
  const n=p.allies.length;
  for(const [list,test] of [[o.ammoByShip,fraction],[o.fuelByShip,fraction],[o.conditions,v=>integer(v,0,100)],
    [o.initialHp,(v,i)=>integer(v,0,p.allies[i].hp)]]){
    if(list!=null&&(!Array.isArray(list)||list.length!==n||!Array.from(list).every(test)))return false;
  }
  const valid=(s,i)=>s.index===i&&!s.installation&&integer(s.hp,1,s.side==='enemy'?MAX_ENEMY_HP:512)&&Number.isFinite(s.armor)&&s.armor>=0&&s.armor<=512;
  return p.allies.every((s,i)=>valid(s,i)&&s.side==='own'&&!s.submarine&&integer(s.initialHp,0,s.hp))&&
    p.foes.every((s,i)=>valid(s,i)&&s.side==='enemy');
}
function nightControl(t,k,s){
  if(s.carrier&&!s.nightCarrier)return true;
  let mode=s.nightMode;
  if(s.side==='own'&&s.nightModes?.length){
    const raw=s.nightModes[0],fixed=s.nightFixed?.term;
    const rate=raw.coefficient&&Number.isFinite(fixed)&&fixed>=0?
      Math.min(1,(fixed+(s.index===0?15:0))/raw.coefficient):raw.coefficient?.4:s.doubleAttackRate??.7;
    mode={rate,hits:raw.hits};
  }
  if(!mode)return true;
  if(!fraction(mode.rate)||typeof mode.hits==='number'&&!integer(mode.hits,1,3))return false;
  const limit=cutoff(mode.rate);
  t[k+3]=limit===UNIT?2:1;t[k+4]=limit>>>0;t[k+5]=typeof mode.hits==='number'?mode.hits:0;
  return true;
}
function compileCombined(p,o,plan,damageTables){
  if(!supports(p,o,plan))return null;
  const {allies,foes,mainCount}=p;
  const dynamic=!!(p.landBase||p.ownJet||p.enemyDay||p.fleetAirDefense);
  const extended=dynamic||p.special||p.ownDay||p.ownSpotting?.some(Boolean)||p.practiceNightContact||
    p.includeNight&&allies.some(s=>s.carrier)||plan.carrierSlots.some(slots=>slots?.length&&slots.every(s=>s.count===0));
  const launches=dynamic?[]:plan.air.list;
  const t=new Array(AIR).fill(0);
  t[0]=0x46414331;t[1]=6;t[4]=allies.length;t[5]=foes.length;t[8]=mainCount;t[9]=+!!p.includeNight;
  t[46]=+!!plan.secondRound;t[47]=+!!o.conditions;t[48]=launches.length;
  const slots=[];
  for(const {side,i,p:plane,bonus} of launches){
    const own=side==='own',ref=plane.referencePowers;
    if(!integer(i,0,(own?allies.length:mainCount)-1)||![plane.powerMin,plane.powerMax].every(v=>integer(v,0,65535)))return null;
    const powers=Array.isArray(ref)&&ref.length&&ref.every(n=>Number.isFinite(n)&&n>=0)?ref:[plane.powerMin,plane.powerMax];
    if(!integer(powers.length,1,8)||!powers.every(v=>integer(v,0,65535)))return null;
    t.push((own?0:6)+i,powers.length);
    for(const power of powers){
      // Zero-power friendly aircraft skip even the target roll. Friendly
      // launches pass an object (not a scalar) to fire in runScenario.
      t.push(+(own&&power===0));
      slots.push({s:(own?allies:foes)[i],targets:own?foes:allies,power,bonus,k:t.length});
      for(let j=0;j<12*3;j++)t.push(0);
    }
  }
  const damage=damageTables(t,Math.max(...allies.concat(foes).map(s=>s.hp)));
  function shot(k,s,target,phase,power,bonus,data=t,explicit=false){
    const own=s.side==='own',asw=!!target.submarine&&!explicit;
    const smokeLevel=o.smokeLevel??0,penetration=asw?s.asw?.penetration??0:0;
    if(!Number.isFinite(penetration)||penetration<0||!integer(power,0,65535)||!fraction(bonus?.damageBonus??0))return false;
    function rateAt(condition){
      let rate;
      if(!own){
        rate=referenceHit(s,target,{phase,defenderFormation:p.ownFormation,attackerFormation:p.enemyFormation,
          condition,fuel:o.fuelByShip?.[target.index]??o.fuel??1,combined:true,attackPower:power,smokeLevel,special:explicit||phase!=='shelling'});
        if(rate===null&&(phase==='openingTorpedo'||phase==='torpedo'))return null;
      }else if(asw)rate=friendlyAswHit(s,target,{attackerFormation:p.ownFormation,defenderFormation:p.enemyFormation,
        condition,smokeLevel:phase==='nightAsw'?0:smokeLevel});
      return rate??(smokeLevel?fallbackHit(s,phase,smokeLevel):.75);
    }
    if(!writeRates(data,k,damage,own?s.index:target.index,phase,rateAt,bonus?.rateBonus))return false;
    data[k+2]=damage(target,power,own?(o.ammoByShip?.[s.index]??o.ammo??1):1,asw,penetration,bonus?.damageBonus);
    return t.length<=4194304-524288;
  }
  for(const {s,targets,power,bonus,k} of slots)if(power)for(const target of targets)
    if(!target.submarine&&!shot(k+3*target.index,s,target,'air',power,bonus))return null;
  for(const [base,actors,order,targets] of [[0,allies,plan.own,foes],[6,foes,plan.main.concat(plan.escort),allies]]){
    const own=base===0;
    for(const [i,s] of actors.entries()){
      const id=base+i,k=SHIPS+id*6;
      t[10+id]=own?(o.initialHp?.[i]??s.initialHp):s.hp;t[28+id]=s.hp;
      t[k]=Number((o.conditions?.[i]??s.condition??49)<=19)|(s.submarine?2:0)|(s.aswCapable?4:0)|
        (s.nightAswCapable?8:0)|(s.carrier?16:0)|(s.stype===18||s.armoredCarrier?32:0)|(s.grounded?64:0)|
        (extended&&own&&s.carrier&&(s.stype===18||s.nightCarrierMode==='surface')?128:0);
      t[k+1]=base+order[i].i;t[k+2]=order[i].range;
      if(!extended&&p.includeNight&&!nightControl(t,k,s))return null;
      for(let stage=0;stage<(p.includeNight?6:4);stage++){
        const night=stage>=4;
        if(stage===5&&!t[k+3]||stage===3&&!own&&i<mainCount)continue;
        for(const target of targets){
          const j=target.index,asw=!!target.submarine;
          if(extended&&night&&!asw||stage===0&&(!asw||j<mainCount)||asw&&(stage===1||stage===3||stage===5||
            stage===2&&!s.aswCapable||night&&!s.nightAswCapable))continue;
          const phase=asw&&stage!==0?(night?'nightAsw':'asw'):phases[stage];
          const adjust=phase==='shelling'?(own?5:i<mainCount?10:-5):stage===1||stage===3?10:0;
          for(const [tier,hp] of [s.hp,s.hp*.5,s.hp*.25].entries()){
            if(stage===3&&tier||night&&tier===2)continue;
            // Combined battles always use neutral engagement in runScenario.
            const value=scenarioPower(s,hp,phase,own?p.ownFormation:p.enemyFormation,()=>stage===5?0:1,adjust);
            let power=value?.power??value;
            if(asw&&typeof value==='number')power=Math.floor(power*mapBonus(p.area,p.nodeId,s.stype));
            if(typeof value==='number'&&!power)continue;
            const action=ACTIONS+(((stage*18+id)*3+tier)*12+j)*3;
            const bonus=own&&phase==='shelling'?plan.proficiency[i]:null;
            if(!shot(action,s,target,phase,power,bonus))return null;
          }
        }
      }
    }
  }
  if(extended){
    const h=require('./combined_modes.cjs').compileModes(t,p,o,plan,shot,damage,dynamic,launches.length);
    if(!h||t.length>4194304-524288)return null;
    t[48]=(h|(p.landBase?0x80000000:0))>>>0;
  }
  t[6]=t.length;
  return Uint32Array.from(t);
}
module.exports={compileCombined};
