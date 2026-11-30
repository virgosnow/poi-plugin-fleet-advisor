'use strict';
const {t}=require('../../shared/i18n');
const {estimate}=require('../../domain/routes/saury');
module.exports=function sauryRouteSummary(h,{store,option}){
  const value=estimate(store,option);if(!value)return null;
  const current=value.current===null?t('秋刀鱼库存：未同步'):t('秋刀鱼库存：{count} 条',{count:value.current});
  const possible=value.maximum===null?t('本路线最多 {count} 个已记录渔点',{count:value.opportunities}):
    t('本次后库存范围：{min}～{max} 条',{min:value.current,max:value.maximum});
  return h('div',{className:'paa-resource-guidance',role:'status'},h('p',null,current),h('p',null,possible),
    h('p',null,t('范围假设到达并取得可掉落战果；概率、疲弊和本届结束时间未确认。渔点按 2026 年资料。')));
};
