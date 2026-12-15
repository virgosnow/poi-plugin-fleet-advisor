'use strict';
const {t,registerCatalog}=require('../../shared/i18n');
registerCatalog('ja',{'关闭任务视图':'任務表示を閉じる'});
registerCatalog('zh-TW',{'关闭任务视图':'關閉任務檢視'});

// Measure the task card once on each side of the change. The underlying
// map, opponents and rewards keep their final sizes throughout the motion.
function animateFocus(node,open,from){
  const card=node.querySelector(':scope > .paa-quest-section');
  if(!card?.animate)return;
  const rect=card.getBoundingClientRect(),zoom=card.currentCSSZoom||1;
  if(!rect.height)return;
  const dy=from?(from.top-rect.top)/zoom:0;
  const timing={duration:open?320:280,easing:'cubic-bezier(.28,.08,.22,1)'};
  const animations=[];
  const enter=(element,offset)=>{
    if(element)animations.push(element.animate([
      {opacity:0,transform:`translateY(${offset}px)`},{opacity:1,transform:'translateY(0)'}
    ],timing));
  };
  if(open){
    // The last summary follows the header, the first stays near the top.
    const rows=node.querySelector(':scope > .paa-quest-focus-rows').children;
    for(let i=0;i<rows.length;i++)enter(rows[i],Math.max(0,dy)*i/rows.length);
    enter(card.querySelector('.paa-quest-main-content'),14);
  }else{
    // Reveal the restored sections only ABOVE the moving header. Batch the
    // geometry reads so the animation never needs a per-frame layout pass.
    const sections=Array.from(node.children).filter(section=>section!==card&&
      !section.matches('.paa-quest-focus-rows,.paa-wb-shared-calculation'));
    const bounds=sections.map(section=>section.getBoundingClientRect());
    sections.forEach((section,i)=>{
      const cut=from?Math.max(0,(bounds[i].bottom-from.top)/zoom):0;
      const start={opacity:0},end={opacity:1};
      if(cut>0){start.clipPath=`inset(0 0 ${cut}px 0)`;end.clipPath='inset(0 0 0px 0)';}
      animations.push(section.animate([start,end],timing));
    });
    enter(card.querySelector('.paa-quest-selected-compact'),6);
  }
  if(Math.abs(dy)>1){
    const start={transform:`translateY(${dy}px)`},end={transform:'translateY(0)'};
    if(open){
      start.clipPath=`inset(0 0 ${Math.max(0,(rect.height-from.height)/zoom)}px 0 round 10px)`;
      end.clipPath='inset(0 0 0px 0 round 10px)';
    }
    animations.push(card.animate([start,end],timing));
  }
  return ()=>{for(const animation of animations)animation.cancel();};
}
function createQuestFocus(React){
  const effect=React.useLayoutEffect||React.useEffect;
  return function useQuestFocus(open,hidden,setOpen){
    const ref=React.useRef(null),previous=React.useRef(open),origin=React.useRef(null);
    const change=next=>{
      if(next===open)return;
      const node=ref.current;
      // Read before cleanup so a rapid reversal starts at the painted position.
      const card=node?.querySelector?.(':scope > .paa-quest-section');
      if(card?.animate&&!node.ownerDocument.defaultView.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
        origin.current=card.getBoundingClientRect();
      if(next&&node?.closest?.('.paa-workbench')?.dataset?.kind==='expedition'){
        const detail=node.querySelector('.paa-exp-requirements');
        if(detail?.open)detail.open=false;
      }
      setOpen(next);
    };
    effect(()=>{
      const changed=previous.current!==open,from=origin.current;
      previous.current=open;origin.current=null;
      const node=ref.current;
      if(hidden||!node)return;
      const root=node.closest('.paa'),win=node.ownerDocument?.defaultView;
      if(!root||!win)return;
      const reduced=win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      let height,observer;
      const resize=()=>{
        // Read the unscrolled top, even while the panel is scrolling back up.
        const top=node.getBoundingClientRect().top+root.scrollTop*(root.currentCSSZoom||1);
        const bottom=Math.min(win.innerHeight,root.getBoundingClientRect().bottom);
        const next=Math.max(280,Math.floor((bottom-top)/(node.currentCSSZoom||1)-16));
        if(next!==height){height=next;node.style.setProperty('--paa-quest-focus-height',`${height}px`);}
      };
      if(open){
        if(root.scrollTo)root.scrollTo({top:0,behavior:reduced?'auto':'smooth'});else root.scrollTop=0;
        resize();win.addEventListener('resize',resize);
        if(win.ResizeObserver){observer=new win.ResizeObserver(resize);observer.observe(root);}
      }
      const stop=changed&&!reduced?animateFocus(node,open,from):null;
      return ()=>{
        stop?.();
        if(open){observer?.disconnect();win.removeEventListener('resize',resize);node.style.removeProperty('--paa-quest-focus-height');}
      };
    },[open,hidden]);
    return {ref,change};
  };
}
function rows(h,items,onClose,open){
  return h('div',{className:'paa-quest-focus-rows','aria-hidden':!open,inert:open?undefined:''},...items.map(({key,label,value,tone,tier,icon})=>h('button',{
    key,type:'button',className:'paa-quest-focus-row','data-quest-focus-key':key,'aria-label':value&&typeof value==='object'?undefined:`${label}${value?' · '+value:''} · ${t('关闭任务视图')}`,onClick:onClose},
    h('span',null,label),h('span',{className:'paa-quest-focus-value','data-tone':tone,'data-tier':tier},icon?h('span',{className:'paa-quest-focus-value-content'},icon,h('span',{className:'paa-quest-focus-value-text'},value||'—')):value||'—'),
    h('svg',{className:'paa-quest-focus-chevron',viewBox:'0 0 16 16','aria-hidden':true,focusable:false},h('path',{d:'m5 6 3 3 3-3'})),
    value&&typeof value==='object'?h('span',{className:'paa-quest-sr-only'},t('关闭任务视图')):null)));
}
module.exports={createQuestFocus,rows};
