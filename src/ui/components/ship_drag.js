'use strict';
// The preview lives outside the workbench to avoid clipping while dragging.
// Freeze the rendered styles (including container-query results) so moving it
// there does not change the card layout. Pseudo-elements such as attribute
// separators and portrait sparkles need their own copied rules.
const visualProperties=`display visibility position box-sizing width height min-width min-height max-width max-height
  top right bottom left z-index flex flex-direction flex-wrap flex-grow flex-shrink flex-basis align-items align-self
  align-content justify-content justify-items justify-self order gap row-gap column-gap grid-template-columns
  grid-template-rows grid-template-areas grid-auto-columns grid-auto-rows grid-auto-flow grid-column-start
  grid-column-end grid-row-start grid-row-end margin-top margin-right margin-bottom margin-left padding-top
  padding-right padding-bottom padding-left border-top border-right border-bottom border-left border-radius outline
  background color opacity box-shadow font-family font-size font-style font-weight font-stretch font-variant-numeric
  line-height letter-spacing text-align text-shadow text-transform text-overflow text-decoration white-space overflow
  overflow-x overflow-y overflow-wrap word-break vertical-align object-fit object-position image-rendering transform
  transform-origin clip-path filter fill fill-opacity stroke stroke-width stroke-opacity vector-effect aspect-ratio
  contain container-name container-type isolation cursor pointer-events touch-action user-select appearance content`.split(/\s+/);
