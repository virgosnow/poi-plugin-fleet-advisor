'use strict';

// Prefer the empty space between the edit and apply controls. On a compact
// toolbar there may be no such space, so place the text just below it.
function position({bar,edit,apply,nav,viewportWidth,viewportHeight,error}){
  const margin=8,maxWidth=Math.max(0,viewportWidth-margin*2);
  // On narrow layouts the fleet controls can move below the viewport after
  // execution ends. Keep the message at the visible top of the panel.
  if(bar&&(bar.top>=viewportHeight-50||bar.bottom<=0)){bar=null;edit=null;apply=null;}
  const sameRow=bar&&edit&&apply&&edit.bottom>apply.top&&apply.bottom>edit.top;
  const gap=sameRow?apply.left-edit.right-16:0;
  const inGap=!error&&gap>=220;
  let left,top,width;
  if(inGap){left=(edit.right+apply.left)/2;top=(edit.top+edit.bottom)/2;width=Math.min(420,gap,maxWidth);}
  else if(bar){left=(bar.left+bar.right)/2;top=bar.bottom+4;width=Math.min(420,bar.width,maxWidth);}
  else{left=viewportWidth/2;top=(nav?.bottom||0)+8;width=Math.min(420,maxWidth);}
  left=Math.max(margin+width/2,Math.min(viewportWidth-margin-width/2,left));
  top=Math.max(margin,Math.min(viewportHeight-28,top));
  return {left,top,width,centered:!!inGap};
}

module.exports=function useExecutionFeedbackPosition(React,rootRef,overlayRef,{mode,running,state,visible}){
  const layout=React.useLayoutEffect||React.useEffect;
  layout(()=>{
    const root=rootRef.current,overlay=overlayRef.current,win=root?.ownerDocument?.defaultView;
    if(!visible||!root||!overlay||!win)return;
    const page=root.querySelector('.paa-workbench:not([hidden])');
    const bar=page?.querySelector('.paa-wb-command-area'),edit=bar?.querySelector('.paa-wb-edit-controls'),apply=bar?.querySelector('.paa-wb-apply-controls'),nav=root.querySelector('.paa-masthead');
    const rect=element=>element?.getClientRects().length?element.getBoundingClientRect():null;
    const update=()=>{
      if(state==='error'){
        overlay.style.left='';overlay.style.top='';overlay.style.width='';overlay.style.transform='';overlay.style.visibility='visible';return;
      }
      const p=position({bar:rect(bar),edit:rect(edit),apply:rect(apply),nav:rect(nav),viewportWidth:win.innerWidth,viewportHeight:win.innerHeight,error:state==='error'});
      overlay.style.left=p.left+'px';overlay.style.top=p.top+'px';overlay.style.width=p.width+'px';
      overlay.style.transform=p.centered?'translate(-50%,-50%)':'translateX(-50%)';overlay.style.visibility='visible';
    };
    const observer=win.ResizeObserver?new win.ResizeObserver(update):null;
    for(const element of [root,bar,edit,apply,nav])if(element)observer?.observe(element);
    win.addEventListener('resize',update);root.addEventListener('scroll',update,{passive:true});update();
    return()=>{observer?.disconnect();win.removeEventListener('resize',update);root.removeEventListener('scroll',update);};
  },[rootRef,overlayRef,mode,running,state,visible]);
};
module.exports.position=position;
