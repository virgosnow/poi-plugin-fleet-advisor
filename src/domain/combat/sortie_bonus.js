'use strict';

// https://wikiwiki.jp/kancolle/南方海域/5-6 (特効艦).
// Treat the named rates as totals. Do not assume undocumented stacking
// with the generic class bonus on Z.
function sortieMultiplier(area,node,master){
  if(area!=='5-6'||!master)return 1;
  const name=String(master.api_name||'').replace(/改(?:二(?:甲|乙|丙|丁|特|戊|重|戦)?)?$/u,'');
  if(['A','B','C2','G'].includes(node)){
    if(['白雪','浦波','敷波','朝潮','荒潮','朝雲','雪風','時津風'].includes(name))return node==='G'?1.16:1.13;
    return 1;
  }
  if(!['L','U','V','N','Z'].includes(node))return 1;
  if(['玉波','涼波','藤波','早波'].includes(name))return node==='Z'?1.18:1.15;
  if(['最上','鈴谷','摩耶','鳥海','能代','島風'].includes(name))return node==='Z'?1.12:1.1;
  return node==='Z'&&[2,3,21].includes(master.api_stype)?1.1:1;
}

// Wiki 7-4 tactics: only ASW attacks by DE/CT at J, L and P.
function aswMapBonus(area,node,stype){
  return area==='7-4'&&['J','L','P'].includes(node)?
    stype===1?(node==='P'?1.33:1.25):stype===21?(node==='P'?1.23:1.15):1:1;
}

// Wiki 戦闘について/与ダメージの算定に関わる要素の考察, キャップ後攻撃力(4).
// Keep fractions through the critical roll or armor. Use integer percentages
// so that e.g. 100 × 1.15 cannot fall just below 115.
function applyMapBonus(power,bonus){
  return bonus>1?power*Math.round(bonus*100)/100:power;
}

function sortieBonusBadge(profile,master){
  const area=profile?.area;
  if(!master||!['5-6','7-4'].includes(area))return null;
  const paths=profile.routePaths?.length?profile.routePaths.map(p=>p.nodes):profile.examples||[];
  const groups=new Map();
  for(const node of new Set(paths.flat())){
    const surface=sortieMultiplier(area,node,master);
    const asw=aswMapBonus(area,node,master.api_stype);
    for(const [effect,rate] of [['炮击／雷击／夜战',surface],['对潜',asw]]){
      if(rate<=1)continue;
      const key=effect+rate;
      if(!groups.has(key))groups.set(key,{effect,rate,nodes:[]});
      groups.get(key).nodes.push(node);
    }
  }
  return groups.size?{key:'sortie-bonus',label:'海域特效',state:'ready',area,bonuses:[...groups.values()]}:null;
}
module.exports={sortieMultiplier,aswMapBonus,applyMapBonus,sortieBonusBadge};
