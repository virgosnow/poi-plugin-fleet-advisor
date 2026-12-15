'use strict';

// A manual popover escapes the grid's scroll clip without leaving the card's
// theme, locale, zoom, container queries or pseudo-element styling behind.
function preview(root,drag){
  const {card,rect,zoom}=drag,ghost=card.cloneNode(true);
  ghost.classList.add('paa-drag-ghost');
  ghost.setAttribute('aria-hidden','true');ghost.setAttribute('inert','');
  for(const key of ['id','data-fleet-slot','data-ship-id','data-attribute-motion'])ghost.removeAttribute(key);
  ghost.querySelectorAll('.paa-collapse[data-open=false],.paa-mechanism-measure,.paa-mechanism-popover').forEach(node=>node.remove());
  ghost.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
  Object.assign(ghost.style,{left:rect.left/zoom+'px',top:rect.top/zoom+'px',width:rect.width/zoom+'px',height:rect.height/zoom+'px',
    transformOrigin:`${(drag.x-rect.left)/zoom}px ${(drag.y-rect.top)/zoom}px`});
  const hint=root.ownerDocument.createElement('span');hint.className='paa-drag-hint';ghost.appendChild(hint);
  const scroll=[];
  for(const selector of ['.paa-fleet-ship-heading','.paa-wb-gears']){
    const source=card.querySelector(selector);
    if(source&&(source.scrollTop||source.scrollLeft))scroll.push([ghost.querySelector(selector),source.scrollTop,source.scrollLeft]);
  }
  if(ghost.showPopover)ghost.setAttribute('popover','manual');
  root.appendChild(ghost);ghost.showPopover?.();
  for(const [copy,top,left] of scroll){copy.scrollTop=top;copy.scrollLeft=left;}
  drag.ghost=ghost;drag.hint=hint;
  card.classList.add('is-dragging');root.classList.add('is-ship-dragging');
}

module.exports=function shipDrag(root,onSwap,disabled=false){
  if(!root||disabled)return ()=>{};
  const document=root.ownerDocument,window=document.defaultView;
  let drag=null,frame=null;
  const clear=()=>{
    if(!drag)return;
    if(frame!==null){window.cancelAnimationFrame(frame);frame=null;}
    drag.ghost?.remove();drag.target?.classList.remove('is-drop-target');
    drag.card.classList.remove('is-dragging');root.classList.remove('is-ship-dragging');drag=null;
  };
  const down=e=>{
    const card=e.target.closest('[data-fleet-slot]');
    if(drag||e.button!==0||!card||!root.contains(card)||card.dataset.empty==='true'||e.target.closest('button,input,select,textarea,a,summary'))return;
    // Keep viewport coordinates from pointerdown even if the grid scrolls
    // before the first frame. CSS lengths inside the grid use its own zoom.
    drag={card,index:Number(card.dataset.fleetSlot),x:e.clientX,y:e.clientY,pointer:e.pointerId,
      rect:card.getBoundingClientRect(),zoom:card.currentCSSZoom||1,active:false};
  };
  const targetAt=(x,y)=>{
    const over=document.elementFromPoint(x,y)?.closest('[data-fleet-slot]');
    return over&&root.contains(over)&&over!==drag.card&&over.dataset.empty!=='true'?over:null;
  };
  const paint=()=>{
    frame=null;
    if(!root.isConnected||!root.contains(drag.card)){clear();return;}
    const {lastX,lastY,x,y,zoom}=drag,target=targetAt(lastX,lastY);
    if(!drag.ghost)preview(root,drag);
    drag.ghost.style.transform=`translate(${(lastX-x)/zoom}px,${(lastY-y)/zoom}px) rotate(1deg)`;
    if(target===drag.target)return;
    drag.target?.classList.remove('is-drop-target');drag.target=target;
    target?.classList.add('is-drop-target');
    drag.hint.textContent=target?`与第 ${Number(target.dataset.fleetSlot)+1} 位交换`:'拖动调整顺序';
  };
  const schedule=()=>{if(drag?.active&&frame===null)frame=window.requestAnimationFrame(paint);};
  const move=e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    if(!drag.active&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;
    e.preventDefault();drag.active=true;drag.lastX=e.clientX;drag.lastY=e.clientY;schedule();
  };
  const up=e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    // Release can precede both the first preview and a queued scroll event.
    const {index,card,active}=drag;
    const target=active&&root.contains(card)&&Number(card.dataset.fleetSlot)===index&&targetAt(e.clientX,e.clientY);
    clear();if(target)onSwap(index,Number(target.dataset.fleetSlot));
  };
  const cancel=e=>{if(e.pointerId===drag?.pointer)clear();};
  const key=e=>{if(e.key==='Escape')clear();};
  window.addEventListener('scroll',schedule,true);
  root.addEventListener('pointerdown',down);window.addEventListener('pointermove',move,{passive:false});window.addEventListener('pointerup',up);window.addEventListener('pointercancel',cancel);window.addEventListener('blur',clear);window.addEventListener('keydown',key);
  return ()=>{clear();window.removeEventListener('scroll',schedule,true);root.removeEventListener('pointerdown',down);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',cancel);window.removeEventListener('blur',clear);window.removeEventListener('keydown',key);};
};
