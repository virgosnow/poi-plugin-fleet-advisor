'use strict';
const {t}=require('../../shared/i18n');
const {nodes,inventory}=require('../../domain/routes/saury');
const {icon:sauryIcon}=require('./saury_icon');
const {estimateField}=require('../../domain/routes/saury_field_estimate');
module.exports=function sauryHistory(h,{area,history,store}){
  const current=inventory(store),stock=current===null?t('秋刀鱼库存：未同步'):t('秋刀鱼库存：{count} 条',{count:current});
  const heading=h('span',{className:'paa-wb-progress-heading'},sauryIcon(h),t('秋刀鱼'));
  if(!nodes[area]?.length)return h('div',{className:'paa-wb-progress paa-saury-field-empty',role:'status',tabIndex:0,'data-tooltip':stock},heading,h('span',null,t('本海域暂无已确认的秋刀鱼打捞点')));
  const field=history?.field||estimateField([],area,Date.now());
  const labels={active:'活跃',low:'偏少',scarce:'稀少',possiblyDepleted:'疑似枯竭',assumedUnfished:'观察中',observing:'观察中'};
  const values={active:4,low:3,scarce:2,possiblyDepleted:1,assumedUnfished:4,observing:field.earlyLevel};
  const fieldText=history?.error?t('读取失败'):t(labels[field.status]||'数据不足');
  const points=new Map((history?.points||[]).map(point=>[point.node,point]));
  const fieldTip=[stock,
    t('本海域本机已记录渔获'),...(history?.error?[t('记录读取或保存失败')]:(nodes[area]||[]).map(node=>{
      const point=points.get(node);
      return !point?t('{node} 点：暂无记录',{node}):!point.known?t('{node} 点：结果未确认',{node}):
        t('{node} 点：{count} 条',{node,count:point.fish});
    }))].join('\n');
  return h('div',{className:'paa-wb-progress paa-saury-progress paa-saury-field',role:'status',tabIndex:0,
    'aria-label':t('渔场状态：{status}',{status:fieldText})+'\n'+fieldTip,'data-tooltip':fieldTip},
    heading,
    !history?.error&&values[field.status]?h('span',{className:'paa-saury-level','data-status':field.status,role:'img','aria-label':fieldText},
      ...[1,2,3,4].map(level=>h('i',{key:level,'data-filled':level<=values[field.status]}))):
      h('span',{className:'paa-wb-progress-unknown','aria-hidden':true}),
    h('span',{className:'paa-wb-progress-value'},fieldText));
};
