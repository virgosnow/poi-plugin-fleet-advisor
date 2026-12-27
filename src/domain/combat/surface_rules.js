'use strict';
// https://wikiwiki.jp/kancolle/九一式徹甲弾
// https://wikiwiki.jp/kancolle/命中と回避について
// Gear is calculated once per projected hull. Damage is post-cap, accuracy
// multiplies the attack term, and neither replaces a salvo's own multiplier.
const ap=[null,{power:108,hit:1.1},{power:110,hit:1.25},{power:115,hit:1.2},{power:115,hit:1.3}];
function penetration(items){
  let gun=false,shell=false,secondary=false,radar=false;
  for(const {type} of items){
    if(type===1||type===2||type===3||type===38)gun=true;
    else if(type===19)shell=true;
    else if(type===4)secondary=true;
    else if(type===12||type===13||type===93)radar=true;
  }
  return gun&&shell?1+Number(radar)+2*Number(secondary):0;
}
const large=new Set(['戦艦','高速戦艦','航空戦艦','正規空母','装甲空母','重巡洋艦','航空巡洋艦']);
function apTarget(foe){return large.has(foe.master?.shipType)||foe.installation;}
function shellBonus(attacker,defender,phase){
  return phase==='shelling'&&attacker.penetration&&defender.apTarget?ap[attacker.penetration]:null;
}
// https://en.kancollewiki.net/Accuracy (lower estimate for carrier CI).
const spotting={mainMain:1.2,mainAp:1.3,mainRadar:1.5,mainSecondary:1.3,doubleAttack:1.1,FBA:1.2,BBA:1.2,BA:1.2};
// https://wikiwiki.jp/kancolle/陣形#coverProbability
// Roll once per target selection. The target list already enforces phase
// masks (including simultaneous volleys); use that same HP snapshot.
const protection={lineAhead:.45,doubleLine:.60,diamond:.75,echelon:.60,lineAbreast:.60,
  combinedSecond:.60,combinedFourth:.60};
function protect(index,ships,hp,indices,count,formation,rng){
  const flag=ships[index],chance=protection[formation];
  if(!chance||flag.installation||count<2)return index;
  let n=0;
  for(let j=0;j<count;j++){
    const i=indices[j],s=ships[i];
    if(i!==index&&!s.installation&&!!s.submarine===!!flag.submarine&&4*hp[i]>3*s.hp)indices[n++]=i;
  }
  return n&&rng()<chance?indices[Math.min(n-1,Math.floor(rng()*n))]:index;
}
module.exports={penetration,apTarget,shellBonus,spotting,protect};
