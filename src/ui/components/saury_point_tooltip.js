'use strict';
const {t}=require('../../shared/i18n');
module.exports=function sauryPointTooltip(node,point,error){
  const known=!error&&point?.interval,range=known?t('{min}～{max}%',{min:point.interval[0],max:point.interval[1]}):
    error?t('读取失败'):t(point?.stale?'记录已过期':'数据不足');
  return [t('秋刀鱼打捞点'),t('{node} 点近期出鱼率参考：{range}',{node,range}),
    known?t('有效样本 {count} 次；区间为简化统计参考，不保证覆盖当前概率。',{count:point.total}):null,
    !error&&point?.possiblyDepleted?t('最近 3 次已确认结果均未出鱼时提示疑似枯竭；也可能只是运气不好，并不代表鱼已归零。'):null].filter(Boolean).join('\n');
};
