'use strict';
const {limitedIds}=require('./other_limited');

// Only instructions checked against the complete task text belong here. Other
// imports can omit conditions or have incorrect quantities; keep their text.
const reviewed=new Set([641,643,645,646,648,649,650,651,652,653,657,658,660,661,662,663,664,665,667,669,
  674,675,676,677,679,680,681,682,688,689,690,1103,1105,1107,1111,1113,1112,1114,1115,1116,
  1120,1130,1131,1151,1162,1164,
  614,615,616,620,621,622,623,626,627,628,629,630,631,632,633,636,637,638,639,642,644,647,
  654,656,659,666,668,670,671,672,673,678,683,684,685,686,687,691,692,693,694,695,696,698,
  1101,1102,1104,1106,1108,1109,1117,1118,1123,1127,1128,1129,1132,1133,1134,1137,1138,1139,
  1140,1141,1142,1143,1145,1148,1152,1153,1154,1155,1158,1159,1160,1161,1163]);
const actionOnly=new Set([501,502,503,504,601,602,603,604,605,606,607,608,609,610,611,612,613,617,618,619,
  624,625,634,635,701,702,703,704,1166,1167]);
const modernization={705:'用航空母舰 ×5 同时改修正规或装甲空母',714:'用驱逐舰 ×3 同时改修驱逐舰',
  715:'用轻巡 ×3 同时改修驱逐舰',716:'用轻巡级 ×3 同时改修轻巡级',717:'用重巡级 ×3 同时改修轻巡级',
  718:'用轻巡级 ×3 同时改修最上型',719:'用重巡级 ×4 同时改修最上型',
  706:'用驱逐舰 ×5 同时改修海防舰',707:'用轻巡 ×3 同时改修驱逐舰',708:'用驱逐舰 ×5 同时改修海防舰',
  709:'用川内型轻巡 ≥3 艘同时改修吹雪型',710:'用睦月型驱逐舰 ×4 同时改修驱逐舰',
  711:'用吹雪型驱逐舰 ×5 同时改修绫波型',712:'用轻巡 ×4 同时改修重巡级',
  713:'用轻空母 ×5 同时改修正规空母',720:'用重巡级 ≥3 艘同时改修夕云型'};
const retained=new Set([621,672,678,1139,1148]);

function structuredOther(task){
  const req=task?.otherReference?.requirements;
  if(!req)return null;
  if(task.id===1170&&task.otherReference.code==='F143'&&Array.isArray(req.operations)&&Array.isArray(req.prepare))return {costs:[
    {kind:'use-item',useItemId:3,label:'开发资材',quantity:36,operation:'prepare',consumptionUnknown:true},
    {kind:'resource',resource:'ammo',label:'弹药',quantity:750,operation:'prepare',consumptionUnknown:true},
    {kind:'use-item',useItemId:4,label:'改修资材',quantity:8,operation:'prepare',consumptionUnknown:true}]};
  if(task.id===655&&task.otherReference.code==='Fy3'&&Array.isArray(req.objectives))return {costs:[
    {kind:'resource',resource:'fuel',label:'燃料',quantity:1500,operation:'consume'},
    {kind:'resource',resource:'steel',label:'钢材',quantity:1500,operation:'consume'},
    {kind:'resource',resource:'bauxite',label:'铝土',quantity:1500,operation:'consume'}]};
  if(actionOnly.has(task.id)&&task.goals?.length===1&&req.costs?.length===0&&!req.unresolved?.length)
    return {costs:[],actionOnly:true};
  if(!reviewed.has(task.id)&&!modernization[task.id]&&!limitedIds.has(task.id)||!Array.isArray(req.costs)||req.unresolved?.length)return null;
  const costs=req.costs.filter(cost=>cost.operation!=='discard'&&cost.kind!=='ship').map(cost=>
    retained.has(task.id)&&cost.placement?.role==='secretary'?{...cost,retained:true,state:{...cost.state,locked:undefined}}:cost);
  if(costs.some(cost=>!['equipment','use-item','resource'].includes(cost.kind)||
    !['consume','convert','prepare','equip'].includes(cost.operation)||
    !Number.isSafeInteger(cost.quantity)||cost.quantity<1||!cost.label))return null;
  return {costs,actionOnly:false,modernization:modernization[task.id]};
}
module.exports={structuredOther};
