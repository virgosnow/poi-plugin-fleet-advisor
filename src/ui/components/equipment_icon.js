'use strict';
const {equipmentTooltip,equipmentTooltipProps}=require('../models/presentation_model');
const {t}=require('../../shared/i18n');
// The panel owns the delayed tooltip for all equipment icons and controls.
module.exports=function createEquipmentIcon(React){
  const h=React.createElement;
  return function EquipmentIcon({item,focusable=true,notes,showName=false}){
    const tooltip=equipmentTooltip(item);
    return h('span',{className:'paa-equipment-icon'+(item.extra?' is-expansion':''),
      ...equipmentTooltipProps(item,notes),'aria-label':tooltip,tabIndex:focusable?0:undefined},
      h('span',{'aria-hidden':true,hidden:!!item.icon},item.name.slice(0,2)),
      item.icon?h('img',{key:item.icon,src:item.icon,alt:'',draggable:false,
        onLoad:e=>{e.currentTarget.style.display='';if(e.currentTarget.previousElementSibling)e.currentTarget.previousElementSibling.hidden=true;},
        onError:e=>{e.currentTarget.style.display='none';if(e.currentTarget.previousElementSibling)e.currentTarget.previousElementSibling.hidden=false;}}):null,
      item.extra?h('small',{'aria-hidden':true},t('增')):null,
      showName?h('span',{className:'paa-equipment-icon-name','aria-hidden':true},item.name):null);
  };
};
