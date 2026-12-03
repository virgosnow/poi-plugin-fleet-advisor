'use strict';

// Fit the map first, then use any spare height for the compact enemy portraits.
const expandedSelector='.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]';
function fit(node,win,map,calculation,content){
  if(!calculation.getClientRects().length)return false;
  const portrait=node.closest('.paa-workbench')?.querySelector('.paa-wb-ships .paa-wb-ship-head>.paa-wb-portrait');
  const portraitBounds=portrait?.getBoundingClientRect();
  // Keep the fleet's 64:37 width limit. The 2:1 enemy crop then stays shorter than the fleet portrait.
  const maxWidth=portraitBounds?.width>0&&portraitBounds.height>0?Math.floor(Math.min(portraitBounds.width,portraitBounds.height*64/37)):48;
  if(node.style.getPropertyValue('--paa-threat-portrait-max-width')!==maxWidth+'px')
    node.style.setProperty('--paa-threat-portrait-max-width',maxWidth+'px');
  if(node.querySelector(expandedSelector))return false;
  const quest=node.querySelector('.paa-quest-section');
  if(!quest?.getClientRects().length)return false;
  const style=win.getComputedStyle(node);
  const bottom=node.getBoundingClientRect().bottom-(parseFloat(style.paddingBottom)||0)-(parseFloat(style.borderBottomWidth)||0);
  const budget=bottom-calculation.getBoundingClientRect().top-quest.getBoundingClientRect().height-(parseFloat(style.rowGap)||0);
  const enemies=content.querySelectorAll('.paa-threat-enemy');
  const rows=new Set(Array.from(enemies,enemy=>enemy.closest('.paa-threat-card').getBoundingClientRect().top)).size;
  const currentWidth=parseFloat(node.style.getPropertyValue('--paa-threat-preview-width'))||34;
  // Only the part of a portrait taller than its two-line label adds height to a row.
  const usedPerRow=Math.max(0,currentWidth/2-32);
  // The compact forecast card can stretch to the footer. Only its actual
  // contents, bottom padding and border count against the map's budget.
  const contentBounds=content.getBoundingClientRect();
  const forecastBody=content.querySelector('.paa-wb-threat > .paa-balance-scroll');
  let needed=contentBounds.height;
  if(forecastBody){
    const cardStyle=win.getComputedStyle(forecastBody.parentElement);
    needed=forecastBody.getBoundingClientRect().bottom-contentBounds.top+
      (parseFloat(cardStyle.paddingBottom)||0)+(parseFloat(cardStyle.borderBottomWidth)||0);
  }
  const spare=budget-needed+rows*usedPerRow;
  const svg=map.querySelector('.paa-map-scroll>svg:not(.zoomed)');
  let remaining=spare;
  if(svg?.getClientRects().length){
    const bounds=svg.getBoundingClientRect(),view=svg.viewBox?.baseVal;
    const natural=view?.width>0&&view.height>0?bounds.width*view.height/view.width:bounds.height;
    const available=bounds.height+spare;
    const height=Math.max(116,Math.min(335,Math.floor(available)));
    const target=height+'px';
    if(node.style.getPropertyValue('--paa-map-adaptive-height')!==target)node.style.setProperty('--paa-map-adaptive-height',target);
    remaining=available-Math.min(height,natural);
  }
  const width=rows?Math.min(maxWidth,34+Math.floor(2*Math.max(0,remaining)/rows)):34;
  if(width!==currentWidth)node.style.setProperty('--paa-threat-preview-width',width+'px');
  const preview=node.querySelector('.paa-forecast-preview');
  if(preview){
    const bounds=preview.getBoundingClientRect();
    for(const [selector,attribute] of [['.paa-balance-summary','data-summary'],['table','data-nodes']]){
      const block=preview.querySelector(selector),box=block?.getBoundingClientRect();
      preview.toggleAttribute(attribute,!!box&&box.height>0&&box.bottom<=bounds.bottom&&box.right<=bounds.right+1);
    }
  }
  return true;
}
// Used before painting a resized task view's closing transition. The panel
// is already in its new collapsed layout; settle its map and portraits first.
function fitNow(node){
  const win=node?.ownerDocument?.defaultView,map=node?.querySelector('.paa-wb-map-section');
  const calculation=node?.querySelector('.paa-wb-calculation-region'),content=calculation?.querySelector('.paa-wb-calculation-content');
  if(!win||!map||!calculation||!content)return false;
  return fit(node,win,map,calculation,content);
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
      const ships=node.closest('.paa-workbench')?.querySelector('.paa-wb-ships');
      let frame=null;
      const update=()=>{
        frame=null;
        if(node.hasAttribute('data-quest-transition')||node.hasAttribute('data-map-transition')||node.hasAttribute('data-result-transition'))return;
        fit(node,win,map,calculation,content);
      };
      const schedule=()=>{
        if(frame===null)frame=win.requestAnimationFrame(update);
      };
      const observer=win.ResizeObserver?new win.ResizeObserver(schedule):null;
      // The outer result height can stay fixed while its route or forecast text wraps.
      for(const element of [root,node,map,calculation,content,...content.children,content.querySelector('.paa-wb-threat > .paa-balance-scroll'),
        ships,node.querySelector('.paa-wb-context-controls'),node.querySelector('.paa-quest-section')]){
        if(element)observer?.observe(element);
      }
      const transitions=win.MutationObserver?new win.MutationObserver(schedule):null;
      transitions?.observe(node,{attributes:true,attributeFilter:['data-quest-transition','data-map-transition','data-result-transition']});
      // A new assessment can change the table height without resizing its panel.
      const forecast=content.querySelector('.paa-wb-threat');
      if(forecast)transitions?.observe(forecast,{childList:true,subtree:true,characterData:true});
      if(ships)transitions?.observe(ships,{childList:true});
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
