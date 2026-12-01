'use strict';
const {t}=require('../../shared/i18n');
const {estimate,inventory,recommendedAreas}=require('../../domain/routes/saury');
module.exports=function sauryRouteSummary(h,{store,option,area}){
  const value=estimate(store,option);
  if(!value&&!recommendedAreas.has(area))return null;
  const current=value?.current??inventory(store);
  const currentText=current===null?t('秋刀鱼库存：未同步'):t('秋刀鱼库存：{count} 条',{count:current});
  const forecast=value?(value.maximum===null?t('本路线最多 {count} 个已记录渔点',{count:value.opportunities}):
    t('本次后库存范围：{min}～{max} 条',{min:value.current,max:value.maximum})):null;
  const tooltip=[currentText,forecast,forecast?t('范围假设到达并取得可掉落战果；概率、疲弊和本届结束时间未确认。渔点按 2026 年资料。'):null].filter(Boolean).join('\n');
  return h('div',{className:'paa-wb-progress paa-saury-progress',role:'status',tabIndex:0,'aria-label':tooltip,'data-tooltip':tooltip},
    h('span',{className:'paa-wb-progress-heading'},t('持有秋刀鱼')),
    current===null?h('span',{className:'paa-wb-progress-unknown','aria-hidden':true}):
      h('progress',{max:99,value:Math.min(99,current),'aria-label':currentText}),
    h('span',{className:'paa-wb-progress-value'},current===null?t('未同步'):t('{count} / 99 条',{count:current})));
};
