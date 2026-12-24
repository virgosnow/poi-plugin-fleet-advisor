'use strict';
const {enemyPlanePower}=require('../../src/domain/combat/combat_air_asw');
const {referenceHit}=require('../../src/domain/combat/combat_hit');
const {writeRates}=require('./morale_tables.cjs');
const {airBuilder}=require('./aviation_builder.cjs');

// fleet_air_defense.intercept draws twice from [0, 11 - stateConstant].
const dice={supremacy:11,superiority:9,parity:7,disadvantage:5,loss:2};
const integer=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
const bounded=(v,max)=>Number.isFinite(v)&&v>=0&&v<=max;
const cutoff=p=>Math.ceil(p*2**32);
const MAX_DATA=4194304-524288; // leave room for a full seed packet

function compileAir(t,prepared,options,plan,damage,state,dynamic=false){
  const {kind,allies,foes,fleetAirDefense:d}=prepared;
  const launches=plan?.air?.list,n=allies.length,two=kind==='aerialCombat',battle=kind==='battle';
  const smoke=options.smokeLevel??0;
  if((!battle&&!two&&kind!=='aerialRaid')||prepared.hitModel!=='route'||!dynamic&&(prepared.combined||prepared.ownJet||prepared.landBase)||
    !integer(smoke,3)||!d||!n||n>6||!foes.length||foes.length>(prepared.combined?12:6)||
    allies.some((s,i)=>s.submarine&&(!battle||dynamic||t[1]!==4)||s.installation||!battle&&(prepared.ownAir?.[i]?.attacks?.length||
      prepared.ownAirSecond?.[i]?.attacks?.length))||
    foes.some((s,i)=>!battle&&s.submarine||prepared.enemyAir?.[i]?.unresolvedAttack)||
    !plan?.air?.hasEnemy||!Array.isArray(launches)||launches.length>72)return null;
  // Friendly slots have their own table; preserve the order of enemy launches.
  const list=battle?launches.filter(row=>row?.side!=='own'):launches;
  if(!list.length||list.length>36||two&&(!plan.air2?.hasEnemy||plan.air2.list?.length!==list.length))return null;
  const {weights,defense,states,cutins,barrages=[]}=d;
  if(!Array.isArray(weights)||weights.length!==n||!bounded(defense,65535)||state===undefined&&!Array.isArray(states)||
    !Array.isArray(cutins)||cutins.length>64||!Array.isArray(barrages)||barrages.length>6)return null;
  const seen=new Set();
  for(const [j,launch] of list.entries()){
    const {side,i,p}=launch||{},next=plan.air2?.list?.[j];
    if(side!=='enemy'||!integer(i,foes.length-1)||foes[i].submarine||!p||!integer(p.slot,5)||!integer(p.planesMax,256)||
      !bounded(p.powerMin,65535)||!bounded(p.powerMax,65535)||!bounded(p.aircraftStat,65535)||
      ![7,8,11,57].includes(p.aircraftType)||seen.has(i*8+p.slot)||
      two&&(next?.side!==side||next.i!==i||next.p!==p))return null;
    seen.add(i*8+p.slot);
  }
  // Header; then per-target (weighted AA, hit, critical), cut-in rows, barrages,
  // and slots. Each pair of power modes has n absolute damage pointers per mode.
  const data=[list.length,0,barrages.length];
  // A supplied null is an unknown state: skip both stage-one draws.
  const rounds=state===undefined?[states[0],states[1]||states[0]]:[state,state];
  for(const value of rounds){
    if(value!=null&&(typeof value!=='string'||!Object.hasOwn(dice,value)))return null;
    data.push(value==null?0:dice[value]);
  }
  for(const [i,target] of allies.entries()){
    // The air hit term is independent of the launching ship and attack power.
    const rateAt=condition=>referenceHit(foes[list[0].i],target,{phase:'air',special:true,combined:!!prepared.combined,
      attackerFormation:prepared.enemyFormation,defenderFormation:prepared.ownFormation,
      fuel:options.fuelByShip?.[i]??options.fuel??1,condition})??.75;
    if(!integer(weights[i]??0,65535))return null;
    data.push(weights[i]??0);
    if(!writeRates(data,data.length,damage,i,'air',rateAt))return null;
  }
  // A separate always flag preserves the RNG draw even for probability one.
  const roll=(position,rate)=>{
    const limit=cutoff(rate);
    data.push(position,limit>>>0,Number(limit===2**32));
  };
  const effect=row=>{
    data.push(row?.id??0,1+(row?.fixed??0));
    // Smoke caps only the rolled fixed loss, not the guaranteed cut-in bonus.
    for(const weight of weights){
      const fixed=Math.floor(((weight??0)+defense)*(prepared.combined?.8:1)*(row?.multiplier??1)/10);
      data.push(smoke?Math.min(2,fixed):fixed);
    }
  };
  roll(0,0);effect(null); // no successful recipe
  for(const row of cutins){
    if(!row||!integer(row.position,n-1))return null;
    if(row.roll===null)continue;
    if(!bounded(row.roll,1))return null;
    const known=row.fixed!==null&&row.multiplier!==null;
    if(known&&(!integer(row.id,65535)||!integer(row.fixed,65535)||!bounded(row.multiplier,100)))return null;
    data[1]++;roll(row.position,row.roll);effect(known?row:null);
  }
  for(const row of barrages){
    if(!row||!integer(row.position,n-1)||!bounded(row.rate,1))return null;
    roll(row.position,row.rate);
  }
  const builder=damage.recipes?.aviation&&airBuilder(t,damage,allies,list);
  for(const {i,p} of list){
    data.push(i,p.slot,p.planesMax);
    if(builder){builder.append(data);continue;}
    const item={bomb:p.aircraftStat,torpedo:p.aircraftStat};
    for(let count=1;count<=p.planesMax;count++){
      const powers=enemyPlanePower(p.aircraftType,item,count);
      if(powers?.length!==2)return null;
      for(const power of powers){
        if(!integer(power,65535)||!power)return null;
        for(const target of allies){
          const offset=damage(target,power,1,false,0);
          if(!integer(offset,MAX_DATA)||t.length>MAX_DATA)return null;
          data.push(offset);
        }
      }
    }
  }
  if(builder)return builder.finish(data);
  const offset=t.length;
  if(data.length>262144||offset+data.length>MAX_DATA)return null;
  damage.morale?.place(data,offset);
  for(const word of data)t.push(word);
  return offset;
}
module.exports={compileAir};
