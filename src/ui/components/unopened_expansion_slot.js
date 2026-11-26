'use strict';
require('../shared_catalog');

// Use the same slot, icon and name columns as an available equipment slot.
module.exports=function unopenedExpansionSlot(h,t){
  return h('div',{className:'paa-wb-gear paa-wb-gear-unopened'},
    h('span',{className:'paa-wb-slot-label'},t('增')),
    h('span',{className:'paa-equipment-icon is-expansion paa-wb-lock-icon','aria-hidden':true},
      h('svg',{viewBox:'0 0 16 16',width:14,height:14,fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round'},
        h('rect',{x:3.5,y:7,width:9,height:7,rx:1.5}),
        h('path',{d:'M5.5 7V5a2.5 2.5 0 0 1 5 0v2M8 10v1.5'}))),
    h('span',{className:'paa-wb-gear-name'},t('未开启')));
};
