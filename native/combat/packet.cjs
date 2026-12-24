'use strict';
// FAC1 describes one prepared node, a fixed set of route modifiers and a
// vector of independent seeds. No inventory, account data or JS pointers.
const {capitalBattle,compileDay,jointBattle}=require('./day.cjs');
const {specialAmmoCost}=require('../../src/domain/combat/special_attacks');
const battle=require('../../src/domain/combat/combat_battle');
const hit=require('../../src/domain/combat/combat_hit');
const {writeRates}=require('./morale_tables.cjs');
const {surfaceBuilder}=require('./surface_builder.cjs');
const {forTarget}=require('../../src/domain/combat/land_base_target_modifiers');
const {mapBonus}=require('../../src/domain/combat/asw_combat');
const {supportsSubmarines}=require('./submarine.cjs');
const MAGIC=0x46414331,SUMMARY_MAGIC=0x46415331,VERSION=1,STRIDE=40,UNIT=2**32;
// One uint32 summary counter holds up to 64 samples of damage per enemy.
const MAX_ENEMY_HP=0x03ffffff;
const ACTIONS=8+12*5,TABLES=ACTIONS+4*12*3*6*4;
const stages=['openingAsw','openingTorpedo','shelling','torpedo'];
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const fraction=n=>Number.isFinite(n)&&n>=0&&n<=1;
const cutoff=p=>Math.ceil(p*UNIT);
// Version 2 adds two surface night variants, per-actor mode controls and
// a node kind/air pointer. Unextended inputs still use the original wire format.
const ADVANCED=5,COMBINED=6,JOINT=4,DAY=3,EXTENDED=2,NIGHT=ACTIONS+6*12*3*6*4,CONTROL=NIGHT+12*3;
const airRounds=p=>p.kind==='aerialRaid'?1:p.kind==='aerialCombat'?2:0;
function advanced(p){
  const base=p.landBase;
  if(!p?.foes||!p.allies)return false;
  // An installation in an air-only encounter does not imply ground combat.
  if(airRounds(p))return !!base;
  return !!(p.ownJet||p.foes.some(s=>s.installation)&&(p.includeNight||p.kind==='nightBattle'||base||p.allies.some(s=>s.stype!==2))||
    base&&(p.fleetAirDefense||base.routeCounts===true||base.enemySlots?.length||Array.isArray(base.waves)&&base.waves.some(w=>w?.rid!==base.waves[0]?.rid||Array.isArray(w?.slots)&&w.slots.some(s=>s?.type!==47))||
      p.foes.some(s=>s.submarine||forTarget(s.id,s.installation))||p.kind==='asw'||p.ownAir?.some(r=>r?.attacks?.length)));
}
const detailWidth=version=>version===COMBINED?53:version===ADVANCED?88:STRIDE;
const strideFor=p=>p.combined&&p.landBase?101:detailWidth(p.combined?COMBINED:advanced(p)?ADVANCED:VERSION);
function supports(p,o){
  if(!p||!['estimated','partial'].includes(p.status)||p.blockingReasonCodes?.length||
    p.hitModel!=='route'||p.combined||o.landBaseState||
    !integer(o.smokeLevel??0,0,3)||o.trace||o.plan||!integer(p.allies?.length,1,6)||!integer(p.foes?.length,1,6))return false;
  const air=airRounds(p),day=capitalBattle(p);
  if(!day&&(p.ownJet||p.special||p.enemyDay||p.ownDay||p.ownSpotting||p.landBase&&!air||p.practiceNightContact))return false;
  if(p.practiceNightContact&&(!p.practiceNightContact.states?.length||!p.includeNight&&p.kind!=='nightBattle'))return false;
  if(air?p.includeNight||!p.fleetAirDefense:(!day&&p.fleetAirDefense)||!['asw','battle','nightBattle'].includes(p.kind))return false;
  const n=p.allies.length;
  for(const [list,test] of [[o.ammoByShip,fraction],[o.fuelByShip,fraction],
    [o.conditions,v=>integer(v,0,100)],[o.initialHp,(v,i)=>integer(v,0,p.allies[i].hp)]]){
    if(list!=null&&(!Array.isArray(list)||list.length!==n||!Array.from(list).every(test)))return false;
  }
  if(!fraction(o.ammo??1)||!fraction(o.fuel??1)||![.6,.8,1,1.2].includes(o.engagement??1))return false;
  // In an enemy-only raid the JS projection can omit the attackers' armor.
  // compileAir still verifies all launches; bases can hit back and need armor.
  const armorKnown=s=>Number.isFinite(s.armor)&&s.armor>=0&&s.armor<=512;
  const valid=(s,i)=>s.index===i&&(!s.installation||(day||air)&&s.side==='enemy')&&(day||!s.grounded&&(air||!s.carrier&&!s.battleship))&&
    integer(s.hp,1,s.side==='enemy'?MAX_ENEMY_HP:512)&&(armorKnown(s)||
      p.kind==='aerialRaid'&&!p.landBase&&s.side==='enemy'&&s.installation&&s.armor===null&&s.fire===null&&s.torpedo===null);
  return supportsSubmarines(p)&&p.allies.every((s,i)=>valid(s,i)&&s.side==='own'&&integer(s.initialHp,0,s.hp)&&
    (air||day||s.stype===2&&!s.hasAircraft&&(!s.asw?.mode||s.asw.mode==='depth')))&&
    p.foes.every((s,i)=>valid(s,i)&&s.side==='enemy'&&(!air||!s.submarine));
}

