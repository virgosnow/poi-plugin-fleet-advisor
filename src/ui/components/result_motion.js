'use strict';

const fitMap=require('./map_fit').fitNow;
const sections=['.paa-airbase','.paa-wb-route-status','.paa-wb-threat'];
const mapSvg='.paa-wb-map-section .paa-map-scroll>svg:not(.zoomed)';
const expanded='.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]';
const duration=380;
function capture(node){
  const result=new Map();
  for(const selector of [mapSvg,...sections]){
    const element=node.querySelector(selector);
    if(element?.getClientRects().length)result.set(selector,element.getBoundingClientRect().height);
  }
  return result;
}
function stop(state){
  if(state.timer!==null){state.win.clearTimeout(state.timer);state.timer=null;}
  if(state.interrupt){state.node?.removeEventListener('click',state.interrupt,true);state.win.removeEventListener('resize',state.interrupt);state.interrupt=null;}
  for(const animation of state.animations)animation.cancel();
  state.animations=[];state.node?.removeAttribute('data-result-transition');
}
function animate(node,before,state){
  const win=node.ownerDocument.defaultView;
  if(!before?.size||node.hasAttribute('data-quest-transition')||node.hasAttribute('data-quest-focus')||node.hasAttribute('data-map-transition')||node.querySelector(expanded)||
    win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)return;
  // An earlier result can still be moving when a newer one arrives.
  stop(state);
  // Settle the final map allocation before measuring the new section sizes.
  fitMap(node);
  const after=capture(node),animations=[];
  for(const [selector,oldHeight] of before){
    const newHeight=after.get(selector),element=node.querySelector(selector);
    if(!element?.animate||!Number.isFinite(newHeight)||Math.abs(oldHeight-newHeight)<1)continue;
    const property=selector===mapSvg?'maxHeight':'height';
    const start={[property]:`${oldHeight}px`},end={[property]:`${newHeight}px`};
    if(selector!==mapSvg){Object.assign(start,{boxSizing:'border-box',overflow:'clip'});Object.assign(end,{boxSizing:'border-box',overflow:'clip'});}
    animations.push({element,start,end});
  }
  if(!animations.length)return after;
  state.node=node;node.setAttribute('data-result-transition','true');
  state.animations=animations.map(({element,start,end})=>element.animate([start,end],{duration,easing:'cubic-bezier(.22,.7,.3,1)'}));
  state.interrupt=()=>stop(state);
  node.addEventListener('click',state.interrupt,true);win.addEventListener('resize',state.interrupt);
  state.timer=win.setTimeout(()=>stop(state),duration+40);
  return after;
}
function createResultMotion(React){
  const effect=React.useLayoutEffect||React.useEffect;
  return function useResultMotion(ref,{kind,hidden,pending,route,revision}){
    const state=React.useRef(null);
    effect(()=>{
      const node=ref.current,win=node?.ownerDocument?.defaultView;
      if(!node||!win||kind!=='normal'||hidden){if(state.current){stop(state.current);state.current.before=null;state.current.settled=null;state.current.pending=false;}return;}
      if(!state.current)state.current={node,win,before:null,settled:null,pending:false,revision,timer:null,animations:[]};
      const current=state.current;current.node=node;current.win=win;
      if(pending){
        if(current.pending&&current.before){
          const before=current.animations.length?capture(node):current.before;
          current.settled=animate(node,before,current)||capture(node);
        }else stop(current);
        current.pending=true;current.before=capture(node);
        // Refresh the baseline if the user resizes while a calculation runs.
        let frame=null;
        const resize=()=>{if(frame!==null)win.cancelAnimationFrame(frame);frame=win.requestAnimationFrame(()=>{frame=null;current.before=capture(node);});};
        win.addEventListener('resize',resize);
        return ()=>{win.removeEventListener('resize',resize);if(frame!==null)win.cancelAnimationFrame(frame);};
      }
      if(current.before){const before=current.animations.length?capture(node):current.before;current.before=null;current.settled=animate(node,before,current)||capture(node);}
      else if(current.settled&&current.revision!==revision){
        const before=current.animations.length?capture(node):current.settled;
        current.settled=animate(node,before,current)||capture(node);
      }else if(!current.animations.length)current.settled=capture(node);
      current.pending=false;
      current.revision=revision;
      let frame=null;
      const resize=()=>{stop(current);if(frame!==null)win.cancelAnimationFrame(frame);frame=win.requestAnimationFrame(()=>{frame=null;current.settled=capture(node);});};
      win.addEventListener('resize',resize);
      return ()=>{win.removeEventListener('resize',resize);if(frame!==null)win.cancelAnimationFrame(frame);};
    },[ref,kind,hidden,pending,route,revision]);
    React.useEffect(()=>()=>{if(state.current)stop(state.current);},[]);
  };
}
module.exports={capture,animate,stop,createResultMotion};
