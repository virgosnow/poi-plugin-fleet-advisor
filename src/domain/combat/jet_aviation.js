'use strict';
// Aircraft rules shared by fleet and base aviation. A base-only aircraft
// must never unlock a carrier attack or a carrier cut-in.
// wikiwiki.jp/kancolle/噴式景雲改#JetAssault / #eaec51fd
// wikiwiki.jp/kancolle/航空戦#Airstrike / 対空砲火#avoid_AAfire
// wikiwiki.jp/kancolle/震電改三(試製 噴式震電), checked 2026-10-26.
const VERSION='ship-jets-2026-10-26';
const TYPES={fighter:56,bomber:57,attacker:58};
const PHASES={softCap:170,ordinaryPower:1/Math.SQRT2,proportionalLoss:0.6};
const RULES={
  199:{role:'bomber',steel:2.8,weightedEvasion:0.5,fleetEvasion:0.7},
  200:{role:'bomber',steel:2.6,weightedEvasion:0.5,fleetEvasion:0.5},
  548:{role:'fighter',steel:2.2,weightedEvasion:1,fleetEvasion:1}
};
const CI={jFjBjB:{multiplier:1.35,observationConstant:135},
  jFjB:{multiplier:1.30,observationConstant:125},jFBA:{multiplier:1.27,observationConstant:115}};
function carrierModes(types){
  const n=t=>types.filter(v=>v===t).length,f=n(6),b=n(7),a=n(8),jf=n(56),jb=n(57),m=[];
  if(jf&&jb>=2)m.push('jFjBjB');if(jf&&jb)m.push('jFjB');if(jf&&b&&a)m.push('jFBA');
  if(f&&b&&a)m.push('FBA');if(b>=2&&a)m.push('BBA');if(b&&a)m.push('BA');
  return m;
}
const isJet=type=>[56,57,58].includes(Number(type));
const spec=(masterId,type)=>{
  const row=RULES[masterId];
  return row&&TYPES[row.role]===Number(type)?row:null;
};
// https://wikiwiki.jp/kancolle/Ho229 and 噴式景雲改 (steel per plane).
const ho229={role:'bomber',steel:3.36,weightedEvasion:.4,fleetEvasion:.4};
const baseSpec=(id,type)=>Number(id)===561&&Number(type)===57?ho229:spec(id,type);
function evasion(profile,jet){
  if(!jet)return profile;
  return {weighted:Math.floor(profile.weighted*jet.weightedEvasion),
    defense:Math.floor(profile.defense*jet.fleetEvasion),combinedFactor:profile.combinedFactor};
}
function steelAvailable(store){
  const r=store?.info?.resources;
  const n=Array.isArray(r)?typeof r[2]==='number'?r[2]:r.find(e=>Number(e?.api_id)===3)?.api_value:
    r?.steel??r?.api_steel;
  return Number.isFinite(n)&&n>=0?n:null;
}
function steelCost(masterId,type,planes){
  const rule=spec(masterId,type);
  return rule&&Number.isInteger(planes)&&planes>=0?Math.round(planes*rule.steel):null;
}
// Species multiplier is pre-cap. The final floor is after the 170 soft cap;
// no intermediate 0.7 approximation, contact or proficiency critical bonus.
function jetPower(bomb,planes,{phase='assault',extra=0}={}){
  if(!Number.isFinite(bomb)||bomb<0||!Number.isFinite(planes)||planes<=0)return null;
  const base=(bomb+extra)*Math.sqrt(planes)+25;
  const n=phase==='ordinary'?base*PHASES.ordinaryPower:base;
  return Math.floor(n>PHASES.softCap?PHASES.softCap+Math.sqrt(n-PHASES.softCap):n);
}
function applicable(node){
  if(node.noAirBattle===true||node.jetAssault===false||node.pureSubmarines===true)return false;
  if(['asw','aerialRaid','nightBattle','start','noBattle','resources','item','transport','whirlpool','activeBranch','airRecon'].includes(node.kind))return false;
  return ['battle','aerialCombat'].includes(node.kind)?true:null;
}
function antiAirLoss(count,node,jet){
  if(count<=0||jet.role==='fighter')return 0;
  const aa=node.antiAir;
  if(aa?.status!=='known')return null;
  if(!aa.profiles?.length){
    // Synthetic/legacy envelopes cannot reconstruct the two separately rounded
    // evasion terms. Keep the unreduced loss as a conservative bound.
    return Math.floor(count*aa.proportion)+aa.fixed;
  }
  let maximum=0;
  for(const p of aa.profiles){
    const {weighted,defense}=evasion(p,jet);
    const proportion=weighted*p.combinedFactor/400;
    const fixed=Math.floor((weighted+defense)*p.combinedFactor*0.09375);
    maximum=Math.max(maximum,Math.floor(count*proportion)+fixed);
  }
  return maximum;
}
module.exports={VERSION,TYPES,PHASES,RULES,CI,isJet,spec,baseSpec,evasion,carrierModes,steelAvailable,steelCost,jetPower,applicable,antiAirLoss};
