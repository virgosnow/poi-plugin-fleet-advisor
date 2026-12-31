'use strict';
const {t}=require('../../shared/i18n');
const {equipmentTextRef}=require('./equipment_text_alignment');
require('../i18n/workbench_catalog');

// All levels share a centered viewBox. CSS sizes the image with the label.
const width=13,height=16;
const badges=[
  null,
  'M5.25 1h2.5v14h-2.5z',
  'M3 1h2.5v14H3z M7.5 1H10v14H7.5z',
  'M1 1h2.5v14H1z M5.25 1h2.5v14h-2.5z M9.5 1H12v14H9.5z',
  'M4.25 1h2.5l2 14h-2.5z',
  'M2.25 1h2.5l2 14h-2.5z M6.25 1h2.5l2 14h-2.5z',
  'M.25 1h2.5l2 14h-2.5z M4.25 1h2.5l2 14h-2.5z M8.25 1h2.5l2 14h-2.5z',
  'M.5 2h3l3 6-3 6h-3l3-6z M6.5 2h3l3 6-3 6h-3l3-6z'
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
  // Keep font corrections on the lettering alone, never on the rank image.
  const han=item&&/\p{Script=Han}/u.test(item.name);
  const textProps=han?{'data-gear-han':true,ref:equipmentTextRef()}:null;
  const baseline=han?h('span',{className:'paa-gear-baseline','aria-hidden':true}):null;
  if(!badge)return h('span',{...props,...textProps},name,baseline);
  return h('span',props,h('span',{className:'paa-aircraft-name',...textProps},name,baseline),badge);
}
module.exports={icon,dom,slotName};
