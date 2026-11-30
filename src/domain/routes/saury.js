'use strict';

// 2026-11-26 reports; question-marked historical nodes are excluded. These are
// opportunities, not probabilities or a guarantee that the event is active.
// https://zekamashi.net/kancolle-kouryaku/sannma2026-drop-hensei/
const nodes={
  '1-1':['B','C'],'1-2':['C','E'],'1-3':['J'],'1-4':['H','J','L'],
  '1-5':['I','J'],'1-6':['D','I','J'],'3-1':['G'],'3-2':['J','K','L'],
  '3-3':['G','K','M'],'3-4':['M','P'],'3-5':['G','K'],
  '6-1':['I','K'],'6-5':['D','F','I','J','M'],'7-4':['J','P']
};
const applies=option=>option?.saury===true;
function options(area,target,rows){
  if(!nodes[area]||!(target==='boss'||area==='1-6'&&target==='N'))return [];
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
    uncertain:true,source:'2026-11-26'};
}
module.exports={nodes,applies,options,inventory,estimate};
