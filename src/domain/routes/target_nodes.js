'use strict';
const {remainingTransport}=require('./map_gauge');
const guides=require('../../../data/normal_route_guides.json').maps;
// Authored resource objectives may end at different safe return points.
// Keep a stable symbolic target for queries while walking the real nodes.
function targetNodes(area,target,bossNodes){
  if(target==='boss')return bossNodes||[];
  const guide=guides[`${area}:${target}`];
  return guide?.category==='resource'&&Array.isArray(guide.targetNodes)?guide.targetNodes:[target];
}
function targetPhase(area,target){
  return target!=='boss'&&guides[`${area}:${target}`]?.phase==='gimmick'?'gimmick':undefined;
}
const unlocks=Object.entries(guides).filter(([,g])=>g.phase==='gimmick'&&g.unlock)
  .map(([key,g])=>({key,area:key.split(':')[0],target:g.target,...g.unlock}));
function unlockGoal(area,target){
  return unlocks.find(g=>g.area===area&&g.target===target);
}
// A fresh combat gauge alone does not prove its boss is accessible. Prefer the
// missing prerequisite for planning only, never rewrite the observed gauge.
function pendingUnlock(area,store){
  if(!store?.mapUnlocks)return;
  const row=store.info?.maps?.[Number(area.replace('-',''))];
  if(!row)return;
  // Map data can still show the completed transport bar before the next gauge.
  const fresh=row.api_gauge_type===1&&row.api_defeat_count===0&&row.api_required_defeat_count>0;
  return unlocks.find(g=>g.area===area&&!store.mapUnlocks[g.key]&&(
    fresh&&g.gauge===row.api_gauge_num||
    row.api_gauge_num===g.gauge-1&&remainingTransport(store,area,'gauge'+row.api_gauge_num)===0));
}
module.exports={targetNodes,targetPhase,unlocks,unlockGoal,pendingUnlock};
