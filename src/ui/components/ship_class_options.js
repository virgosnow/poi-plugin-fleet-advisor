'use strict';
// api_ctype from the game master, ordered by the first ship's api_sort_id.
// Class names: https://wikiwiki.jp/kancolle/艦娘名一覧（艦種別）
const domestic={
  2:[
    [66,'神风','神風'],[28,'睦月'],[12,'吹雪'],[1,'绫波','綾波'],[5,'晓','暁','曉'],[10,'初春'],
    [23,'白露'],[18,'朝潮'],[30,'阳炎','陽炎'],[38,'夕云','夕雲'],[54,'秋月'],[22,'岛风','島風'],[101,'松']
  ],
  1:[
    [74,'占守'],[77,'择捉','択捉','擇捉'],[94,'御藏','御蔵','御藏'],[85,'日振'],
    [117,'鹈来','鵜来','鵜來'],[104,'第二号','第二号','第二號']
  ]
};
// Group by original class, so renamed Japanese ships still appear with their sisters.
const overseas={2:new Set([48,61,91,87,82,139,129,81,140]),1:new Set([137,133])};
function classKey(typeId,classId){
  return overseas[typeId]?.has(classId)?'overseas':classId;
}
function classLabel([,cn,ja=cn,tw=ja],locale){
  if(locale==='ja-JP')return ja+'型';
  return locale==='zh-TW'?tw+'級':cn+'级';
}
function shipClassOptions(store,typeId,locale){
  if(!domestic[typeId])return [];
  // Keep sibling filters available even while the search or lock filter is active.
  const owned=new Set();
  for(const ship of Object.values(store?.info?.ships||{})){
    const master=store.const?.$ships?.[ship?.api_ship_id];
    if(Number(master?.api_stype)===typeId)owned.add(classKey(typeId,Number(master.api_ctype)));
  }
  const choices=domestic[typeId].filter(([id])=>owned.has(id))
    .map(entry=>['type:'+typeId+':'+entry[0],classLabel(entry,locale)]);
  if(owned.has('overseas'))choices.push(['type:'+typeId+':overseas',locale==='zh-CN'?'海外舰':'海外艦']);
  return choices;
}
module.exports={shipClassOptions,classKey};
