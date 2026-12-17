'use strict';
const {gameDescription}=require('../../domain/quests/quest_overview');
const {t}=require('../../shared/i18n');

// The overview already normalizes its description; related task providers
// retain the game's markup. Never translate or synthesize missing game text.
function questTitle(h,title,value,{plain=false,number='',compact=false}={}){
  const description=plain?value:gameDescription(value);
  const icon=description?h('span',{key:'original',className:'paa-quest-original',role:'img','aria-label':t('quest.original'),tabIndex:0,
    'data-quest-description':true,'data-tooltip':description},
    h('svg',{viewBox:'0 0 16 16',width:14,height:14,fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round','aria-hidden':true,focusable:'false'},
      h('circle',{cx:6.5,cy:6.5,r:4.75}),h('path',{d:'M10 10l4.25 4.25'}))):null;
  if(compact)return icon?[title,icon]:title;
  return h('h4',number?{'data-tooltip':t('quest.number',{number}),tabIndex:0}:null,title,icon);
}
module.exports={questTitle};
