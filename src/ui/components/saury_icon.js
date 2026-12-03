'use strict';

// A compact fish silhouette with a distinct tail and high-contrast eye.
function glyph(h){
  return [h('path',{className:'paa-saury-shape',d:'M .16 0 L .77 -.43 L .68 0 L .77 .43 Z M -.82 0 C -.57 -.45 .04 -.50 .41 0 C .04 .50 -.57 .45 -.82 0 Z'}),
    h('circle',{className:'paa-saury-eye',cx:-.45,cy:-.08,r:.13})];
}
function icon(h){
  return h('svg',{className:'paa-saury-icon',viewBox:'-1 -1 2 2',width:18,height:18,'aria-hidden':true},
    h('circle',{className:'paa-saury-badge',r:1}),...glyph(h));
}
module.exports={glyph,icon};
