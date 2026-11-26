'use strict';

// Animate the sections displaced by a disclosure as well as the disclosure
// itself. Their final layout remains in normal flow and is never rewritten.
const TRIGGERS=[
  '.paa-wb-arrival[aria-expanded]', '.paa-balance-toggle', '.paa-wb-threat',
  '.paa-airbase-disclosure>summary', '.paa-exp-requirements>summary',
  '.paa-exp-outcome', '.paa-practice-forecast-detail>summary',
  '.paa-practice-opponent-select', '.paa-practice-opponent-toggle',
].join(',');
const SECTIONS=[
  '.paa-wb-map-section', '.paa-airbase', '.paa-wb-route-status', '.paa-wb-threat',
  '.paa-exp-time', '.paa-exp-unlock', '.paa-exp-outcome', '.paa-exp-income',
  '.paa-practice-opponent-section', '.paa-practice-forecast-section', '.paa-quest-section',
].join(',');
const INTERACTIVE='a,button,input,select,textarea,summary,[role="button"]';
function shouldAnimate(node,event){
  const target=event.target?.nodeType===3?event.target.parentElement:event.target;
  if(!target?.closest||event.defaultPrevented||event.button!=null&&event.button!==0)return false;
  const trigger=target.closest(TRIGGERS);
  if(!trigger||!node.contains(trigger)||trigger.disabled)return false;
  // Cards also respond to an empty-space click, but their inner controls do not.
  if(trigger.matches('.paa-wb-threat,.paa-exp-outcome')&&target.closest(INTERACTIVE))return false;
  return true;
}
function listen(node){
  const win=node?.ownerDocument?.defaultView;
  if(!node||!win?.requestAnimationFrame)return ()=>{};
  let frame=null,mapTimer=null,animations=[];
  const cancel=()=>{if(frame!==null)win.cancelAnimationFrame(frame);frame=null;
    for(const animation of animations)animation.cancel();animations=[];};
  const click=event=>{
    if(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches||!shouldAnimate(node,event))return;
    cancel();
    const target=event.target?.nodeType===3?event.target.parentElement:event.target;
    const trigger=target.closest(TRIGGERS);
    if(trigger?.matches('.paa-wb-arrival,.paa-balance-toggle,.paa-wb-threat,.paa-airbase-disclosure>summary')){
      if(mapTimer!==null)win.clearTimeout(mapTimer);
      node.setAttribute('data-map-transition','true');
      void node.offsetHeight; // Establish the old map size before the disclosure changes.
      mapTimer=win.setTimeout(()=>{node.removeAttribute('data-map-transition');mapTimer=null;},450);
    }
    const before=new Map([...node.querySelectorAll(SECTIONS)].filter(section=>section.getClientRects().length)
      .map(section=>[section,section.getBoundingClientRect()]));
    frame=win.requestAnimationFrame(()=>{
      frame=null;
      for(const [section,old] of before){
        if(!section.isConnected||!section.getClientRects().length||!section.animate)continue;
        const now=section.getBoundingClientRect(),dy=old.top-now.top,extra=Math.max(0,now.height-old.height);
        if(Math.abs(dy)<1&&extra<1)continue;
        const start={transform:`translateY(${dy}px)`},end={transform:'translateY(0)'};
        // Reveal newly available height instead of abruptly showing the full card.
        if(extra>=1){start.clipPath=`inset(0 0 ${Math.min(extra,now.height)}px 0 round 8px)`;end.clipPath='inset(0 0 0 0 round 8px)';}
        animations.push(section.animate([start,end],{duration:380,easing:'cubic-bezier(.22,.7,.3,1)'}));
      }
    });
  };
  node.addEventListener('click',click,true);
  return ()=>{node.removeEventListener('click',click,true);cancel();
    if(mapTimer!==null)win.clearTimeout(mapTimer);node.removeAttribute('data-map-transition');};
}
function createSectionMotion(React){
  return function useSectionMotion(ref,hidden){
    React.useEffect(()=>hidden?undefined:listen(ref.current),[ref,hidden]);
  };
}
module.exports={listen,shouldAnimate,createSectionMotion};
