'use strict';
const {isDeepStrictEqual}=require('node:util');
const {surfacePower,reconAttackMultiplier,airCombat,surfaceAttack,aswAttack}=require('../../src/domain/combat/land_base');
const {resolveWave,proportionalLoss,fixedLoss,power}=require('../../src/domain/combat/enemy_land_air');
const {forTarget}=require('../../src/domain/combat/land_base_target_modifiers');
const {chance,plane}=require('../../src/domain/combat/critical_reference');
const {baseBuilder}=require('./aviation_builder.cjs');
const MAX_DATA=4194304-524288;
const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const stat=v=>Number.isFinite(v)&&v>=0&&v<=65535;
const empty=a=>Array.isArray(a)&&!a.length;

function compileBase(t,p,o,plan,damage){
  if(t[1]===5)return compileWaves(t,p,o,plan,damage);
  const {allies,foes,landBase:base}=p;
  const waves=base?.waves,aa=base?.antiAir;
  if(p.kind!=='battle'||p.hitModel!=='route'||p.combined||p.includeNight||p.practiceNightContact||
    p.ownJet||p.special||p.fleetAirDefense||o.smokeLevel||o.landBaseState!=null||
    !empty(plan?.air?.list)||plan.air.hasEnemy||p.enemyDay&&!empty(p.enemyDay.slots)||
    !integer(allies?.length,1,6)||!integer(foes?.length,1,6)||
    allies.some((s,i)=>s.submarine||s.installation||p.ownAir?.[i]?.attacks?.length)||
    foes.some((s,i)=>s.submarine||s.installation||s.carrier||!stat(s.armor)||s.armor>512||
      forTarget(s.id,false)||p.enemyAir?.[i]?.attacks?.length||p.enemyAir?.[i]?.unresolvedAttack)||
    !empty(base?.enemySlots)||base.enemyAirPower!==0||aa?.status!=='known'||
    !Array.isArray(aa.profiles)||!integer(aa.profiles.length,1,6)||
    !Array.isArray(waves)||!integer(waves.length,1,2))return null;
  for(const profile of aa.profiles)if(profile?.combinedFactor!==1||!stat(profile.weighted)||!stat(profile.defense))return null;
  const wave=waves[0],slots=wave?.slots;
  if(!integer(wave?.rid,1,3)||!Array.isArray(slots)||!integer(slots.length,1,4)||
    wave.reconMultiplier!==1||(wave.reconAttackMultiplier??1)!==1||
    waves.length===2&&!isDeepStrictEqual(wave,waves[1]))return null;
  const ids=new Set(),items=new Set();
  for(const s of slots){
    if(s?.type!==47||!integer(s.slotId,1,4)||ids.has(s.slotId)||!Number.isSafeInteger(s.itemId)||s.itemId<1||
      items.has(s.itemId)||!integer(s.count,1,18)||s.maxCount!=null&&!integer(s.maxCount,s.count,18)||
      !stat(s.aa)||!stat(s.torpedo)||!integer(s.rank,0,7)||!integer(s.stars,0,10)||
      !Array.isArray(s.proficiency)||s.proficiency.length!==2||!stat(s.proficiency[0])||!stat(s.proficiency[1]))return null;
    ids.add(s.slotId);items.add(s.itemId);
  }
  // No opposing slots: resolveWave draws nothing, but distinguishes 0 vs 0
  // from supremacy. Both concentrated waves start with the same complement.
  const z=resolveWave(wave,new Map(),[],0);
  const data=[waves.length,wave.rid,slots.length,aa.profiles.length,z,0,0,0,0,0];
  const builder=damage.recipes?.aviation&&baseBuilder(t,damage,foes,[{wave}]);
  for(const [i,s] of slots.entries()){
    const n=s.count;
    data[5+i]=n;
    data.push(s.slotId,Math.ceil(chance('air',.75,plane(s.rank,.8).rateBonus)*2**32));
    // With z <= 1 and n <= 18 the first stage can only remove 0 or 1.
    for(const profile of aa.profiles)data.push(Math.min(n,proportionalLoss(n,profile)),
      Math.min(n-1,proportionalLoss(n-1,profile)),Math.min(n,fixedLoss(profile)));
    if(builder){builder.append(data,s);continue;}
    // [survivors-1][target][normal/critical]. surfacePower floors AFTER
    // the critical multiplier; the generic damage table would floor twice.
    for(let count=1;count<=n;count++){
      const powers=[surfacePower(s,count),surfacePower(s,count,1,false,{criticalHit:true})];
      for(const target of foes)for(const power of powers){
        if(!integer(power,1,65535))return null;
        const ptr=damage(target,power,1,false,0,0);
        if(!integer(ptr,1,t.length-1)||t.length>MAX_DATA)return null;
        data.push(ptr);
      }
    }
  }
  const offset=t.length;
  if(!offset||offset+data.length>MAX_DATA)return null;
  data[9]=data.length;
  if(builder)return builder.finish(data);
  t.push(...data);
  return offset;
}
// V5 stores counts in first-seen order, independent of slot numbers. Enemy
// slots retain their original indices even if a preceding jet raid sinks a ship.
function initialBaseCounts(p){
  const initial=new Map();
  for(const wave of p.landBase?.waves||[])for(const s of wave.slots){
    const key=`${wave.rid}:${s.slotId}:${s.itemId}`;
    if(!initial.has(key))initial.set(key,s.count);
  }
  return {baseCounts:[...initial.values()],enemyCounts:(p.landBase?.enemySlots||[]).map(s=>s.count)};
}
const scouts=new Set([9,10,41,49,59,94]);
const canAsw=s=>s.count>0&&aswAttack.has(s.type)&&s.asw>=7;
const cutoff=p=>Math.ceil(p*2**32);
// Route-only V5 counts carry bit 5 until a wave actually flies. A skipped
// departure and one with zero losses otherwise have identical output.
const UNFLOWN=32;
function validSlot(s,route){
  return integer(s?.slotId,1,4)&&Number.isSafeInteger(s.itemId)&&s.itemId>0&&
    (airCombat.has(s.type)||scouts.has(s.type)||s.type===25||s.type===26)&&
    integer(s.count,route?0:1,18)&&(s.maxCount==null||integer(s.maxCount,s.count,18))&&
    stat(s.aa)&&stat(s.asw??0)&&stat(s.torpedo??0)&&stat(s.fire??0)&&
    integer(s.rank,0,7)&&integer(s.stars,0,10)&&Array.isArray(s.proficiency)&&
    s.proficiency.length===2&&stat(s.proficiency[0])&&stat(s.proficiency[1]);
}
// Both the node table and its journey appendix use first-seen slot order.
// A concentrated pair owns one complement and one power curve.
function waveGroups(waves,route){
  if(!Array.isArray(waves)||!integer(waves.length,1,6))return null;
  const groups=[],rids=new Set(),items=new Set();
  for(const wave of waves){
    if(!integer(wave?.rid,1,3)||!Array.isArray(wave.slots)||!integer(wave.slots.length,1,4)||
      !stat(wave.reconMultiplier)||!stat(wave.reconAttackMultiplier??1))return null;
    if(rids.has(wave.rid)){
      const prev=groups.at(-1);
      if(prev.repeats!==1||!isDeepStrictEqual(wave,prev.wave))return null;
      prev.repeats++;continue;
    }
    const slots=new Set();
    for(const s of wave.slots){
      if(!validSlot(s,route)||items.has(s.itemId)||slots.has(s.slotId))return null;
      items.add(s.itemId);slots.add(s.slotId);
    }
    rids.add(wave.rid);groups.push({wave,repeats:1});
  }
  return groups;
}
// Unlike surfacePower, simulateWaves floors ASW power before applying the
// proficiency critical. Compute both in JS, never in single precision on device.
function aswPowers(s,count,recon){
  const factor=s.asw>=10?.85:.575;
  const raw=((s.asw+.66*Math.sqrt(s.stars))*Math.sqrt(1.8*count)+25)*factor;
  const normal=Math.floor(Math.min(170,raw)*recon*(s.type===47?1.8:1));
  return [normal,Math.floor(normal*1.5*(1+plane(s.rank).damageBonus))];
}
function strikePowers(s,n,recon,target,rule,combined){
  if(target.submarine)return aswPowers(s,n,recon);
  return (rule?[rule.low,rule.high]:[1]).flatMap(bossMultiplier=>[false,true].map(criticalHit=>
    surfacePower(s,n,recon,target.installation,{combined,bossMultiplier,criticalHit})));
}

