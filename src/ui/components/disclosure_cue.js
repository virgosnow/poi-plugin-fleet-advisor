'use strict';
// The enclosing button or native summary owns the interaction and state.
module.exports=h=>h('span',{className:'paa-disclosure-cue','aria-hidden':true},
  h('svg',{viewBox:'0 0 16 16',width:12,height:12,fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round'},
    h('path',{d:'m4 6 4 4 4-4'})));
