'use strict';
const {usePageActive}=require('./page_activity');

// Only the time/tooltip leaf subscribes to the clock. Retained pages can be
// paused by context even when React reuses the exact same child element.
module.exports=function useCountdown(React,end){
  const active=usePageActive(React),ref=React.useRef(null);
  const [now,setNow]=React.useState(()=>Date.now());
  const effect=React.useLayoutEffect||React.useEffect;
  effect(()=>{
    if(!active||!Number.isFinite(end)||end<=0)return;
    const node=ref.current,doc=node?.ownerDocument,ResizeObserver=doc?.defaultView?.ResizeObserver;
    let timer=null,observer,disposed=false;
    const stop=()=>{if(timer!==null){clearInterval(timer);timer=null;}};
    const dispose=()=>{disposed=true;stop();observer?.disconnect();doc?.removeEventListener?.('visibilitychange',sync);};
    const tick=()=>{
      if(disposed||node?.closest?.('[hidden],[inert],[aria-hidden="true"],[aria-busy="true"]'))return;
      const time=Date.now();
      setNow(previous=>Math.ceil((end-previous)/1000)===Math.ceil((end-time)/1000)?previous:time);
      if(time>=end)dispose();
    };
    const sync=()=>{
      if(disposed)return;
      if(doc?.hidden||node?.checkVisibility?.()===false){stop();return;}
      if(timer!==null)return;
      tick();
      if(!disposed)timer=setInterval(tick,1000);
    };
    const start=Date.now();
    if(end<=start){setNow(previous=>previous>=end?previous:start);return;}
    // A narrow pane or the compact quest view can also hide a clock via CSS.
    if(ResizeObserver){
      observer=new ResizeObserver(sync);
      observer.observe(node.closest?.('.paa-quest-focus-rows')||node);
    }
    doc?.addEventListener?.('visibilitychange',sync);
    sync();
    return dispose;
  },[active,end]);
  return {ref,now};
};
