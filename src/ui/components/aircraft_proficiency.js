'use strict';
const {t}=require('../../shared/i18n');
require('../i18n/workbench_catalog');

// Draw at display size. Filled bars leave a visible gap even at 1x.
const width=13,height=16;
const badges=[
  null,
  'M5 1h3v14H5z',
  'M3 1h3v14H3z M7 1h3v14H7z',
  'M0 1h3v14H0z M5 1h3v14H5z M10 1h3v14h-3z',
  'M4 1h3l2 14H6z',
  'M2 1h3l2 14H4z M6 1h3l2 14H8z',
  'M0 1h3l2 14H2z M4 1h3l2 14H6z M8 1h3l2 14H10z',
  'M0 2h4l3 6-3 6H0l3-6z M6 2h4l3 6-3 6H6l3-6z'
].map((d,level)=>{
  if(!d)return null;
  const fill=level>=4?'#ffbf13':'#29aaff';
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><path d="${d}" fill="${fill}"/></svg>`;
  return 'data:image/svg+xml,'+encodeURIComponent(svg);
});
function attributes(level){
  if(!Number.isInteger(level)||!badges[level])return null;
  return {className:'paa-aircraft-proficiency',src:badges[level],alt:t('熟练度 {level}',{level}),draggable:false,width,height};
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
