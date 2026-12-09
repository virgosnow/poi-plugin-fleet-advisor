'use strict';
const data=require('../../../data/quests/other.json');
const manual=require('../../../data/quests/other-manual.json');
const {normalizeName}=require('../../shared/name_matching');
const {limitedRequirements}=require('./other_limited');
const index=new Map();
for(const row of data.entries){
  if(!index.has(row.id))index.set(row.id,[]);
  index.get(row.id).push(row);
}
const titleKey=value=>normalizeName(String(value||'')).replace(/\s/g,'');
// The game uses a second factory category for newer quest IDs. Imported
// references group both under category 6; ID and title must still match.
const catalogCategory=value=>Number(value)===11?6:Number(value);
function corrections(row){
  if(row?.id===620&&row.code==='F88')return {...row,requirements:{...row.requirements,costs:row.requirements.costs.map(cost=>
    cost.kind==='use-item'&&cost.useItemId===70?{...cost,quantity:2}:cost)}};
  if(row?.id===1138&&row.code==='Fy11')return {...row,requirements:{...row.requirements,costs:row.requirements.costs.map(cost=>
    cost.kind==='resource'&&cost.resource==='bauxite'?{...cost,quantity:1300}:cost)}};
  if(row?.id!==1103||row.code!=='Fy5')return row;
  const req=row.requirements,objectives=req.objectives.map((objective,index)=>index?objective:{...objective,
    constraints:{...objective.constraints,children:objective.constraints.children.map(child=>child.predicate?.kind==='equipment'?
      {...child,predicate:{...child.predicate,selector:{masterIds:[125],type2Ids:[]}}}:child)}});
  const costs=[{kind:'use-item',useItemId:3,label:'开发资材',quantity:60,operation:'consume',timing:'quest-completion'},
    {kind:'equipment',selector:{masterIds:[46],type2Ids:[]},state:{locked:false},label:'九三式水中聴音機',quantity:2,operation:'consume',timing:'quest-completion'},
    {kind:'equipment',selector:{masterIds:[106],type2Ids:[]},state:{locked:false},label:'13号対空電探改',quantity:2,operation:'consume',timing:'quest-completion'}];
  return {...row,requirements:{...req,objectives,costs}};
}
function findOtherReference(live){
  const id=Number(live?.api_no),category=Number(live?.api_category),title=titleKey(live?.api_title);
  if(!Number.isSafeInteger(id)||id<=0||!Number.isSafeInteger(category)||category<=0||
    [2,3,4,8,9,10].includes(category)||!title)return null;
  const match=row=>row.id===id&&(row.category===null||catalogCategory(row.category)===catalogCategory(category))&&titleKey(row.title)===title;
  const reviewed=manual.entries.filter(match);
  if(reviewed.length)return reviewed.length===1?reviewed[0]:null;
  const matches=(index.get(id)||[]).filter(match);
  return matches.length===1?corrections(limitedRequirements(matches[0])):null;
}
module.exports={findOtherReference};
