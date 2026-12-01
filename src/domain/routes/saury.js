'use strict';

// 2026-11-26 guide, plus low-sample community reports from 2026-11-30.
// These are opportunities, not probabilities or a guarantee the event is active.
// https://zekamashi.net/kancolle-kouryaku/sannma2026-drop-hensei/
// https://kanlog.info/saury2026/
const nodes={
  '1-1':['B','C'],'1-2':['C','E'],'1-3':['J'],'1-4':['H','I','J','L'],
  '1-5':['H','I','J'],'1-6':['D','I','J'],'3-1':['G'],'3-2':['J','K','L'],
  '3-3':['G','K','M'],'3-4':['M','N','P'],'3-5':['G','K'],
  '6-1':['I','K'],'6-5':['D','F','I','J','M'],'7-4':['J','P']
};
// Curated community farming maps. Keep the wider node registry for task
// matching, without multiplying route presets on every possible fishing map.
// https://kankorekore.2-d.jp/s309/
const recommendedAreas=new Set(['1-4','1-5','3-2','3-3','3-5','6-5','7-4']);
// These maps also show their fishing points with an ordinary route selected;
// 3-4 remains outside the curated fishing-route catalog.
const additionalPoints={'1-4':['I'],'1-5':['H'],'3-4':['N']};
const displayAreas=new Set([...recommendedAreas,'3-4']);
const applies=option=>option?.saury===true;
function options(area,target,rows){
  if(!recommendedAreas.has(area)||target!=='boss')return [];
  return rows.filter(row=>!row.fallback&&row.basis==='guide'&&row.recommend!==false&&
    (row.paths||[row.nodes]).some(path=>path?.some(node=>nodes[area].includes(node))))
    .map(row=>({...row,id:`${row.id}-saury`,key:`${row.key}-saury`,baseKey:row.key,baseName:row.name,name:`秋刀鱼${row.name}`,
      label:`秋刀鱼·${row.label}`,routeCategory:'saury',saury:true,sauryNodes:nodes[area],
      summary:'优先兼顾打捞装备与战斗安全；掉率和渔场衰减未确定。'}));
}
function inventory(store){
  const items=store?.info?.useitems,masters=store?.const?.$useitems;
  if(!items||typeof items!=='object'||Array.isArray(items)||!masters)return null;
  const matches=Object.entries(masters).filter(([,item])=>item?.api_name==='秋刀魚');
  if(matches.length!==1)return null;
  const item=items[matches[0][0]];
  if(item==null)return 0;
  return Number.isSafeInteger(item.api_count)&&item.api_count>=0?item.api_count:null;
}
function estimate(store,option){
  if(!applies(option))return null;
  const paths=option.paths||[option.nodes],counts=paths.map(path=>path.filter(node=>option.sauryNodes.includes(node)).length);
  const current=inventory(store),opportunities=counts.length?Math.max(...counts):0;
  return {current,opportunities,maximum:current===null?null:Math.min(99,current+opportunities),
    uncertain:true,source:'2026-11-30'};
}
module.exports={nodes,recommendedAreas,displayAreas,additionalPoints,applies,options,inventory,estimate};
