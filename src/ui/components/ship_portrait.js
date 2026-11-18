'use strict';
const {t}=require('../../shared/i18n');
const labels={small:'小破',medium:'中破',heavy:'大破'};
// Used for owned ships only; enemy portraits have no observed HP state.
module.exports=function shipPortrait(h,row,{tag='div',props={},lazy=false,extra=[],fallbackText}={}){
  const {name='',portrait,normalPortrait,damage}=row,damaged=damage==='medium'||damage==='heavy';
  return h(tag,{...props,'data-damage':damage||undefined},
    h('span',null,fallbackText??name.slice(0,2)),
    portrait?h('img',{key:portrait,src:portrait,alt:'',draggable:false,...lazy?{loading:'lazy',decoding:'async'}:{},
      onError:event=>{const image=event.currentTarget;
        if(damaged&&normalPortrait&&portrait!==normalPortrait&&!image.dataset.normalFallback){image.dataset.normalFallback='true';image.src=normalPortrait;}
        else image.style.display='none';}}):null,
    damaged?h('span',{className:'paa-portrait-smoke','aria-hidden':true}):null,
    labels[damage]?h('span',{className:'paa-portrait-damage','data-damage':damage,role:'img','aria-label':t(labels[damage])},t(labels[damage])):null,...extra);
};
