'use strict';
const {t}=require('../../shared/i18n');
const {recommendedAreas}=require('../../domain/routes/saury');
module.exports=function sauryHistory(h,{area,history}){
  if(!recommendedAreas.has(area))return null;
  const points=history?.points||[];
  return h('section',{className:'paa-resource-guidance','aria-label':t('秋刀鱼出鱼记录')},
    h('strong',null,t('秋刀鱼出鱼记录')),
    history?.error?h('p',null,t('记录读取或保存失败')):!points.length?h('p',null,t('数据不足：尚无本机记录。')):
      h('ul',null,...points.map(row=>h('li',{key:row.node},
        t('{node} 点：已确认 {known} 次，出鱼 {drops} 次，共 {fish} 条',{node:row.node,known:row.known,drops:row.drops,fish:row.fish}),
        row.recent?'；'+t('最近 {count} 次出鱼 {drops} 次',{count:row.recent,drops:row.recentDrops}):'',
        '；',row.trend==='insufficient'?t('疲弊趋势：数据不足'):row.trend==='lower'?t('疲弊趋势：近期出鱼偏少'):t('疲弊趋势：未见明显下降'),
        row.known!==row.observations?'；'+t('{count} 次结果未确认',{count:row.observations-row.known}):''))),
    h('p',null,t('趋势仅比较同一点最近两组各 10 次已确认战斗，样本有限；装备、战果和时间均可能影响结果，不代表真实疲弊程度或剩余数量。记录从启用插件后开始，可能不完整。')));
};
