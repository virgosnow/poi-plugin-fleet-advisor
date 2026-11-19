'use strict';
// Ship attributes keep their relative order; equipment-only readings sit near
// related combat stats, followed by range and derived aircraft power.
const fields=[['firepower','火力'],['torpedo','雷装'],['bomber','爆装'],['antiAir','对空'],
  ['armor','装甲'],['antiSubmarine','对潜'],['lineOfSight','索敌'],['accuracy','命中'],['evasion','回避'],
  ['bomberDefense','对爆'],['interception','迎击'],['range','射程'],['flightRange','航程'],['airPower','制空值']];
const ranks=new Map(fields.flatMap(([key,label],index)=>[[key,index],[label,index]]));
function orderStats(values,keys=[]){
  const rows=values.map((value,index)=>({value,key:keys[index]||null,index}));
  rows.sort((a,b)=>(ranks.get(a.key)??ranks.get(a.value[0])??Infinity)-(ranks.get(b.key)??ranks.get(b.value[0])??Infinity)||a.index-b.index);
  return {values:rows.map(row=>row.value),keys:rows.map(row=>row.key)};
}
module.exports={orderStats};
