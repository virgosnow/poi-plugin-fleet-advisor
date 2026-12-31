'use strict';
const pt=require('./pt_boats');
// Reference only: https://wikiwiki.jp/kancolle/命中と回避について
// Unknown enemy levels and outfits retain labelled fallback terms.
const finite=n=>Number.isFinite(n)&&n>=0;
// Estimated innate enemy torpedo accuracy from the Wiki's Vita-derived table;
// browser verification is incomplete. Unknown ships remain explicitly assumed.
const TORPEDO_BONUS=Object.freeze({
  '駆逐イ級':0,'駆逐イ級後期型':45,'駆逐イ級後期型elite':50,
  '駆逐ロ級':0,'駆逐ロ級後期型':55,'駆逐ロ級後期型elite':60,
  '駆逐ハ級':0,'駆逐ハ級elite':0,'駆逐ハ級後期型':65,'駆逐ハ級後期型elite':70,
  '駆逐ニ級':0,'駆逐ニ級elite':0,'駆逐ニ級後期型':75,'駆逐ニ級後期型elite':80,
  '軽巡ホ級':0,'軽巡ホ級elite':0,'軽巡ホ級flagship':25,
  '軽巡ヘ級':0,'軽巡ヘ級elite':0,'軽巡ヘ級flagship':25,
  '軽巡ト級':0,'軽巡ト級elite':0,'軽巡ツ級':50,'軽巡ツ級elite':60,
  '雷巡チ級':20,'雷巡チ級elite':30,'雷巡チ級flagship':60,
  '重巡リ級':0,'重巡リ級elite':0,'重巡リ級flagship':0,'重巡リ級改flagship':65,
  '重巡ネ級':60,'重巡ネ級elite':70,'潜水カ級':20,'潜水カ級elite':30,'潜水カ級flagship':35,
  '潜水ヨ級':25,'潜水ヨ級elite':30,'潜水ヨ級flagship':40,
  '潜水ソ級':50,'潜水ソ級elite':60,'潜水ソ級flagship':70,
  '戦艦レ級':50,'戦艦レ級elite':65
});
const TORPEDO_ACCURACY_FORMATION={lineAhead:1,doubleLine:.8,diamond:.4,echelon:.72,lineAbreast:.3,
  combinedFirst:.75,combinedSecond:1,combinedThird:.4,combinedFourth:1.2};
function enemyTorpedoBonus(name,variant){
  // Browser estimates are variant-specific. Never apply B/C to A or D.
  if(name==='PT小鬼群')return variant==='PT小鬼群(B)'?80:variant==='PT小鬼群(C)'?90:null;
  return Object.hasOwn(TORPEDO_BONUS,name)?TORPEDO_BONUS[name]:null;
}
const verified=require('../../../data/sortie/enemy_evasion.json').enemies;
const subIds=require('../../../data/sortie/enemy_catalog.json').enemies
  .filter(row=>/潜水/.test(row.shipType)&&verified[row.apiId]).map(row=>row.apiId);
const SUB_EVASION=Object.fromEntries(subIds.map(id=>[id,verified[id].evasion]));
// https://en.kancollewiki.net/Combat/Day_Battle#Smoke_Screen
// Preliminary upper bounds are NOT evidence that more smoke improves aim.
// No radar: enemy <.69/.70/.70, own <.30/.33/.37. Use .69 as an enemy
// upper estimate, .25 for allies so radar (.35/.25/<.37) is never a penalty.
const SMOKE={ownTorpedo:[1,.45,.42,.42],enemyTorpedo:[1,.7,.6,.5],
  ownRadar:[1,.35,.25,.25],enemyRadar:[1,.91,.83,.75]};
