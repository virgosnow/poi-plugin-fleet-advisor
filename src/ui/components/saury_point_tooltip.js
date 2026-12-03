'use strict';
const {t}=require('../../shared/i18n');
module.exports=function sauryPointTooltip(point,stockFull){
  const title=t('{node} 点',{node:point.node})+' · '+t('秋刀鱼打捞点');
  if(stockFull)return title+'\n'+t('秋刀鱼库存已满，无法继续获得');
  if(!Number.isFinite(point.rate))return title+'\n'+t('数据不足');
  const percent=Math.round(point.rate*100);
  const rate=point.kind==='local'?
    t('近期出鱼率约 {percent}%（{drops}/{total}）',{percent,drops:Math.round(point.rate*point.total),total:point.total}):
    t('S 胜出鱼率约 {percent}%',{percent})+(point.total<30?' · '+t('样本较少'):'');
  return [title,rate,point.possiblyDepleted?t('疑似枯竭'):null].filter(Boolean).join('\n');
};
