'use strict';
const data=require('../../../data/sortie/encounter_distributions.json');
const {enemyRecord}=require('./combat_encounters');
const names={1:'単縦',2:'複縦',3:'輪形',4:'梯形',5:'単横'};
const cache=new Map();

// Only use a complete, explicitly scoped empirical distribution. Rows include
// the entire ordered fleet and its observed formation, not guessed pattern IDs.
// Missing/stale identities must fall back to the conservative reference.
function distribution(store,area,node,stage,from){
  const map=data.maps?.[area],level=store?.info?.basic?.api_level,nodeData=map?.nodes?.[node.id];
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