function copyVisualStyles(source,clone,win,doc){
  if(typeof source.querySelectorAll!=='function'||typeof clone.querySelectorAll!=='function')return ()=>{};
  const originals=[source,...source.querySelectorAll('*')],copies=[clone,...clone.querySelectorAll('*')];
  if(originals.length!==copies.length)return ()=>{};
  const declarations=style=>visualProperties.map(name=>{const value=style.getPropertyValue(name);return value?`${name}:${value};`:'';}).join('');
  const rules=[],scroll=[];
  originals.forEach((original,index)=>{
    const copy=copies[index],style=win.getComputedStyle(original);
    copy.style.cssText=declarations(style);
    copy.style.setProperty('animation','none');copy.style.setProperty('transition','none');
    // Descendants can explicitly opt back into hit testing even when their
    // parent is pointer-events:none; the preview must never intercept drops.
    copy.style.setProperty('pointer-events','none','important');
    if(original.scrollTop||original.scrollLeft)scroll.push([copy,original.scrollTop,original.scrollLeft]);
    for(const pseudo of ['::before','::after']){
      const detail=win.getComputedStyle(original,pseudo),content=detail.getPropertyValue('content');
      if(!content||content==='none'||content==='normal')continue;
      copy.setAttribute('data-paa-ghost-style',String(index));
      rules.push(`:is(.paa-drag-ghost,.paa-drag-ghost *)[data-paa-ghost-style="${index}"]${pseudo}{${declarations(detail)}animation:none;transition:none;pointer-events:none!important}`);
    }
  });
  if(rules.length){const sheet=doc.createElement('style');sheet.textContent=rules.join('\n');clone.appendChild(sheet);}
  return ()=>{for(const [node,top,left] of scroll){node.scrollTop=top;node.scrollLeft=left;}};
}
// Pointer-based drag keeps interactive controls clickable and previews the swap.
module.exports=function shipDrag(root,onSwap,disabled=false){
  if(!root||disabled)return ()=>{};
  const document=root.ownerDocument,window=document.defaultView;
  let drag=null;
  const clear=()=>{if(!drag)return;drag.ghost?.remove();drag.card.classList.remove('is-dragging');root.classList.remove('is-ship-dragging');
    root.querySelectorAll('.is-drop-target').forEach(x=>x.classList.remove('is-drop-target'));drag=null;};
  const down=e=>{
    const card=e.target.closest('[data-fleet-slot]');
    if(e.button!==0||!card||!root.contains(card)||card.dataset.empty==='true'||e.target.closest('button,input,select,textarea,a,summary'))return;
    drag={card,index:Number(card.dataset.fleetSlot),x:e.clientX,y:e.clientY,
      lastX:e.clientX,lastY:e.clientY,rect:card.getBoundingClientRect(),pointer:e.pointerId,target:null};
  };
  const updateTarget=()=>{
    if(!drag?.ghost)return;
    const over=document.elementFromPoint(drag.lastX,drag.lastY)?.closest('[data-fleet-slot]');
    root.querySelectorAll('.is-drop-target').forEach(x=>x.classList.remove('is-drop-target'));
    drag.target=over&&root.contains(over)&&over!==drag.card&&over.dataset.empty!=='true'?Number(over.dataset.fleetSlot):null;
    if(drag.target!==null)over.classList.add('is-drop-target');
    drag.hint.textContent=drag.target===null?'拖动调整顺序':`与第 ${drag.target+1} 位交换`;
  };
  const move=e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    drag.lastX=e.clientX;drag.lastY=e.clientY;
    if(!drag.ghost&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;
    e.preventDefault();
    if(!drag.ghost){
      // Preserve the grab offset even if the page scrolled since pointerdown.
      const rect=drag.rect,ghost=drag.card.cloneNode(true);
      ghost.classList.add('paa-drag-ghost');ghost.setAttribute('aria-hidden','true');
      const restoreScroll=copyVisualStyles(drag.card,ghost,window,document);
      const page=root.closest('.paa');
      if(page?.dataset?.windowsFont)ghost.setAttribute('data-windows-font',page.dataset.windowsFont);
      if(page?.lang)ghost.setAttribute('lang',page.lang);
      // The floating copy lives outside .paa, so closed disclosure styles do
      // not apply. Remove only collapsed stats; keep expanded stats visible.
      ghost.querySelectorAll('.paa-fleet-ship-stats').forEach(stats=>{
        const disclosure=stats.closest('.paa-collapse');
        if(disclosure?.dataset.open!=='true')disclosure?.remove();
      });
      ghost.querySelectorAll('[id]').forEach(x=>x.removeAttribute('id'));
      Object.assign(ghost.style,{position:'fixed',width:rect.width+'px',height:rect.height+'px',left:rect.left+'px',top:rect.top+'px',pointerEvents:'none',zIndex:'2147483000',borderColor:'var(--paa-accent)',boxShadow:'0 18px 38px #0006',opacity:'.97'});
      const style=window.getComputedStyle(page);for(const name of ['bg','card','line','text','muted','accent','soft','good','bad'])ghost.style.setProperty('--paa-'+name,style.getPropertyValue('--paa-'+name));
      const hint=document.createElement('span');hint.className='paa-drag-hint';ghost.appendChild(hint);
      document.body.appendChild(ghost);restoreScroll();drag.ghost=ghost;drag.hint=hint;drag.card.classList.add('is-dragging');root.classList.add('is-ship-dragging');
    }
    drag.ghost.style.transform=`translate(${e.clientX-drag.x}px,${e.clientY-drag.y}px) rotate(1deg)`;
    updateTarget();
  };
  const up=e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    // Scroll events may still be queued when the pointer is released.
    drag.lastX=e.clientX;drag.lastY=e.clientY;updateTarget();
    const {index,target}=drag;clear();if(target!==null)onSwap(index,target);
  };
  const key=e=>{if(e.key==='Escape')clear();};
  // Capture nested scrolling too; the pointer can stay still while cards move.
  window.addEventListener('scroll',updateTarget,true);
  root.addEventListener('pointerdown',down);window.addEventListener('pointermove',move,{passive:false});window.addEventListener('pointerup',up);window.addEventListener('pointercancel',clear);window.addEventListener('blur',clear);window.addEventListener('keydown',key);
  return ()=>{clear();window.removeEventListener('scroll',updateTarget,true);root.removeEventListener('pointerdown',down);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',clear);window.removeEventListener('blur',clear);window.removeEventListener('keydown',key);};
};
module.exports.copyVisualStyles=copyVisualStyles;
