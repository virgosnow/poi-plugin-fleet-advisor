'use strict';
const {rewards}=require('../../domain/routes/node_rewards');
const {t}=require('../../shared/i18n');
const amount=({resource,min,max})=>t('map.reward.'+resource)+' +'+(min===max?min:min+'～'+max);

// A single range per resource, across all successful outcomes at this node.
function rewardLines(area,node){
  if(!['item','resources','airRecon'].includes(node?.kind))return [];
  const reward=rewards[area]?.[node.id];
  if(!reward)return [];
  if(!reward.groups)return (reward.both||[reward]).map(amount);
  const ranges=new Map();
  for(const {drops} of reward.groups){
    for(const [resource,min,max=min] of drops){
      const prior=ranges.get(resource);
      ranges.set(resource,{resource,min:Math.min(min,prior?.min??min),max:Math.max(max,prior?.max??max)});
    }
  }
  return Array.from(ranges.values(),amount);
}
module.exports={rewardLines};
