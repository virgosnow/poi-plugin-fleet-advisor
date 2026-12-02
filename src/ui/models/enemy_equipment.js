'use strict';
const {equipmentIconUrl}=require('../../application/models/equipment_detail');
const {orderStats}=require('../../application/models/equipment_stats_order');
const data=require('../../../data/sortie/enemy_equipment.json');
const byAnchor=new Map(data.equipment.map(row=>[row.anchor,row]));
const byName=new Map();
for(const row of data.equipment){
  const key=row.name.normalize('NFKC').replace(/\s/g,''),matches=byName.get(key)||[];
  matches.push(row);byName.set(key,matches);
}
const fields=[['firepower','火力'],['torpedo','雷装'],['bomber','爆装'],['antiAir','对空'],
  ['antiSubmarine','对潜'],['lineOfSight','索敌'],['accuracy','命中'],['evasion','回避'],['armor','装甲']];

// Anchor identifies same-name Wiki rows. Only use an exact unique name when
// no anchor was recorded; never substitute a different same-name equipment.
function resolve(ref){
  if(ref?.wikiAnchor)return byAnchor.get(ref.wikiAnchor)||null;
  if(typeof ref?.name!=='string')return null;
  const matches=byName.get(ref.name.normalize('NFKC').replace(/\s/g,''));
  return matches?.length===1?matches[0]:null;
}
function item(ref,unknownName){
  const row=resolve(ref),name=row?.name||ref?.name||unknownName;
  if(!row)return {name,icon:null};
  const values=[],keys=[];
  for(const [key,label] of fields){
    const value=row.stats?.[key];if(!Number.isFinite(value))continue;
    values.push([label,`${value>0?'+':''}${value}`]);keys.push(key);
  }
  if(row.range){values.push(['射程',({'短':'短','中':'中','長':'长','超長':'超长','超長+':'超长+'})[row.range]||row.range]);keys.push('range');}
  const ordered=orderStats(values,keys);
  return {name,icon:equipmentIconUrl(row.iconType),equipmentTypeId:row.equipmentTypeId,
    equipmentTypeName:row.category,stats:ordered.values,statKeys:ordered.keys,
    statsText:ordered.values.map(([label,value])=>`${label} ${value}`).join(' · ')};
}
module.exports={resolve,item};
