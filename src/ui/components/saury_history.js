'use strict';
const {t}=require('../../shared/i18n');
const {displayAreas}=require('../../domain/routes/saury');
const {estimateField}=require('../../domain/routes/saury_field_estimate');
module.exports=function sauryHistory(h,{area,history}){
  if(!displayAreas.has(area))return null;
  const field=history?.field||estimateField([],area,Date.now());
  const labels={active:'活跃',low:'偏少',scarce:'稀少',possiblyDepleted:'疑似枯竭',stale:'记录已过期',insufficient:'数据不足'};
  const values={active:4,low:3,scarce:2,possiblyDepleted:1};
  const warning=t('基于最近 48 小时最多 20 次已确认的 A/S 胜结果估算；至少需要 3 次，样本少时区间很宽。装备、战果、渔场恢复和未记录的出击可能影响结果，不能得知真实鱼量或确定当前掉率。');
  const fieldText=history?.error?t('读取失败'):t(labels[field.status]||'数据不足');
  const fieldTip=[t('渔场状态：{status}',{status:fieldText}),warning,t('记录集中在个别渔点时，未必能代表整个海域。'),t('最近 3 次已确认结果均未出鱼时提示疑似枯竭；也可能只是运气不好，并不代表鱼已归零。')].join('\n');
  return h('div',{className:'paa-wb-progress paa-saury-progress paa-saury-field',role:'status',tabIndex:0,
    'aria-label':fieldTip,'data-tooltip':fieldTip},
    h('span',{className:'paa-wb-progress-heading'},t('渔场估算')),
    !history?.error&&values[field.status]?h('span',{className:'paa-saury-level',role:'img','aria-label':fieldText},
      ...[1,2,3,4].map(level=>h('i',{key:level,'data-filled':level<=values[field.status]}))):
      h('span',{className:'paa-wb-progress-unknown','aria-hidden':true}),
    h('span',{className:'paa-wb-progress-value'},fieldText));
};
