'use strict';
const data=require('../../../data/sortie/encounter_distributions.json');
const armored=require('../../../data/sortie/armored_distributions.json');
const southern=require('../../../data/sortie/encounter_distributions_5-5.json');
const {enemyRecord,formationRecords}=require('./combat_encounters');
const {filterFormations}=require('./encounter_stage');
const {getEncounter}=require('../../shared/route_data');
const names={1:'単縦',2:'複縦',3:'輪形',4:'梯形',5:'単横'};
const cache=new Map();

// 5-5 has a complete reference list. Require an exact one-to-one match of
// (ordered fleet, formation) with the active pool, not just known enemy IDs.
function southernDistribution(node,stage,level){
  if(node.kind!=='battle'||!Number.isInteger(level)||!['before','final','after'].includes(stage))return null;
  const sampleStage=node.id==='P'&&stage!=='after'?'beforeClear':stage;
  const group=southern.nodes[node.id]?.[sampleStage];
  const column=southern.strata.findIndex(s=>level>=s.minHqLevel&&level<=s.maxHqLevel);
  if(column<0||!group?.rows?.length)return null;
  const {minHqLevel,maxHqLevel}=southern.strata[column];
  const reference=node.formations?node:formationRecords(getEncounter('5-5').nodes[node.id]);
  if(reference.status!=='known')return null;
  const expected=new Map();
  for(const form of filterFormations('5-5',node.id,reference.formations,stage)){
    if(form.escort?.length!==0||form.hqLevelRange||!form.formation?.length||
      form.ships?.length!==6||form.ships.some(ship=>ship?.status!=='known'))return null;
    for(const name of form.formation){
      const key=`${form.ships.map(s=>s.apiId)}:${name}`;
      if(expected.has(key))return null;
      expected.set(key,form);
    }
  }
  let total=0;const rows=[];
  for(const row of group.rows){
    const count=row.counts?.[column],name=names[row.formation];
    if(!Array.isArray(row.ids)||!row.ids.every(Number.isInteger)||!name||!Number.isSafeInteger(count)||count<=0)return null;
    const key=`${row.ids}:${name}`,form=expected.get(key);
    if(!expected.delete(key))return null;
    total+=count;
    rows.push({count,formation:{...form,key:`observed:${rows.length}`,formation:[name],source:'kcnav'}});
  }
  if(expected.size||total<100||total!==group.totals?.[column])return null;
  const source=southern.source.replace('{node}',node.id)+`?${group.query}&minHqLevel=${minHqLevel}&maxHqLevel=${maxHqLevel}&start=${southern.start}&end=${southern.end}`;
  return {rows,total,range:`${minHqLevel}-${maxHqLevel}`,source,stage,sampleStage};
}

// Never infer a zero frequency for an unmatched variant. Preserve the
// original encounter object so all ship data and cached preparations agree.
function armoredDistribution(area,node,stage,level){
  const groups=armored.groups[area+':'+node.id+':'+stage];
  if(!groups||!Number.isInteger(level)||!node.target||node.kind!=='battle'||!node.formations?.length)return null;
  const group=groups.find(row=>level>=row.min&&level<=row.max);
  if(!group||group.total<100)return null;
  const expected=new Map();
  for(const form of node.formations){
    if(!form.formation?.length||!form.ships?.length||!form.escort||
      form.ships.concat(form.escort).some(s=>s.status!=='known'))return null;
    for(const name of form.formation){
      const key=[form.ships.map(s=>s.apiId),form.escort.map(s=>s.apiId),name].join('|');
      if(expected.has(key))return null;
      expected.set(key,form);
    }
  }
  let total=0;
  const rows=[];
  for(const {ids,escort=[],formation,count} of group.rows){
    const name=formation===13?'第三警戒航行序列':names[formation];
    const key=[ids,escort,name].join('|'),form=expected.get(key);
    if(!form||!name||!Number.isSafeInteger(count)||count<1)return null;
    expected.delete(key);
    total+=count;
    rows.push({count,formation:form.formation.length===1?form:{...form,formation:[name]}});
  }
  if(expected.size||total!==group.total)return null;
  const source=armored.source.replace('{area}',area).replace('{node}',node.id)+
    `?${group.query}&minHqLevel=${group.min}&maxHqLevel=${group.max}&start=${armored.start}&end=${armored.end}`;
  return {source,rows,total,range:group.min+'-'+group.max,stage,sampleStage:stage};
}

// Only use a complete, explicitly scoped empirical distribution. Rows include
// the entire ordered fleet and its observed formation, not guessed pattern IDs.
// Missing/stale identities must fall back to the conservative reference.
function distribution(store,area,node,stage,from){
  const map=data.maps?.[area],level=store?.info?.basic?.api_level,nodeData=map?.nodes?.[node.id];
  if(area==='5-5')return southernDistribution(node,stage,level);
  if(!map)return armoredDistribution(area,node,stage,level);
  const incoming=nodeData?.incoming?.[from]||nodeData;
  const specific=(incoming?.strata||[]).filter(s=>Number.isInteger(level)&&level>=s.minHqLevel&&level<=s.maxHqLevel&&
    Array.isArray(s.rows)&&s.rows.reduce((sum,row)=>sum+row.count,0)>=100)
    .sort((a,b)=>(a.maxHqLevel-a.minHqLevel)-(b.maxHqLevel-b.minHqLevel))[0];
  const group=specific||incoming;
  if(!map||map.stage!==stage||!Number.isInteger(level)||level<map.minHqLevel||level>map.maxHqLevel||!group?.rows?.length)return null;
  const range=specific?`${specific.minHqLevel}-${specific.maxHqLevel}`:`${map.minHqLevel}-${map.maxHqLevel}`;
  const key=area+':'+node.id+':'+node.kind+':'+(nodeData.incoming?.[from]?from:'all')+':'+range;if(cache.has(key))return cache.get(key);
  let total=0;const rows=[];
  for(const [index,row] of group.rows.entries()){
    if(!Array.isArray(row.ids)||!row.ids.length||row.ids.length>6||!names[row.formation]||!Number.isSafeInteger(row.count)||row.count<=0){cache.set(key,null);return null;}
    const ships=row.ids.map(id=>enemyRecord({apiId:id,apiIdStatus:'verified(kcnav)'},undefined,{nodeKind:node.kind}));
    if(ships.some(ship=>ship.status!=='known')){cache.set(key,null);return null;}
    total+=row.count;rows.push({count:row.count,formation:{key:`observed:${index}`,phase:'observed',pattern:null,
      ships,escort:[],formation:[names[row.formation]],source:'kcnav'}});
  }
  const result={rows,total,range,source:data.source};cache.set(key,result);return result;
}
function choose(distribution,random){
  let n=random()*distribution.total;
  for(const row of distribution.rows){n-=row.count;if(n<0)return row.formation;}
  return distribution.rows.at(-1).formation;
}
module.exports={distribution,choose};
