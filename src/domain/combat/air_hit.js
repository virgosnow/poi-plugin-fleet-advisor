'use strict';
// en.kancollewiki.net/Accuracy — Airstrikes and LBAS (normal morale).
// Jet assaults, even from a base, use airstrike accuracy. Only ordinary
// base waves use the aircraft accuracy stat and the LBAS evasion modifier.
const {hitRate,evadeTerm}=require('./combat_hit');
function airAvoid(target){
  return evadeTerm(target.evasion??target.referenceEvasion,target.luck??target.referenceLuck,'lineAhead',1,'air');
}
function airHit(target,combined=false,escort=false){
  return hitRate(combined?(escort?80:115):95,airAvoid(target));
}
const special={1557:1.1,1586:1.1,1696:1.1,1697:1.1,1698:1.1};
const groups=new Map([
  [['駆逐艦'],0],[['軽巡洋艦','重雷装巡洋艦'],1],[['重巡洋艦','航空巡洋艦'],2],
  [['戦艦','高速戦艦','航空戦艦','正規空母','軽空母','装甲空母'],3]
].flatMap(([types,i])=>types.map(type=>[type,i])));
const bonuses={b25:[13,17,22,30],hiryu:[-7,7,0,7],skilled:[-5,5,5,5],ki102:[-17,7,0,0]};
const bomberType=id=>({459:'b25',444:'hiryu',484:'skilled',454:'ki102'})[id]??null;
function baseHit(slot,target,combined=false){
  const avoid=airAvoid(target);
  if(avoid==null||!Number.isFinite(slot.accuracy))return null;
  // wikiwiki.jp/kancolle/命中と回避について#landAttack: the dedicated
  // submarine reference uses 95. Air evasion remains provisional.
  if(target.submarine)return hitRate((95+7*slot.accuracy)*(combined?1.1:1),avoid);
  // The LBAS accuracy table only covers 1637–1640. Do not extend these
  // modifiers to Schnellboot based on its separate LBAS damage rule.
  const pt=target.id>=1637&&target.id<=1640,b25=slot.bomber==='b25';
  const modifier=pt?(b25?.85:.95):special[target.id]??1;
  // Omit unresolved ranges and unverified ship classes.
  const bonus=pt||target.installation?0:bonuses[slot.bomber]?.[groups.get(target.master?.shipType)]??0;
  const evasion=Math.floor(avoid*(combined?(b25?.7:.68):.86));
  return hitRate((90+7*slot.accuracy)*modifier+bonus,evasion);
}
module.exports={airHit,baseHit,bomberType};
