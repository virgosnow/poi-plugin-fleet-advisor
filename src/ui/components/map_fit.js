'use strict';

// The map takes the spare space left by the route and combat summaries.
const expandedSelector='.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]';
function measure(node,win,map,calculation,content){
  const svg=map.querySelector('.paa-map-scroll>svg:not(.zoomed)');
  if(!svg?.getClientRects().length||!calculation.getClientRects().length)return null;
  const style=win.getComputedStyle(node),baseGap=parseFloat(style.getPropertyValue('--paa-base-section-gap'))||12;
  const currentGap=parseFloat(style.rowGap)||baseGap;
  const visible=element=>Array.from(element.children).filter(child=>child.getClientRects().length).length;
  const context=node.querySelector('.paa-wb-context-controls');
  // The picker-to-map gap stays fixed; only the remaining gaps share excess.
  const fixedGap=context?.nextElementSibling===map&&context.getClientRects().length&&map.getClientRects().length?1:0;
  const gaps=Math.max(0,visible(node)-1)+Math.max(0,visible(content)-1)-fixedGap;
  const bounds=svg.getBoundingClientRect(),view=svg.viewBox?.baseVal;
  const naturalHeight=view?.width>0&&view.height>0?bounds.width*view.height/view.width:bounds.height;
  // Share spare height inside the route and forecast cards.
  // Exclude both placeholders so repeated fits and resizing stay stable.
  const placeholders=['.paa-wb-route-placeholder','.paa-wb-threat-placeholder']
    .map(selector=>content.querySelector?.(selector)).filter(Boolean);
  const reserved=placeholders.reduce((sum,placeholder)=>sum+placeholder.getBoundingClientRect().height,0);
  // clientHeight is rounded to whole CSS pixels; using it alone can push the
  // forecast border beyond a fractional scrollport and clip its bottom edge.
  const calculationStyle=win.getComputedStyle(calculation);
  const borders=(parseFloat(calculationStyle.borderTopWidth)||0)+(parseFloat(calculationStyle.borderBottomWidth)||0);
  const viewportHeight=Math.min(calculation.clientHeight,calculation.getBoundingClientRect().height-borders);
  const available=bounds.height+viewportHeight-content.getBoundingClientRect().height+reserved+(currentGap-baseGap)*gaps;
  const height=Math.max(116,Math.min(335,Math.floor(available)));
  const surplus=Math.max(0,available-Math.min(height,naturalHeight));
  const extra=gaps?surplus/gaps:0;
  const gap=Math.round((baseGap+(placeholders.length?0:extra))*4)/4;
  return {height,gap,reserved:placeholders.length?Math.max(0,surplus):null};
}
// Used before painting a resized task view's closing transition. The panel
// is already in its new collapsed layout; settle its map and gaps first.
function fitNow(node){
  const win=node?.ownerDocument?.defaultView,map=node?.querySelector('.paa-wb-map-section');
  const calculation=node?.querySelector('.paa-wb-calculation-region'),content=calculation?.querySelector('.paa-wb-calculation-content');
  if(!win||!map||!calculation||!content||node.querySelector(expandedSelector))return false;
  let last='';
  for(let i=0;i<4;i++){
    const result=measure(node,win,map,calculation,content);if(!result)return false;
    const key=`${result.height}:${result.gap}:${result.reserved}`;if(key===last)break;last=key;
    node.style.setProperty('--paa-map-adaptive-height',`${result.height}px`);
    node.style.setProperty('--paa-section-gap',`${result.gap}px`);
    if(result.reserved!==null)node.style.setProperty('--paa-forecast-placeholder-height',`${result.reserved}px`);
  }
  return true;
}
function createMapFit(React){
  const effect=React.useLayoutEffect||React.useEffect;
  return function useMapFit(ref,{kind,hidden,questOpen,area,route}){
    effect(()=>{
      const node=ref.current,win=node?.ownerDocument?.defaultView;
      if(kind!=='normal'||hidden||questOpen||!node||!win)return;
      const map=node.querySelector('.paa-wb-map-section');
      const calculation=node.querySelector('.paa-wb-calculation-region');
      const content=calculation?.querySelector('.paa-wb-calculation-content');
      const root=node.closest('.paa');
      if(!map||!calculation||!content||!root)return;
      let frame=null,lastHeight=null,lastGap=null,lastReserved=null;
      const update=()=>{
        frame=null;
        if(node.hasAttribute('data-quest-transition')||node.hasAttribute('data-map-transition')||node.hasAttribute('data-result-transition'))return;
        // Keep the last settled gap while a detail is open: it is the target
        // for the closing transition, not a value to rediscover at the end.
        if(node.querySelector(expandedSelector))return;
        const result=measure(node,win,map,calculation,content);
        if(!result){
          if(lastGap!==null){node.style.removeProperty('--paa-section-gap');lastGap=null;}
          return;
        }
        const {height,gap,reserved}=result;
        if(height!==lastHeight){
          lastHeight=height;
          node.style.setProperty('--paa-map-adaptive-height',`${height}px`);
        }
        if(gap!==lastGap){
          lastGap=gap;
          node.style.setProperty('--paa-section-gap',`${gap}px`);
        }
        if(reserved!==null&&reserved!==lastReserved){
          lastReserved=reserved;
          node.style.setProperty('--paa-forecast-placeholder-height',`${reserved}px`);
        }
      };
      const schedule=()=>{
        if(frame===null)frame=win.requestAnimationFrame(update);
      };
      const observer=win.ResizeObserver?new win.ResizeObserver(schedule):null;
      for(const element of [root,map,calculation,content,node.querySelector('.paa-wb-context-controls'),node.querySelector('.paa-quest-section')]){
        if(element)observer?.observe(element);
      }
      const transitions=win.MutationObserver?new win.MutationObserver(schedule):null;
      transitions?.observe(node,{attributes:true,attributeFilter:['data-quest-transition','data-map-transition','data-result-transition']});
      win.addEventListener('resize',schedule);
      schedule();
      return ()=>{
        observer?.disconnect();
        transitions?.disconnect();
        win.removeEventListener('resize',schedule);
        if(frame!==null)win.cancelAnimationFrame(frame);
        // Keep the last settled geometry on this mounted panel while task
        // focus temporarily pauses fitting. Closing can animate back to it.
      };
    },[ref,kind,hidden,questOpen,area,route]);
  };
}
module.exports=createMapFit;
module.exports.fitNow=fitNow;
