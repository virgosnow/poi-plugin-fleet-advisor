'use strict';
const {t}=require('../../shared/i18n');
const {applies,recovery}=require('../../recommendation/transport_farming');
module.exports=function transportRecoverySummary(h,{store,scheme,option}){
  if(!applies(option)||!scheme?.ships?.length)return null;
  const reading=recovery(store,scheme);
  return h('div',{className:'paa-resource-guidance'},
    h('p',null,t('继续抵达 A 点：铝土 {min}～{max}',reading)),
    reading.bonus?h('p',null,t('含运输装备加成 +{bonus}',reading)):null);
};
