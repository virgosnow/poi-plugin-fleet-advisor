'use strict';
const {t}=require('../../shared/i18n');
require('../i18n/readability');
const questDisplay=require('../i18n/quest_display');
const resourceIcon=require('./resource_icon');
const {equipmentIconUrl,equipmentMasterItem,equipmentTooltipProps}=require('../models/presentation_model');
const {rewardItemId}=require('../models/reward_inventory');
const {portraitUrl}=require('../../application/models/portrait');

function inventoryTooltip(title,id){
  return {'data-tooltip':title,'data-tooltip-content':JSON.stringify({kind:'reward-item',title,rewardItemId:id,sections:[]})};
}

// Shared visual presentation; all known rewards are immediately visible.
module.exports=(React,{resolveShipPortrait=portraitUrl}={})=>{
  const h=React.createElement,ResourceIcon=resourceIcon(React);
  return function questRewards(task,state,lookup){
    const {resources,fixed,choices,reference,shipBonus}=task.rewards;
    const itemView=(item,key)=>{
      const ship=item.kind===11&&Number.isSafeInteger(Number(item.id))&&Number(item.id)>0;
      const portrait=ship?resolveShipPortrait(state,Number(item.id)):null;
      const equipmentId=item.equipmentMasterId??(item.kind===12?item.id:null);
      const master=equipmentId?state?.const?.$equips?.[equipmentId]:item.kind?null:lookup?.(item.name);
      let equipment=master?equipmentMasterItem(master,{api_level:item.level||0,...equipmentId?{api_slotitem_id:equipmentId}:{}},0,null,state?.const?.$equipTypes):null;
      if(equipment&&item.equipmentMasterId)equipment={...equipment,name:questDisplay.reward(item),tooltip:questDisplay.reward(item),displayTitle:null};
      // A name-only master record is not evidence that every stat is zero.
      if(equipment&&!['api_houg','api_raig','api_baku','api_tyku','api_tais','api_saku','api_houm','api_houk','api_souk','api_leng','api_distance'].some(key=>master[key]!==undefined&&Number.isFinite(Number(master[key]))))
        equipment={...equipment,stats:undefined};
      const useItemId=!equipment&&!equipmentId&&!item.rewardType?rewardItemId(item,state):null;
      const tooltip=ship?{'data-tooltip':questDisplay.reward(item)}:equipment?equipmentTooltipProps(equipment):equipmentId?equipmentTooltipProps({name:questDisplay.reward(item),masterId:equipmentId}):
        useItemId?inventoryTooltip(questDisplay.reward(item),useItemId):{};
      const icon=equipmentIconUrl(item.iconType??master?.api_type?.[3]);
      const symbol=item.rewardType||item.kind===14?h('svg',{width:15,height:15,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
        item.kind===14?h('path',{d:'M5 12V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7M3 12h18v6H3zM5 18v3m14-3v3'}):
        item.rewardType==='ranking'?h('path',{d:'M12 3l2.5 5.1 5.6.8-4.1 4 .9 5.6-4.9-2.6-4.9 2.6.9-5.6-4.1-4 5.6-.8L12 3z'}):h('path',{d:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM17 14v6m-3-3h6'})):null;
      const shipIcon=ship?h('span',{className:'paa-reward-ship-icon','aria-hidden':true},h('svg',{viewBox:'0 0 24 16',fill:'currentColor'},h('path',{d:'M2 7h20l-3 5H6L2 7zm5-4h7v3H7z'})),portrait?h('img',{src:portrait,alt:'',draggable:false,onError:event=>{event.currentTarget.style.display='none';}}):null):null;
      return h('span',{className:'paa-overview-reward-item',key,...tooltip,...tooltip['data-tooltip']?{tabIndex:0,'data-tooltip-instant':true}:{}},shipIcon|| (icon?h('img',{src:icon,alt:'',draggable:false,onError:event=>{event.currentTarget.style.display='none';}}):symbol|| (useItemId||resourceIcon.resourceSource(item.name)?h(ResourceIcon,{name:item.name,itemId:useItemId,size:15}):null)),
        h('span',null,questDisplay.reward(item),item.level?` ★${item.level}`:'',item.rewardType?` +${item.count}`:` ×${item.count}`));};
    const hasDetails=fixed.length>0||choices.length>0||shipBonus||!reference;
    return h('div',{className:'paa-overview-rewards','aria-label':t('报酬')},h('span',{className:'paa-quest-row-label'},t('报酬')),h('div',{className:'paa-overview-reward-summary','data-has-details':Boolean(hasDetails)},
      hasDetails?h('div',{className:'paa-overview-reward-details'},
        fixed.length?h('div',{className:'paa-overview-reward-choice'},h('span',null,t('readability.fixedRewards')),
          h('div',{className:'paa-overview-reward-items'},...fixed.map(itemView))):null,
        ...choices.map((group,index)=>h('div',{key:index,className:'paa-overview-reward-choice'},h('span',null,t('任选其一')+(choices.length>1?` ${index+1}`:'')),
          h('div',{className:'paa-overview-reward-items'},...group.map(itemView)))),
        shipBonus&&!fixed.some(item=>item.kind===11)?h('span',{className:'paa-overview-rewards-unknown'},t('舰娘报酬详情以游戏为准')):null,
        !reference&&!choices.length&&!shipBonus?h('span',{className:'paa-overview-rewards-unknown'},t('其他报酬以游戏为准')):null):null,
      h('div',{className:'paa-overview-reward-resources'},resources===null?h('span',{className:'paa-overview-rewards-unknown'},t('资源报酬待同步')):
        resources.length?[h('span',{key:'label',className:'paa-overview-resources-label'},t('readability.resourceRewards')),h('div',{key:'list',className:'paa-overview-reward-list'},...resources.map(row=>{
          const id=rewardItemId(row,state);
          return h('span',{key:row.name,className:'paa-overview-reward','aria-label':`${t(row.name)} ${row.amount}`,
            ...(id?{...inventoryTooltip(t(row.name),id),tabIndex:0,'data-tooltip-instant':true}:{})},
            h(ResourceIcon,{name:row.name,itemId:id,size:15}),h('span',null,row.amount.toLocaleString()));
        }))]:
          h('span',{className:'paa-overview-rewards-unknown'},t('无资源报酬')))));
  };
};
