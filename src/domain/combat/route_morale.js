'use strict';

// https://wikiwiki.jp/kancolle/勝利条件 — only credit settled ranks. In
// particular, don't infer B/C from uncertain damage-gauge cutoffs, nor use
// cumulative route damage as the damage taken in this battle.
function rankBonus(prep,before,{ownHp,enemyHp}){
  if(prep.kind==='aerialRaid')return before.every((hp,i)=>hp===ownHp[i])?4:0;
  if(!enemyHp?.length||enemyHp.length!==prep.foes.length||!enemyHp.every(hp=>Number.isFinite(hp)&&hp>=0)||
    !ownHp.every(hp=>hp>0))return 0;
  const sunk=enemyHp.filter(hp=>hp===0).length;
  if(sunk===enemyHp.length)return 4;
  if(enemyHp.length>1&&sunk>=Math.floor(enemyHp.length*2/3))return 3;
  return enemyHp[0]===0?2:0;
}

// MVP uses damage including overkill, not effective HP loss. A positive
// tie has no confirmed ordering; all zeroes (including raids) go to slot 1.
function mvpIndex(kind,damage,count){
  if(kind==='aerialRaid')return 0;
  if(damage?.length!==count||!damage.every(n=>Number.isFinite(n)&&n>=0))return -1;
  const best=Math.max(...damage),index=damage.indexOf(best);
  return best>0&&damage.lastIndexOf(best)!==index?-1:index;
}

// Normal fleet vs normal fleet: 50 after day entry (-3) and pursuit (-2).
// Hit formulas already account for day entry when reading pre-battle morale.
const pursuitCost=2;
const sparkleCondition=50+3+pursuitCost;

// https://wikiwiki.jp/kancolle/疲労度 — input and output are pre-battle
// values. The hit model's in-battle adjustment is not carried over again.
function advanceMorale(conditions,prep,before,result){
  const bonus=rankBonus(prep,before,result),mvp=mvpIndex(prep.kind,result.mvpDamage,conditions.length);
  return conditions.map((value,i)=>{
    if(!Number.isFinite(value))return null;
    const cost=prep.kind==='nightBattle'?2:(value<30?9:3)+(result.followupNight?pursuitCost:0);
    return Math.min(100,Math.max(0,value-cost)+bonus+(bonus&&i===0?3:0)+(i===mvp?10:0));
  });
}

// This is a departure assumption only. Battles still advance morale normally.
function sparkledDeparture(store,scheme){
  let ships;
  for(const {id} of scheme.ships){
    const ship=store.info.ships[id];
    if(ship.api_cond>=sparkleCondition)continue;
    ships??={...store.info.ships};
    ships[id]={...ship,api_cond:sparkleCondition};
  }
  return ships?{...store,info:{...store.info,ships}}:store;
}
module.exports={advanceMorale,sparkledDeparture,sparkleCondition,pursuitCost};
