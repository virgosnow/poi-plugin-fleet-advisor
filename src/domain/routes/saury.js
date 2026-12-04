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
// 2026-12-03 Kanlog S/A battle counts at each map's most sampled node:
// 1-5 J (14027), 1-4 L (8841), 3-3 G (6377). One economical guide per map.
// https://kanlog.info/saury2026/
const farmingGuides={'1-5':'guide:1-5-01','1-4':'guide:1-4-light','3-3':'guide:3-3-01'};
const applies=option=>option?.saury===true;
const northernFishing=option=>option?.key==='guide:3-3-01-saury';
// ACGM allows a seaplane tender in the torpedo cruiser's place. Generate
// two separate templates so a higher-ranked cruiser cannot hide every tender.
const northernRoles=[[11,18],[7],[3],[4,16],[2]];
const northernFleet={
  templates:[4,16].map(escort=>[[11,18],[7],[3],[escort],[2],[2]]),
  fleetRequirement:{all:[{shipCount:{exact:6}},...northernRoles.map(stypes=>({
    count:{stypes,exact:stypes[0]===2?2:1}
  }))]}
};
function options(area,target,rows){
  if(!farmingGuides[area]||target!=='boss')return [];
  return rows.filter(row=>row.key===farmingGuides[area]&&!row.fallback&&row.basis==='guide'&&row.recommend!==false&&
    (row.paths||[row.nodes]).some(path=>path?.some(node=>nodes[area].includes(node))))
    .map(row=>({...row,...(area==='3-3'?northernFleet:{}),id:`${row.id}-saury`,key:`${row.key}-saury`,baseKey:row.key,baseName:row.name,name:`秋刀鱼${row.name}`,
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
module.exports={nodes,farmingGuides,applies,northernFishing,options,inventory,estimate};
