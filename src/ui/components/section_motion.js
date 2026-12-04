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
function sizeExpeditionContent(node,win,prime){
  const detail=node.querySelector?.('.paa-exp-requirements');
  if(!detail?.open||!detail.getClientRects?.().length||node.hasAttribute?.('data-quest-transition')||
    !win.CSS?.supports?.('interpolate-size','allow-keywords'))return;
  const start=prime?parseFloat(win.getComputedStyle(detail,'::details-content').blockSize):null;
  const outcome=prime?detail.closest?.('.paa-exp-outcome'):null;
  const minimum=outcome?parseFloat(win.getComputedStyle(outcome).minHeight):null;
  node.setAttribute('data-exp-measure','true');
  try{
    const height=parseFloat(win.getComputedStyle(detail,'::details-content').blockSize);
    if(prime){
      detail.style.setProperty('--paa-exp-prime-height',`${Number.isFinite(start)?start:0}px`);
      if(Number.isFinite(minimum))outcome?.style.setProperty('--paa-exp-prime-min-height',`${minimum}px`);
      node.setAttribute('data-exp-primed','true');node.removeAttribute('data-exp-measure');void detail.offsetHeight;
    }
    if(Number.isFinite(height)&&height>=0)detail.style.setProperty('--paa-exp-target-height',`${height}px`);
  }finally{node.removeAttribute('data-exp-measure');node.removeAttribute('data-exp-primed');}
}
function listen(node){
  const win=node?.ownerDocument?.defaultView;
  if(!node||!win?.requestAnimationFrame)return ()=>{};
  let frame=null,mapTimer=null,animations=[];
  const cancel=()=>{if(frame!==null)win.cancelAnimationFrame(frame);frame=null;
    for(const animation of animations)animation.cancel();animations=[];};
  const click=event=>{
    if(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches||!shouldAnimate(node,event))return;
    const target=event.target?.nodeType===3?event.target.parentElement:event.target;
    const trigger=target.closest(TRIGGERS);
    const mapTransition=!!trigger?.matches('.paa-wb-arrival,.paa-balance-toggle,.paa-wb-threat,.paa-airbase-disclosure>.paa-airbase-toggle');
    // Capture the currently painted position before cancelling an interrupted
    // animation, so a quick reversal starts from what the player can see.
    const before=new Map([...node.querySelectorAll(SECTIONS)].filter(section=>section.getClientRects().length)
      .map(section=>[section,section.getBoundingClientRect()]));
    cancel();
    if(mapTransition){
      if(mapTimer!==null)win.clearTimeout(mapTimer);
      node.setAttribute('data-map-transition','true');
      void node.offsetHeight; // Establish the old map size before the disclosure changes.
      mapTimer=win.setTimeout(()=>{node.removeAttribute('data-map-transition');mapTimer=null;},450);
    }
    frame=win.requestAnimationFrame(()=>{
      frame=null;
      const expedition=!!trigger?.matches('.paa-exp-requirements>summary,.paa-exp-outcome');
      if(expedition)sizeExpeditionContent(node,win,true);
      for(const [section,old] of before){
        if(!section.isConnected||!section.getClientRects().length||!section.animate)continue;
        const now=section.getBoundingClientRect(),dy=old.top-now.top,extra=Math.max(0,now.height-old.height);
        if(Math.abs(dy)<1&&extra<1)continue;
        const start={transform:`translateY(${dy}px)`},end={transform:'translateY(0)'};
        // Reveal newly available height instead of abruptly showing the full card.
        // The SVG already resizes in normal flow. Clipping the entire map
        // card as well can slice its boss progress while the map is growing.
        const forecast=section.matches?.('.paa-wb-threat')&&!!section.querySelector?.('.paa-balance-toggle[aria-expanded=true]');
        if(extra>=1&&!forecast&&!(mapTransition&&section.matches?.('.paa-wb-map-section'))){start.clipPath=`inset(0 0 ${Math.min(extra,now.height)}px 0 round 8px)`;end.clipPath='inset(0 0 0 0 round 8px)';}
        animations.push(section.animate([start,end],expedition?{duration:420,easing:'cubic-bezier(.4,0,.2,1)'}:
          {duration:380,easing:mapTransition?'cubic-bezier(.4,0,.2,1)':'cubic-bezier(.22,.7,.3,1)'}));
      }
    });
  };
  node.addEventListener('click',click,true);
  const resize=()=>sizeExpeditionContent(node,win,false);
  win.addEventListener?.('resize',resize);
  return ()=>{node.removeEventListener('click',click,true);cancel();
    win.removeEventListener?.('resize',resize);
    if(mapTimer!==null)win.clearTimeout(mapTimer);node.removeAttribute('data-map-transition');};
}
function createSectionMotion(React){
  return function useSectionMotion(ref,hidden){
    React.useEffect(()=>hidden?undefined:listen(ref.current),[ref,hidden]);
  };
}
module.exports={listen,shouldAnimate,forecastCardClick,sizeExpeditionContent,createSectionMotion};
