'use strict';

// Animate the sections displaced by a disclosure as well as the disclosure
// itself. Their final layout remains in normal flow and is never rewritten.
const TRIGGERS=[
  '.paa-wb-arrival[aria-expanded]', '.paa-balance-toggle', '.paa-wb-threat',
  '.paa-airbase-disclosure>.paa-airbase-toggle', '.paa-exp-requirements>summary',
  '.paa-exp-outcome', '.paa-practice-forecast-detail>summary',
  '.paa-practice-opponent-select', '.paa-practice-opponent-toggle',
].join(',');
const SECTIONS=[
  '.paa-wb-map-section', '.paa-airbase', '.paa-wb-route-status', '.paa-wb-threat',
  '.paa-exp-time', '.paa-exp-unlock', '.paa-exp-outcome', '.paa-exp-income',
  '.paa-practice-opponent-section', '.paa-practice-forecast-section', '.paa-quest-section',
].join(',');
const INTERACTIVE='a,button,input,select,textarea,summary,[role="button"]';
function forecastCardClick(event,card,expanded){
  const target=event.target?.nodeType===3?event.target.parentElement:event.target;
  if(!target?.closest||event.defaultPrevented||event.button!=null&&event.button!==0)return false;
  if(target.closest('.paa-balance-toggle,.paa-collapse,.paa-threat-cards,'+INTERACTIVE))return false;
  const scroll=target.closest('.paa-balance-scroll');
  if(expanded&&scroll){
    if(!target.closest('.paa-combat-balance'))return false;
    if(scroll.getBoundingClientRect&&event.clientX>=scroll.getBoundingClientRect().left+scroll.clientLeft+scroll.clientWidth)return false;
  }
  const selection=card.ownerDocument?.getSelection?.();
  return !(selection&&!selection.isCollapsed&&card.contains(selection.anchorNode));
}
function shouldAnimate(node,event){
  const target=event.target?.nodeType===3?event.target.parentElement:event.target;
  if(!target?.closest||event.defaultPrevented||event.button!=null&&event.button!==0)return false;
  const trigger=target.closest(TRIGGERS);
  if(!trigger||!node.contains(trigger)||trigger.disabled)return false;
  // Cards also respond to an empty-space click, but their inner controls do not.
  if(trigger.matches('.paa-wb-threat,.paa-exp-outcome')&&target.closest(INTERACTIVE))return false;
  if(trigger.matches('.paa-wb-threat')&&!forecastCardClick(event,trigger,!!trigger.querySelector?.('.paa-balance-toggle[aria-expanded=true]')))return false;
  if(trigger.matches('.paa-exp-outcome')&&trigger.querySelector?.('.paa-exp-requirements[open]'))return false;
  return true;
}
function sizeExpeditionContent(node,win){
  const detail=node.querySelector?.('.paa-exp-requirements');
  if(!detail?.open||node.hasAttribute('data-quest-focus')||!win.CSS?.supports?.('interpolate-size','allow-keywords'))return;
  // Reward fitting already measured the final geometry. The next animation
  // frame still sees transitioning text and would overwrite that height.
  if(node.querySelector?.('.paa-exp-income:not(.paa-exp-support)')?.hasAttribute?.('data-exp-reward-compact'))return;
  node.setAttribute('data-exp-measure','true');
  try{
    if(!detail.getClientRects?.().length)return;
    const height=parseFloat(win.getComputedStyle(detail,'::details-content').blockSize);
    if(Number.isFinite(height)&&height>=0)detail.style.setProperty('--paa-exp-target-height',`${height}px`);
  }finally{node.removeAttribute('data-exp-measure');}
}
function listen(node){
  const win=node?.ownerDocument?.defaultView;
  if(!node||!win?.requestAnimationFrame)return ()=>{};
  let frame=null,mapTimer=null,animations=[];
  const cancel=()=>{if(frame!==null)win.cancelAnimationFrame(frame);frame=null;
    for(const animation of animations)animation.cancel();animations=[];
    if(mapTimer!==null){win.clearTimeout(mapTimer);mapTimer=null;node.removeAttribute('data-map-transition');}};
  const click=event=>{
    const target=event.target?.nodeType===3?event.target.parentElement:event.target;
    // A task disclosure replaces the entire column. Never replay a pending
    // section animation over that layout or delay fitting on a quick return.
    if(target?.closest?.('.paa-quest-disclosure>summary,.paa-quest-focus-row')){cancel();return;}
    if(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches||!shouldAnimate(node,event))return;
    const trigger=target.closest(TRIGGERS);
    const mapTransition=!!trigger?.matches('.paa-wb-arrival,.paa-balance-toggle,.paa-wb-threat,.paa-airbase-disclosure>.paa-airbase-toggle');
    // Capture the currently painted position before cancelling an interrupted
    // animation, so a quick reversal starts from what the player can see.
    const before=new Map([...node.querySelectorAll(SECTIONS)].filter(section=>section.getClientRects().length)
      .map(section=>[section,section.getBoundingClientRect()]));
    cancel();
    if(mapTransition){
      node.setAttribute('data-map-transition','true');
      mapTimer=win.setTimeout(()=>{node.removeAttribute('data-map-transition');mapTimer=null;},450);
    }
    frame=win.requestAnimationFrame(()=>{
      frame=null;
      if(node.hasAttribute('data-quest-focus')){cancel();return;}
      if(trigger.matches('.paa-exp-requirements>summary,.paa-exp-outcome'))sizeExpeditionContent(node,win);
      const incoming=[];
      for(const [section,old] of before){
        if(!section.isConnected||!section.getClientRects().length||!section.animate)continue;
        const now=section.getBoundingClientRect(),dy=(old.top-now.top)/(section.currentCSSZoom||1);
        if(Math.abs(dy)<1&&now.height-old.height<1)continue;
        incoming.push([section,Math.max(-8,Math.min(8,dy))]);
      }
      // Finish all geometry reads before starting any new animation.
      animations=incoming.map(([section,dy])=>section.animate([
        {opacity:.75,transform:`translateY(${dy}px)`},{opacity:1,transform:'translateY(0)'},
      ],{duration:150,easing:'ease-out'}));
    });
  };
  node.addEventListener('click',click,true);
  const resize=()=>{cancel();sizeExpeditionContent(node,win);};
  win.addEventListener?.('resize',resize);
  return ()=>{node.removeEventListener('click',click,true);cancel();win.removeEventListener?.('resize',resize);};
}
function createSectionMotion(React){
  return function useSectionMotion(ref,hidden){
    React.useEffect(()=>hidden?undefined:listen(ref.current),[ref,hidden]);
  };
}
module.exports={listen,shouldAnimate,forecastCardClick,sizeExpeditionContent,createSectionMotion};