// Find the first 32-bit draw producing an armor roll >= k. Multiplication
// by fractional penetration-adjusted armor rounds in JS before Math.floor.
function boundary(armor,k){
  let u=Math.min(UNIT,cutoff(k/armor));
  while(u>0&&Math.floor(armor*((u-1)/UNIT))>=k)u--;
  while(u<UNIT&&Math.floor(armor*(u/UNIT))<k)u++;
  return u;
}
function damageTables(t,maxHp,cache,recipes){
  t[7]=t.length;
  // SCR1 replaces the triangular scratch rows (whose first word was 0).
  // Preserve the per-max-HP template identity for reuse accounting.
  const scratch=()=>Uint32Array.of(0x53435231);
  const append=values=>{for(const value of values)t.push(value);};
  append(cache?cache.scratch(maxHp,scratch):scratch());
  const known=new Map();
  return (defender,power,ammo,asw,penetration,bonus=0)=>{
    const armor=Math.max(asw?1:0,defender.armor-penetration);
    const critical=Math.floor(power*1.5*(1+bonus));
    // AR: no ammo multiplier and integer defense inputs. Its three fields
    // occupy at most 44 bits, so the numeric key is exact and collision-free.
    const direct=ammo===1&&integer(armor,0,512)&&integer(power,0,65535)&&integer(critical,0,196605);
    const key=direct?(armor*65536+power)*262144+critical:[armor,power,ammo,critical].join(':');
    const prior=known.get(key);
    if(prior!==undefined)return prior;
    const offset=t.length,rolls=Math.max(1,Math.ceil(armor));
    if(direct){
      t.push(0x41520000|armor,power,critical);
      known.set(key,offset);return offset;
    }
    const bounded=Number.isFinite(armor)&&armor>=0&&armor<=512&&fraction(ammo)&&
      Number.isFinite(power)&&power>=0&&power<=65535&&integer(critical,0,196605);
    const packed=bounded&&armor>0&&Number.isInteger(armor)&&Number.isInteger(power);
    if(recipes?.damage&&bounded){
      const words=packed?1+4*Math.ceil(armor/32):1+3*rolls;
      // A damage recipe costs nine words. Reserve the original range so
      // all pointers and later patches still use the same packet offsets.
      if(words>9){
        recipes.damage(offset,armor,power,ammo,critical,words);
        for(let i=0;i<words;i++)t.push(0);
        known.set(key,offset);return offset;
      }
    }
    const build=()=>{
      // With integral armor each successive roll adds 0.6 defense. After
      // the ammo penalty, damage can only stay level or fall by one. Keep
      // binary64 rounding in hitDamage, including at integral boundaries.
      if(packed){
        const row=[0x414d0000|armor];
        let last,priorCrit;
        for(let i=0;i<armor;i++){
          const rng=()=>(i+.5)/armor;
          const normal=battle.hitDamage(power,defender,rng,ammo,asw,penetration,1);
          const boosted=battle.hitDamage(critical,defender,rng,ammo,asw,penetration,1);
          if(!(i%32))row.push(normal,boosted,0,0);
          else{
            if(last-normal===1)row[row.length-2]|=1<<(i%32);
            else if(last!==normal)throw Error('Unexpected armor decrement');
            if(priorCrit-boosted===1)row[row.length-1]|=1<<(i%32);
            else if(priorCrit!==boosted)throw Error('Unexpected critical armor decrement');
          }
          last=normal;priorCrit=boosted;
        }
        return row;
      }
      const row=[rolls];
      for(let i=0;i<rolls;i++){
        const upper=i===rolls-1?UNIT:boundary(armor,i+1);
        // A one-HP target suppresses scratch but preserves the real raw damage.
        const raw=p=>battle.hitDamage(p,defender,()=>(upper-1)/UNIT,ammo,asw,penetration,1);
        row.push(upper-1,raw(power),raw(critical));
      }
      return row;
    };
    append(cache?cache.damage(key,build):build());
    known.set(key,offset);return offset;
  };
}
function accuracy(p,o,actor,target,phase,power,condition){
  const own=actor.side==='own';
  const fallback=o.smokeLevel?hit.fallbackHit(actor,phase,o.smokeLevel):.75;
  const opts={phase,smokeLevel:phase==='nightAsw'?0:o.smokeLevel,attackPower:power,attackerFormation:own?p.ownFormation:p.enemyFormation,
    defenderFormation:own?p.enemyFormation:p.ownFormation,condition};
  if(!own){
    const calculate=target.submarine?hit.enemyAswHit:hit.referenceHit;
    const rate=calculate(actor,target,{...opts,special:phase!=='shelling',fuel:o.fuelByShip?.[target.index]??o.fuel??1});
    if(rate===null&&(phase==='torpedo'||phase==='openingTorpedo'))return null;
    return rate??fallback;
  }
  return ((phase==='asw'||phase==='openingAsw'||phase==='nightAsw'?hit.friendlyAswHit:hit.friendlySurfaceHit)(actor,target,opts))??fallback;
}
// Night powers still come from scenarioPower. Record the activation threshold
// separately: selecting the victim precedes both mode and variable-hit rolls.
function nightControl(t,id,s){
  let mode=s.nightMode;
  if(s.side==='own'&&s.nightModes?.length){
    const raw=s.nightModes[0],fixed=s.nightFixed?.term;
    const rate=raw.coefficient&&Number.isFinite(fixed)&&fixed>=0?
      Math.min(1,(fixed+(s.index===0?15:0))/raw.coefficient):raw.coefficient?.4:s.doubleAttackRate??.7;
    mode={rate,hits:raw.hits};
  }
  if(!mode)return true;
  const hits=typeof mode.hits==='number'?mode.hits:0;
  if(!fraction(mode.rate)||!integer(hits,0,3)||mode.hits===0)return false;
  const k=NIGHT+id*3,threshold=cutoff(mode.rate);
  t[k]=threshold===UNIT?2:1;t[k+1]=threshold>>>0;t[k+2]=hits;
  return true;
}
function compile(prepared,options={},cache,context){
  function tables(t,hp){
    const damage=damageTables(t,hp,cache,context?.recipes);
    damage.recipes=context?.recipes;
    damage.conditions=options.conditions;
    damage.morale=context?.morale;
    damage.baseTemplates=context?.baseTemplates;
    damage.morale?.place(t,0);
    return damage;
  }
  if(prepared?.combined){
    if(prepared.kind!=='battle'||prepared.hitModel!=='route'||!prepared.enemyEscort?.length||
      !Array.isArray(prepared.foes)||!Array.isArray(prepared.allies)||!Array.isArray(prepared.enemyMain)||
      prepared.mainCount!==prepared.enemyMain.length||prepared.mainCount+prepared.enemyEscort.length!==prepared.foes.length||
      prepared.blockingReasonCodes?.length||options.trace||options.plan||options.landBaseState)return null;
    return require('./combined.cjs').compileCombined(prepared,options,battle.scenarioPlan(prepared),tables);
  }
  if(!supports(prepared,options))return null;
  const plan=battle.scenarioPlan(prepared),air=airRounds(prepared),day=capitalBattle(prepared);
  if(!air&&!day&&(plan.air.list.length||plan.secondRound))return null;
  const {allies,foes}=prepared,nightOnly=prepared.kind==='nightBattle';
  const night=nightOnly||prepared.includeNight;
  const joint=day&&jointBattle(prepared)||!!(air&&prepared.landBase),nightTable=joint&&night&&(prepared.practiceNightContact||allies.some(s=>s.carrier));
  const extended=day||air||night||foes.some(s=>!!s.submarine!==!!foes[0].submarine);
  const t=new Array(extended?CONTROL+2:TABLES).fill(0);
  t[0]=MAGIC;t[1]=joint&&advanced(prepared)?ADVANCED:joint?JOINT:day?DAY:extended?EXTENDED:VERSION;t[4]=allies.length;t[5]=foes.length;
  if(extended)t[CONTROL]=air?2+air:nightOnly?1:night?2:0;
  // In enemy-only air rounds only friendly ships can suffer scratch damage.
  const damage=tables(t,Math.max(...(air&&!prepared.landBase?allies:allies.concat(foes)).map(s=>s.hp)));
  for(const [base,actors,order,targets] of [[0,allies,plan.own,foes],[6,foes,plan.main,allies]]){
    const own=base===0;
    for(const [i,s] of actors.entries()){
      const id=base+i,k=8+id*5;
      t[k]=s.hp;t[k+1]=own?(options.initialHp?.[i]??s.initialHp):s.hp;
      t[k+2]=Number((options.conditions?.[i]??s.condition??49)<=19)|(options.conditions?2:0);
      if(extended)t[k+2]|=(s.submarine?4:0)|(s.aswCapable?8:0)|(s.nightAswCapable?16:0);
      if(day&&s.carrier)t[k+2]|=32|(s.stype===18||s.armoredCarrier?64:0)|(s.grounded?128:0);
      if(joint)t[k+2]|=(s.installation?256:0)|(s.nightCarrierMode==='surface'?512:0);
      t[k+3]=base+order[i].i;t[k+4]=order[i].range;
      if(air)continue;
      if(night&&!nightTable&&!nightControl(t,id,s))return null;
      // Power is target independent once the attack phase has been resolved.
      // Keep JS type (numeric zero vs scratch-only object) across cache hits.
      const powers=[],formation=own?prepared.ownFormation:prepared.enemyFormation;
      const powerFor=(phase,stage,tier,hp,asw)=>{
        const key=(stage*2+Number(asw))*3+tier;
        if(powers[key]!==undefined)return powers[key];
        const compute=()=>battle.scenarioPower(s,hp,phase,formation,()=>stage===5?0:1,0,0,options.engagement??1);
        // For a route, serializing the actor for each scalar shot costs more
        // than the formula. Keep the local result across all targets instead.
        if(cache&&!context&&(phase==='torpedo'||phase==='openingTorpedo'||phase==='shelling')){
          const deps=[key,formation,options.engagement??1,s.side,s.hp,s.submarine,s.carrier,s.armedCarrier,
            s.carrierRaw,s.fire,s.dayFit,s.torpedo,s.torpedoRaw,s.intrinsicTorpedo,s.openingTorpedo];
          return powers[key]=cache.actor('power:'+JSON.stringify(deps),compute);
        }
        return powers[key]=compute();
      };
      for(let stage=nightOnly?4:0;stage<(night?6:4);stage++){
        const nightTurn=stage>=4;
        const surface=stage>0&&!nightTurn&&context?.recipes?.surface&&
          surfaceBuilder(t,prepared,options,context,s,stage);
        for(const [j,target] of targets.entries()){
          const asw=!!target.submarine;
          if(target.installation||nightTable&&nightTurn&&!asw)continue;
          if(stage===0&&(!own||!asw)||asw&&(stage===1||stage===3||stage===2&&!s.aswCapable||nightTurn&&!s.nightAswCapable))continue;
          if(stage===5&&(asw||!t[NIGHT+id*3]))continue;
          const phase=nightTurn?(asw?'nightAsw':'night'):asw&&stage===2?'asw':stages[stage];
          const penetration=asw?s.asw?.penetration??0:0;
          if(!Number.isFinite(penetration)||penetration<0)return null;
          const first=ACTIONS+(stage*12+id)*3*24+j*4;
          if(surface&&!asw&&surface(target,first))continue;
          for(const [tier,hp] of [s.hp,s.hp*.5,s.hp*.25].entries()){
            if(stage===3&&tier!==0||nightTurn&&tier===2)continue;
            const value=powerFor(phase,stage,tier,hp,asw);
            let power=value?.power??value;
            if(!Number.isFinite(power))return null;
            if(own&&asw&&typeof value==='number')power=Math.floor(power*mapBonus(prepared.area,prepared.nodeId,s.stype));
            if(!integer(power,0,65535))return null;
            const slot=first+tier*24;
            // A scratch-only night hit is an object with power 0, not a skipped attack.
            if(typeof value==='number'&&!power){t[slot]=1;continue;}
            const bonus=own&&phase==='shelling'?plan.proficiency[i]:
              own&&phase==='asw'&&s.asw?.mode==='air'?{damageBonus:prepared.ownAir?.[i]?.aswCriticalDamage||0}:null;
            const aswMode=asw?(own?s.asw:s.enemyAsw)?.mode:undefined;
            const rateAt=condition=>accuracy(prepared,options,s,target,phase,power,condition);
            if(!writeRates(t,slot+1,damage,own?i:j,phase,rateAt,bonus?.rateBonus,aswMode))return null;
            t[slot]=2;
            t[slot+3]=damage(target,power,own?(options.ammoByShip?.[i]??options.ammo??1):1,asw,penetration,bonus?.damageBonus);
          }
        }
      }
    }
  }
  if(day){
    const offset=compileDay(t,prepared,options,plan,damage,cache);
    if(!offset)return null;
    t[CONTROL+1]=offset;
  }else if(air&&prepared.landBase){
    const dynamic=require('./dynamic.cjs').compileDynamic(t,prepared,options,plan,damage);
    if(!dynamic)return null;
    const directory=t.length;t.push(dynamic,...Array(84).fill(0));
    const day=new Array(35).fill(0);
    day[0]=t[dynamic+1];day[2]=7;day[17]=t[dynamic+3];day[20]=t[dynamic];day[21]=directory;
    t[CONTROL+1]=t.length;t.push(...day);
  }else if(air){
    const offset=require('./air.cjs').compileAir(t,prepared,options,plan,damage);
    if(!offset)return null;
    t[CONTROL+1]=offset;
  }
  if(t.length>4194304-524288)return null;
  t[6]=t.length;
  return Uint32Array.from(t);
}
function packet(compiled,seeds,{summary=false}={}){
  if(!(seeds instanceof Uint32Array)||!integer(seeds.length,1,524288))throw RangeError('Invalid seed count');
  const data=new Uint32Array(compiled.length+seeds.length);
  data.set(compiled);data.set(seeds,compiled.length);data[2]=data.length;data[3]=seeds.length;
  if(summary)data[0]=SUMMARY_MAGIC;
  return data;
}
function decode(prepared,options,words,index){
  const start=index*strideFor(prepared),{allies,foes}=prepared;
  const read=(offset,n)=>Array.from(words.subarray(start+offset,start+offset+n));
  const ownHp=read(0,allies.length),enemyHp=read(6,Math.min(6,foes.length)),stopped=!!(words[start+31]&1);
  const damageByEnemy=read(18,Math.min(6,foes.length));
  if(foes.length>6){enemyHp.push(...read(40,foes.length-6));damageByEnemy.push(...read(46,foes.length-6));}
  const loss=(actors,hp)=>actors.reduce((sum,s,i)=>sum+(s.hp-hp[i])/s.hp,0)/actors.length;
  return {status:'estimated',ownHp,enemyHp,severe:!!words[start+30],...(stopped?{stopped:true}:{}),
    specialUsed:!!options.specialUsed||!!(words[start+31]&4),
    specialAmmoCost:words[start+31]&4?specialAmmoCost(prepared.special,allies.length,prepared.kind,!!(words[start+31]&2)):null,
    ...(!stopped&&options.conditions?{followupNight:!!(words[start+31]&2),mvpDamage:read(24,allies.length)}:{}),
    ...(prepared.combined?{enemyMainHp:enemyHp.slice(0,prepared.mainCount),enemyEscortHp:enemyHp.slice(prepared.mainCount),
      ...(!stopped?{nightTarget:[null,'main','escort'][words[start+52]]}:{})}:{}),
    damageByOwn:read(12,allies.length),damageByEnemy,
    ownLost:loss(allies,ownHp),enemyLost:loss(foes,enemyHp)};
}
// Land-base slot order is not slotId order. Keep these separate from the
// battle result so route callers can carry a fresh per-journey state.
function baseCounts(prepared,words,index,keys){
  const wave=prepared.landBase?.waves?.[0];
  if(!wave)return null;
  if(prepared.combined||advanced(prepared)){
    const counts={},start=index*strideFor(prepared)+(prepared.combined?53:40);
    const skip=prepared.landBase.routeCounts===true?require('./base.cjs').UNFLOWN:0;
    for(const [i,key] of (keys??baseKeys(prepared)).entries()){
      const n=words[start+i];
      if(!(n&skip))counts[key]=n;
    }
    return counts;
  }
  const flags=words[index*STRIDE+31];
  return Object.fromEntries(wave.slots.map((s,i)=>[
    [wave.rid,s.slotId,s.itemId].join(':'),(flags>>>(8+i*6))&63
  ]));
}
function baseKeys(p){
  return [...new Set(p.landBase.waves.flatMap(w=>w.slots.map(s=>[w.rid,s.slotId,s.itemId].join(':'))))];
}
module.exports={MAX_ENEMY_HP,baseKeys,advanced,detailWidth,strideFor,ADVANCED,COMBINED,baseCounts,MAGIC,SUMMARY_MAGIC,VERSION,EXTENDED,DAY,JOINT,CONTROL,STRIDE,stages,compile,packet,decode};