function smokeTerm(term,attacker,phase,level){
  if(!Number.isInteger(level)||level<1||level>3)return term;
  const enemy=attacker.side==='enemy';
  let factor;
  if(phase==='torpedo'||phase==='openingTorpedo')factor=(enemy?SMOKE.enemyTorpedo:SMOKE.ownTorpedo)[level];
  else if(phase==='shelling')factor=attacker.radar?(enemy?SMOKE.enemyRadar:SMOKE.ownRadar)[level]:enemy?.69:.25;
  else if(!enemy&&(phase==='openingAsw'||phase==='asw'))factor=.25;
  else return term;
  return Math.floor(term*factor+1e-9);
}
// Where no evasion model exists, represent the existing 75% fallback by
// a term of 74 with zero avoidance, then apply the same cap and +1 point.
function fallbackHit(attacker,phase,smokeLevel){
  return (Math.max(10,smokeTerm(74,attacker,phase,smokeLevel))+1)/100;
}
// Count actual strike attempts (including misses), not the number of recipes.
// One counter per scenario, so cached prefix outcomes can be replayed safely.
function counters(){return {formula:0,proxy:0,fallback:0,skipped:0};}
function recordSource(stats,phase,source){
  if(!stats)return;
  stats[source]++;
  if(phase){
    const phases=stats.byPhase??={};
    (phases[phase]??=counters())[source]++;
  }
}
function accumulate(sum,row){
  if(row){sum.formula+=row.formula;sum.proxy+=row.proxy;sum.fallback+=row.fallback;sum.skipped+=row.skipped;}
  if(row?.byPhase){
    const phases=sum.byPhase??={};
    for(const phase in row.byPhase)accumulate(phases[phase]??=counters(),row.byPhase[phase]);
  }
  return sum;
}
function resolveHit(reference,stats,proxy=false,attacker,phase,smokeLevel=0){
  if(!Number.isFinite(reference)){
    if(stats)recordSource(stats,phase,'fallback');
    return fallbackHit(attacker||{},phase,smokeLevel);
  }
  if(stats)recordSource(stats,phase,proxy?'proxy':'formula');
  return Math.min(1,Math.max(0,reference));
}
function hitRate(term,avoid,morale=1){
  if(!Number.isFinite(term)||!Number.isFinite(avoid)||!finite(morale))return null;
  return (Math.floor(Math.min(96,Math.max(10,term-avoid)*morale))+1)/100;
}
function shellingFormation(from,to){
  if(from==='doubleLine'&&to!=='lineAbreast'||from==='echelon'&&to!=='lineAhead'||
     from==='lineAbreast'&&to!=='echelon')return 1.2;
  return 1;
}
// Inputs are pre-battle condition, not the internal value after entry cost.
function defenseMorale(cond,combined){
  return !finite(cond)?1:cond<29?1.4:cond<33?1.2:cond>=(combined?50:53)?.7:1;
}
function aswAvoid(evasion,luck,formation,fuel){
  const factor=formation==='echelon'?1.3:formation==='lineAbreast'?1.1:1;
  const avoid=baseAvoid(evasion,luck,factor)-fuelPenalty(fuel);
  return formation==='echelon'?avoid*1.4:avoid;
}
function enemyAswHit(attacker,defender,{attackerFormation='lineAhead',defenderFormation='lineAhead',
  fuel=1,condition=defender.condition,combined=false,phase='asw'}={}){
  const gear=attacker.enemyAsw,stats=attacker.torpedoReferenceStats;
  if(combined||phase!=='asw'||gear?.mode!=='depth'||!gear.eligible||!finite(gear.smallSonar)||
    !finite(stats?.level)||!finite(stats.luck)||!finite(defender.evasion)||!finite(defender.luck)||!finite(fuel)||!finite(condition))return null;
  const base=Math.floor(80+2*Math.sqrt(stats.level)+1.5*Math.sqrt(stats.luck)+2*gear.smallSonar);
  const term=Math.floor(base*shellingFormation(attackerFormation,defenderFormation));
  const avoid=aswAvoid(defender.evasion,defender.luck,defenderFormation,fuel);
  return (Math.floor(Math.min(96,Math.max(10,term-avoid)*defenseMorale(condition,false)))+1)/100;
}
function friendlyAswHit(attacker,defender,{attackerFormation='lineAhead',defenderFormation='lineAhead',smokeLevel=0,condition=attacker.condition,practice=false}={}){
  const gear=attacker.asw?.accuracy;
  if(!finite(attacker.level)||!finite(attacker.luck)||!gear||!finite(gear.smallSonar)||!finite(gear.improvement))return null;
  const formation=shellingFormation(attackerFormation,defenderFormation);
  const morale=finite(condition)?condition<29?.5:condition<33?.8:condition>=53?1.2:1:1;
  const hit=Math.floor((80+2*Math.sqrt(attacker.level)+1.5*Math.sqrt(attacker.luck)+gear.improvement+2*gear.smallSonar)*formation*morale*(practice?1.5:1));
  const evasion=defender.evasion??defender.referenceEvasion??SUB_EVASION[defender.id],
    luck=defender.luck??defender.torpedoReferenceStats?.luck??verified[defender.id]?.luck??defender.referenceLuck;
  if(!finite(evasion)||!finite(luck))return null;
  const avoid=aswAvoid(evasion,luck,defenderFormation,1);
  const term=smokeTerm(hit,attacker,'asw',smokeLevel);
  return (Math.floor(Math.min(96,Math.max(10,term-avoid)))+1)/100;
}
function baseAvoid(evasion,luck,factor){
  const raw=Math.floor(factor*(evasion+Math.sqrt(2*luck)));
  return raw<40?raw:raw<65?Math.floor(40+3*Math.sqrt(raw-40)):Math.floor(55+2*Math.sqrt(raw-65));
}
const fuelPenalty=fuel=>Math.max(0,75-Math.floor(fuel*100+1e-8));
function evadeTerm(evasion,luck,formation='lineAhead',fuel=1,phase='shelling',lit=false,nightBonus=0){
  if(!finite(evasion)||!finite(luck)||!finite(fuel))return null;
  const torpedo=phase==='torpedo'||phase==='openingTorpedo';
  const factors=torpedo?{lineAhead:1,doubleLine:1,diamond:1.1,echelon:1.3,lineAbreast:1.4}:
    phase==='night'?{lineAhead:1,doubleLine:1,diamond:1,echelon:1.3,lineAbreast:1.2}:
    {lineAhead:1,doubleLine:1,diamond:1.1,echelon:1.4,lineAbreast:1.3};
  const formationFactor=phase==='air'?1:(factors[formation]||1);
  // Wiki 命中と回避について: the active searchlight bearer's night
  // evasion term is estimated at 20%, after bonuses, before fuel.
  const base=baseAvoid(evasion,luck,formationFactor);
  return (phase==='night'?(base+nightBonus)*(lit?.2:1):base)-fuelPenalty(fuel);
}
// Single-fleet attacks against either fleet type. Equipment and fit are projected once for
// the outfit; power here is the actual capped volley, not panel torpedo.
function friendlySurfaceHit(attacker,defender,{phase,defenderFormation='lineAhead',attackerFormation='lineAhead',attackPower,smokeLevel=0,condition=attacker.condition,modifier=1,combined=false}={}){
  const torpedo=phase==='openingTorpedo'||phase==='torpedo';
  if(!torpedo&&phase!=='shelling'||torpedo&&attacker.carrier||defender.submarine||torpedo&&defender.installation)return null;
  const {accuracy,level,luck}=attacker;
  const equipment=torpedo?accuracy?.torpedo:accuracy?.shelling;
  if(!Number.isFinite(equipment)||!finite(level)||!finite(luck)||!finite(condition)||
    (torpedo?!finite(attackPower):!Number.isFinite(accuracy.fit)))return null;
  const avoid=evadeTerm(defender.evasion??defender.referenceEvasion,defender.luck,defenderFormation,1,phase);
  if(avoid===null)return null;
  // en.kancollewiki.net/Accuracy — player single fleet vs combined fleet.
  const base=combined?(torpedo?50:80):torpedo?85:attacker.stype===1?77:90;
  const gear=defender.pt?attacker.antiPT:null;
  const raw=Math.floor(base+2*Math.sqrt(level)+1.5*Math.sqrt(luck)+equipment+(torpedo?Math.floor(attackPower/5):gear?.aim??0));
  const formation=torpedo?TORPEDO_ACCURACY_FORMATION[attackerFormation]:combined?1:shellingFormation(attackerFormation,defenderFormation);
  if(!finite(formation))return null;
  const morale=torpedo?(condition<29?.35:condition<33?.7:condition>=53?1.3:1):
    (condition<29?.5:condition<33?.8:condition>=53?1.2:1);
  const adjusted=(raw*formation*morale+(torpedo?0:accuracy.fit))*(torpedo?1:modifier);
  const term=gear?pt.hitTerm(adjusted,gear,phase):Math.floor(adjusted);
  return (Math.min(96,Math.max(10,smokeTerm(term,attacker,phase,smokeLevel)-avoid))+1)/100;
}
function referenceHit(attacker,defender,{phase,defenderFormation='lineAhead',attackerFormation='lineAhead',fuel=1,combined=false,attackPower,smokeLevel=0,special=false,condition=defender?.condition,escort=false,nightTerm,modifier=1,lit=false}={}){
  if(attacker?.side!=='enemy'||defender?.side!=='own'||!['air','shelling','night','torpedo','openingTorpedo'].includes(phase))return null;
  let avoid=evadeTerm(defender.evasion,defender.luck,defenderFormation,fuel,phase,lit,[5,6].includes(defender.stype)?5:0);
  if(avoid===null)return null;
  const torpedo=phase==='torpedo'||phase==='openingTorpedo';
  if(torpedo&&!finite(attackPower))return null;
  if(torpedo&&defender.torpedoEvasionBonus===null)return null;
  // Use identity-checked enemy catalogue references when available. Other
  // enemies retain the explicitly documented neutral base of 100 (85+15).
  // An unlisted innate torpedo bonus is unknown, not a verified zero.
  // Enemy echelon: use the English Wiki's .75 reference for ordinary
  // fleets. No extra counter against line abreast or per-hull fitting.
  const formation=!combined&&attackerFormation==='echelon'?.75:TORPEDO_ACCURACY_FORMATION[attackerFormation];
  if(torpedo&&!finite(formation))return null;
  const stats=attacker.torpedoReferenceStats;
  const trained=stats&&finite(stats.level)&&finite(stats.luck)&&Number.isFinite(stats.equipmentAccuracy);
  const bonus=trained?2*Math.sqrt(stats.level)+1.5*Math.sqrt(stats.luck)+stats.equipmentAccuracy:0;
  const base=trained?(torpedo?85:combined&&escort?75:90)+bonus:100;
  const shellFormation=combined||special||attacker.carrier||attacker.installation?1:shellingFormation(attackerFormation,defenderFormation);
  const term=torpedo?Math.floor(Math.floor(base+Math.floor(attackPower/5)+(attacker.torpedoAccuracyBonus??0))*formation):
    phase==='air'?95:phase==='night'?nightTerm??(trained?Math.floor(69+bonus):80):
      Math.floor(Math.floor(base)*shellFormation*modifier);
  if(torpedo)avoid=Math.floor(avoid+(defender.torpedoEvasionBonus||0));
  const morale=defenseMorale(condition,combined);
  const accuracy=smokeTerm(term,attacker,phase,smokeLevel);
  return hitRate(accuracy,avoid,morale);
}
module.exports={counters,recordSource,accumulate,resolveHit,hitRate,shellingFormation,evadeTerm,referenceHit,enemyTorpedoBonus,enemyAswHit,friendlySurfaceHit,friendlyAswHit,fallbackHit,SUB_EVASION};
