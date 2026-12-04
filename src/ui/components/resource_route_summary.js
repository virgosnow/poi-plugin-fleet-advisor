'use strict';
const {t}=require('../../shared/i18n');
const resource=require('../../recommendation/resource_routes');
module.exports=function resourceRouteSummary(h,{store,scheme,route,option,ready}){
  if(!option?.resourceGoal)return null;
  let reading=null;
  if(ready&&scheme?.ships?.length&&route)try{reading=resource.estimate(store,scheme,route,option);}catch(_){}
  const kind=option.resourceGoal.kind;
  const reward=kind==='burner'?t('E点：高速建造材 ×1'):kind==='nail'?t('G点：开发资材 ×1'):
    kind==='reconNail'?t('J 点 B 胜以上领取侦察奖励 · 开发资材、弹药或铝'):
    kind==='bucketNail'?t(reading?.extraBucketPossible?'A点：高速修复材 ×1～2；G点：开发资材 ×1':'A点：高速修复材 ×1；G点：开发资材 ×1'):
      reading?.gross?t('O点参考获取：燃油 {fuel}／铝 {bauxite}',reading.gross):null;
  const cost=reading&&Number.isFinite(reading.cost.fuel)&&Number.isFinite(reading.cost.ammo)?
    t('全程补给参考：燃油 {fuel}／弹药 {ammo}；不含修理和补机',{
      fuel:Math.round(reading.cost.fuel),ammo:Math.round(reading.cost.ammo)}):null;
  return h('div',{className:'paa-resource-guidance'},
    reward?h('p',null,reward):null,
    cost?h('p',null,cost):null,
    kind!=='reconNail'&&option.summary?h('p',null,t(option.summary)):null);
};
