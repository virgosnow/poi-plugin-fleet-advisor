'use strict';
const {rewards}=require('../../domain/routes/node_rewards');
const {t}=require('../../shared/i18n');
const label=(key,values)=>t('map.reward.'+key,values);
const amount=(resource,min,max=min)=>label(resource)+' +'+(min===max?min:min+'～'+max);

// Keep the SVG hover text, keyboard label and open node card in sync.
function rewardLines(area,node){
  if(!['item','resources','airRecon'].includes(node?.kind))return [];
  const reward=rewards[area]?.[node.id];
  if(!reward)return [];
  if(reward.groups)return [
    ...reward.groups.map(({label:key,drops})=>label(key)+' · '+drops.map(drop=>amount(...drop)).join(' / ')),
    label(reward.note)
  ];
  if(reward.both)return [
    ...reward.both.map(({resource,min,max,drum,landing})=>amount(resource,min,max)+' · '+label('portBonus',{drum,landing})),
    label('port')
  ];
  const {resource,min,max,extra,drum,landing}=reward;
  const lines=[amount(resource,min,max)+(reward.base?' · '+label('base'):'')];
  if(extra)lines.push(label(extra));
  else if(landing)lines.push(label('bonus',{drum,landing})+(drum%1?' · '+label('floor'):''));
  else if(drum)lines.push(label('drums',{drum}));
  else if(min!==max)lines.push(label('landing'));
  return lines;
}
module.exports={rewardLines};
