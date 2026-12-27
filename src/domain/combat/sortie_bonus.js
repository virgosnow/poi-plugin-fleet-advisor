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
module.exports={sortieMultiplier};