// One finalist batch owns these curves. Keys are complete tuples of validated
// scalar inputs; no prepared objects, builders or frame addresses are retained.
function createBaseTemplates(){
  const rows=new Map();
  let hits=0;
  return {
    curve(inputs,build){
      const key=JSON.stringify(inputs),row=rows.get(key);
      if(row){hits++;return row;}
      const value=build();
      if(rows.size===256)rows.delete(rows.keys().next().value);
      rows.set(key,value);return value;
    },
    clear(){rows.clear();hits=0;},
    get stats(){return {entries:rows.size,hits};}
  };
}
// Air and interception curves have at most 4097 entries, each <= 4096.
// Strike powers stay JS numbers until the original range check below.
function appendCurve(data,templates,key,write){
  if(!templates)return write(data);
  const row=templates.curve(key,()=>{
    const values=[];write(values);return Uint16Array.from(values);
  });
  for(const value of row)data.push(value);
}
function compileWaves(t,p,o,plan,damage,dynamic=false){
  const {allies,foes,landBase:base}=p;
  const waves=base?.waves,aa=base?.antiAir,enemy=base?.enemySlots;
  if(!['battle','asw','aerialRaid','aerialCombat'].includes(p.kind)||p.hitModel!=='route'||
    o.landBaseState!=null||!Array.isArray(plan?.air?.list)||!dynamic&&(p.combined||p.fleetAirDefense||plan.air.hasEnemy)||
    !dynamic&&p.enemyDay&&(!Array.isArray(p.enemyDay.slots)||p.enemyDay.slots.some(s=>s?.recon!==true||s.type===6||s.type===56))||
    !integer(allies?.length,1,6)||!integer(foes?.length,1,p.combined?12:6)||
    allies.some(s=>s.submarine||s.installation)||foes.some((s,i)=>!stat(s.armor)||s.armor>512||
      !dynamic&&p.enemyAir?.[i]?.attacks?.length||p.enemyAir?.[i]?.unresolvedAttack)||
    !Array.isArray(enemy)||enemy.length>36||
    !stat(base.enemyAirPower)||!enemy.length&&base.enemyAirPower!==0)return null;
  // The route model explicitly reports unquantified special interception on
  // coastal batteries. simulateWaves skips AA in that case and on pure ASW.
  const special=aa?.status==='unknown'&&aa.reasonCode==='specialAntiAirUnknown';
  if(!special&&aa?.status!=='known')return null;
  const profiles=special?[]:aa.profiles??[];
  if(!Array.isArray(profiles)||profiles.length>(p.combined?12:6)||!profiles.length&&!special&&!foes.every(s=>s.submarine)||
    profiles.some((a,i)=>a?.combinedFactor!==(p.combined?(i<p.mainCount?.8:.48):1)||!stat(a.weighted)||!stat(a.defense)))return null;
  const positions=new Set();
  for(const s of enemy){
    if(!integer(s?.shipIndex,0,foes.length-1)||!integer(s.slotIndex,0,5)||!integer(s.count,0,256)||
      !stat(s.aa)||![6,7,8,11,45,56].includes(s.type)&&!scouts.has(s.type)||s.recon!==scouts.has(s.type))return null;
    const key=6*s.shipIndex+s.slotIndex;
    if(positions.has(key))return null;
    positions.add(key);
  }
  const maximum=power(enemy,true);
  if(maximum>4096)return null;
  const route=base.routeCounts===true,groups=waveGroups(waves,route);
  if(!groups)return null;
  const {baseCounts,enemyCounts}=initialBaseCounts(p);
  const rules=foes.map(s=>s.submarine?null:forTarget(s.id,s.installation));
  const data=[waves.length,baseCounts.length,enemy.length,profiles.length,Number(!!p.ownJet),0,
    ...baseCounts.map(n=>route?n|UNFLOWN:n),...Array(12-baseCounts.length).fill(0),...enemyCounts,...Array(36-enemy.length).fill(0),
    maximum,...rules.map(r=>r?cutoff(r.lowChance):0)];
  const templates=damage?.baseTemplates;
  const builder=!p.combined&&damage.recipes?.aviation&&baseBuilder(t,damage,foes,groups,rules);
  for(const s of enemy){
    data.push(s.shipIndex,s.slotIndex,Number(s.recon));
    appendCurve(data,templates,['enemy',s.aa,s.count],row=>{
      for(let count=0;count<=s.count;count++)row.push(power([{...s,count}],true));
    });
  }
  for(const a of profiles){
    appendCurve(data,templates,['aa',a.weighted,a.defense,a.combinedFactor],row=>{
      row.push(Math.min(18,fixedLoss(a)));
      for(let n=1;n<=18;n++)row.push(Math.min(n,proportionalLoss(n,a)));
    });
  }
  for(const {wave,repeats} of groups){
    const start=data.length,recon=wave.reconAttackMultiplier??reconAttackMultiplier(wave.slots);
    data.push(wave.rid,repeats,wave.slots.length,Number(wave.slots.some(canAsw)),0);
    // Both concentrated departures use the initial complement. Resolve all
    // reachable enemy powers once, including the zero vs zero no-draw state.
    const airKey=templates&&['wave',maximum,wave.reconMultiplier,
      ...wave.slots.map(s=>[s.type,s.count,s.aa,s.proficiency[0],s.proficiency[1]])];
    appendCurve(data,templates,airKey,row=>{
      const initial=new Map();
      for(let ap=0;ap<=maximum;ap++)row.push(resolveWave(wave,initial,null,ap));
    });
    for(const s of wave.slots){
      const attack=surfaceAttack.has(s.type),asw=canAsw(s);
      const flags=Number(airCombat.has(s.type))|(attack?2:0)|(asw?4:0);
      data.push(s.slotId,flags,cutoff(chance('air',.75,plane(s.rank,.8).rateBonus)));
      if(!attack&&!asw)continue;
      if(builder){builder.append(data,s);continue;}
      const curves=templates&&foes.map((target,i)=>{
        if(target.submarine?!asw:!attack)return null;
        const rule=rules[i];
        const key=['strike',s.count,s.type,s.stars,s.rank,recon,!!target.submarine,
          s.asw,s.fire,s.torpedo,!!target.installation,!!p.combined,rule?.low,rule?.high];
        return templates.curve(key,()=>Array.from({length:s.count},(_,j)=>
          strikePowers(s,j+1,recon,target,rule,!!p.combined)));
      });
      for(let n=1;n<=s.count;n++)for(const [i,target] of foes.entries()){
        // Fixed stride: low normal/critical, high normal/critical. Unreachable
        // branches are zero. The high/low roll occurs even on a miss.
        if(target.submarine?!asw:!attack){data.push(0,0,0,0);continue;}
        const rule=rules[i];
        const powers=curves?curves[i][n-1]:strikePowers(s,n,recon,target,rule,!!p.combined);
        for(const value of powers){
          if(!integer(value,0,65535))return null;
          const ptr=damage(target,value,1,!!target.submarine,0,0);
          if(!integer(ptr,1,t.length-1)||t.length>MAX_DATA)return null;
          data.push(ptr);
        }
        if(!rule)data.push(0,0);
      }
    }
    data[start+4]=data.length-start;
  }
  const offset=t.length;
  if(!offset||offset+data.length>MAX_DATA)return null;
  data[5]=data.length;
  if(builder)return builder.finish(data);
  t.push(...data);
  return offset;
}
module.exports={compileBase,compileWaves,createBaseTemplates,initialBaseCounts,waveGroups,UNFLOWN,scouts};
