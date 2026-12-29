'use strict';
const {t}=require('../../shared/i18n');
require('../i18n/workbench_catalog');

// One self-contained vector per rank, shared by the cards and DOM tooltips.
const badges=[null,...[1,2,3,4,5,6,7].map(level=>{
  const gold=level>=4,count=gold?level-3:level;
  const [light,base,edge]=gold?['#fff6ac','#ffc331','#955d07']:['#cef4ff','#60baff','#24669d'];
  const d=level===7?'M1 3h6l7 13-7 13H1l7-13z M12 3h6l7 13-7 13h-6l7-13z':
    Array.from({length:count},(_,i)=>{
      const x=2*i-count+1;
      return gold?`M${8+3.5*x} 2h5l5 28h-5z`:`M${10+4*x} 2h6v28h-6z`;
    }).join('');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 26 32"><linearGradient id="g" x2="0" y2="1"><stop stop-color="${light}"/><stop offset=".35" stop-color="${base}"/><stop offset="1" stop-color="${light}"/></linearGradient><path d="${d}" fill="url(#g)" stroke="${edge}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
  return 'data:image/svg+xml,'+encodeURIComponent(svg);
})];
function attributes(level){
  if(!Number.isInteger(level)||!badges[level])return null;
  return {className:'paa-aircraft-proficiency',src:badges[level],alt:t('熟练度 {level}',{level}),draggable:false,width:13,height:16};
}
function icon(h,level){
  const props=attributes(level);
  return props?h('img',props):null;
}
function dom(doc,level){
  const props=attributes(level);
  return props?Object.assign(doc.createElement('img'),props):null;
}
function slotName(h,item,empty,props){
  const {improvement,proficiency}=item?.displayTitle||{};
  const name=item?item.name+(improvement>0?` ★${improvement}`:''):empty;
  const badge=icon(h,proficiency);
  return h('span',props,badge?h('span',{className:'paa-aircraft-name'},name):name,badge);
}
module.exports={icon,dom,slotName};
