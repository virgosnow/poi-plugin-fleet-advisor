'use strict';
const {t,registerCatalog}=require('../../shared/i18n');
const catalog=require('../i18n/expedition_practice');
registerCatalog('ja',catalog.ja);registerCatalog('zh-TW',catalog.zhTW);registerCatalog('zh-CN',catalog.zhCN);

// Historical completion is separate from a fleet's current expedition.
module.exports=function statusText(summary){
  const running=summary.runningFleets?.length?t('第 {n} 舰队远征中',{n:summary.runningFleets.join('、')}):'';
  if(running&&!summary.monthly)return running;
  const completion=summary.completion==='locked'?'未解锁':summary.completion==='completed'?
    (summary.monthly?(running?'本期曾完成':'本期已完成'):'已完成'):
    summary.completion==='incomplete'?(summary.monthly?(running?'本期尚未完成':'本期未完成'):'未完成'):
      (summary.monthly&&running?'本期完成状态待同步':'完成状态待同步：登录游戏后自动读取');
  return [running,t(completion)].filter(Boolean).join(' · ');
};

// Availability differs from historical completion: ordinary expeditions are
// repeatable, while completed monthly expeditions cannot be sent again yet.
module.exports.availability=function availability(summary,{shortRunning=false}={}){
  if(summary.runningFleets?.length)return shortRunning?t('远征中'):
    t('第 {n} 舰队远征中',{n:summary.runningFleets.join('、')});
  if(summary.monthly&&summary.completion==='completed')return t('本期已完成');
  if(summary.unlocked)return t('可进行');
  return t(summary.completion==='locked'?'待解锁':'待同步');
};
