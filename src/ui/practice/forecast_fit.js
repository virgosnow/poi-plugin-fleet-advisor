'use strict';

// Open the forecast when it fits alongside the full opponent list and tasks.
// Once the player chooses a disclosure state, do not override that choice.
function listen(node,preference,setOpen){
  const win=node?.ownerDocument?.defaultView;
  if(!node||!win?.ResizeObserver||!win.requestAnimationFrame)return ()=>{};
  let frame=null,timer=null,disposed=false;
  const section=()=>node.querySelector('.paa-practice-forecast-section');
  const opponents=()=>node.querySelector('.paa-practice-opponent-section');
  const task=()=>node.querySelector(':scope > .paa-quest-section');
  const detail=()=>section()?.querySelector('.paa-practice-forecast-detail');
  const overflow=x=>!!x&&x.scrollHeight>x.clientHeight+1;
  function intrinsic(card,open){
    const copy=card.cloneNode(true),d=copy.querySelector('.paa-practice-forecast-detail');
    if(d&&open!==undefined)d.open=open;
    copy.setAttribute?.('data-forecast-measure','');
    Object.assign(copy.style,{position:'fixed',left:'-10000px',top:'0',height:'auto',visibility:'hidden',pointerEvents:'none',boxSizing:'border-box',width:`${card.getBoundingClientRect().width}px`});
    node.appendChild(copy);
    try{return copy.getBoundingClientRect().height;}
    finally{copy.remove();}
  }
  function cancelTimer(){if(timer!==null)win.clearTimeout(timer);timer=null;}
  function update(){
    frame=null;
    const card=section(),other=opponents(),q=task(),d=detail();
    if(disposed||preference.manual||!card||!other||!q||!node.getClientRects().length||node.hasAttribute('data-quest-transition')||node.hasAttribute('data-quest-focus'))return;
    if(!d){preference.auto=false;preference.target=null;cancelTimer();return;}
    if(preference.auto&&preference.target!==d){if(d.open)preference.target=d;else{preference.auto=false;preference.target=null;}}
    if(d.open){
      if(preference.auto&&(overflow(card)||overflow(other))){
        if(timer===null)timer=win.setTimeout(()=>{timer=null;if(!disposed&&!preference.manual&&preference.auto&&detail()?.open&&(overflow(section())||overflow(opponents()))){preference.auto=false;preference.target=null;setOpen(false);}},450);
      }else cancelTimer();
      return;
    }
    cancelTimer();
    if(preference.auto)return; // React has not painted the requested opening yet.
    if(overflow(other)||overflow(card))return;
    const gap=parseFloat(win.getComputedStyle(node).rowGap)||0;
    const closed=intrinsic(card,false),open=intrinsic(card,true);
    const spare=Math.max(0,q.getBoundingClientRect().top-card.getBoundingClientRect().bottom-gap)
      +Math.max(0,card.getBoundingClientRect().height-closed);
    if(spare>=12&&Math.max(0,open-closed)+12<=spare){preference.auto=true;preference.target=d;setOpen(true);}
  }
  const schedule=()=>{if(frame===null&&!disposed)frame=win.requestAnimationFrame(update);};
  function onClick(event){
    const target=event.target?.nodeType===3?event.target.parentElement:event.target;
    if(event.defaultPrevented||event.button!=null&&event.button!==0||!target?.closest?.('.paa-practice-forecast-detail>summary'))return;
    preference.manual=true;preference.auto=false;preference.target=null;cancelTimer();
  }
  const observer=new win.ResizeObserver(schedule);
  for(const element of [node,section(),opponents(),task()])if(element)observer.observe(element);
  const mutations=win.MutationObserver?new win.MutationObserver(schedule):null;
  for(const element of [section(),opponents()])if(element)mutations?.observe(element,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['open','data-open']});
  node.addEventListener('click',onClick,true);schedule();
  return ()=>{disposed=true;observer.disconnect();mutations?.disconnect();node.removeEventListener('click',onClick,true);cancelTimer();if(frame!==null)win.cancelAnimationFrame(frame);};
}
function createForecastFit(React){
  return function useForecastFit(ref,{hidden,questOpen,setOpen}){
    const preference=React.useRef({manual:false,auto:false});
    React.useEffect(()=>!hidden&&!questOpen?listen(ref.current,preference.current,setOpen):undefined,[ref,hidden,questOpen,setOpen]);
  };
}
module.exports={listen,createForecastFit};
