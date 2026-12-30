'use strict';

// Reserve the forecast figures before fitting the map.
const expandedSelector='.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]';
const spacingProperty='--paa-forecast-heading-space';
function fitHeadingSpace(node,free,sides,current){
  const gap=sides?Math.max(0,Math.min(6,Math.floor(free/sides))):0;
  if(gap!==current)node.style.setProperty(spacingProperty,gap+'px');
}
function fitForecastPreview(node,preview,limit,current){
  const bounds=preview.getBoundingClientRect(),bottom=Math.min(bounds.bottom,limit);
  const summary=preview.querySelector('.paa-balance-summary');
  const heading=preview.querySelector('.paa-balance-summary>.paa-balance-summary-head');
  const sides=heading?2:0;
  let free=0,visibleSides=0;
  function fits(element,paddingSides){
    const box=element?.getBoundingClientRect();
    if(!box||box.height<=0||box.right>bounds.right+1)return false;
    const room=bottom-box.bottom+paddingSides*current;
    if(room<0)return false;
    free=room;visibleSides=paddingSides;
    return true;
  }
  const full=fits(summary,sides);
  preview.toggleAttribute('data-summary',full);
  // Without the full summary the grid moves the ship list after the figures.
  // Measure a prefix of whole rows, including any wrapped, localized labels.
  let partial=false;
  if(heading&&!full){
    let visible=true;
    for(const row of preview.querySelectorAll('.paa-balance-summary-row')){
      visible=visible&&fits(row,sides);
      row.toggleAttribute('data-visible',visible);
      if(visible)partial=true;
    }
  }
  preview.toggleAttribute('data-partial',partial);
  const table=preview.querySelector('table');
  const nodes=(!heading||full)&&fits(table,sides+2);
  preview.toggleAttribute('data-nodes',nodes);
  fitHeadingSpace(node,free,visibleSides,current);
}
function fit(node,win,map,calculation,content){
  if(!calculation.getClientRects().length)return false;
  const portrait=node.closest('.paa-workbench')?.querySelector('.paa-wb-ships .paa-wb-ship-head>.paa-wb-portrait');
  const portraitBounds=portrait?.getBoundingClientRect();
  // Keep the fleet's 64:37 width limit. The 2:1 enemy crop then stays shorter than the fleet portrait.
  const maxWidth=portraitBounds?.width>0&&portraitBounds.height>0?Math.floor(Math.min(portraitBounds.width,portraitBounds.height*64/37)):48;
  if(node.style.getPropertyValue('--paa-threat-portrait-max-width')!==maxWidth+'px')
    node.style.setProperty('--paa-threat-portrait-max-width',maxWidth+'px');
  if(node.querySelector(expandedSelector))return false;
  const currentGap=parseFloat(node.style.getPropertyValue(spacingProperty))||0;
  const quest=node.querySelector('.paa-quest-section');
  if(!quest?.getClientRects().length)return false;
  const style=win.getComputedStyle(node);
  const bottom=node.getBoundingClientRect().bottom-(parseFloat(style.paddingBottom)||0)-(parseFloat(style.borderBottomWidth)||0);
  const limit=bottom-quest.getBoundingClientRect().height-(parseFloat(style.rowGap)||0);
  const budget=limit-calculation.getBoundingClientRect().top;
  // The compact forecast card can stretch to the footer. Only its actual
  // contents, bottom padding and border count against the map's budget.
  const contentBounds=content.getBoundingClientRect();
  const forecastBody=content.querySelector('.paa-wb-threat > .paa-balance-scroll');
  const preview=node.querySelector('.paa-forecast-preview');
  let needed=contentBounds.height;
  let cardInset=0;
  if(forecastBody){
    const cardStyle=win.getComputedStyle(forecastBody.parentElement);
    cardInset=(parseFloat(cardStyle.paddingBottom)||0)+(parseFloat(cardStyle.borderBottomWidth)||0);
    needed=forecastBody.getBoundingClientRect().bottom-contentBounds.top+cardInset;
    if(preview){
      // Leave room for the key figures, excluding the per-ship list and table.
      const figures=preview.querySelectorAll('.paa-balance-summary-row');
      const last=figures[figures.length-1];
      if(last)needed+=last.getBoundingClientRect().bottom-preview.getBoundingClientRect().top-2*currentGap;
    }
  }
  const svg=map.querySelector('.paa-map-scroll>svg:not(.zoomed)');
  if(svg?.getClientRects().length){
    const available=svg.getBoundingClientRect().height+budget-needed;
    const height=Math.max(116,Math.min(335,Math.floor(available)));
    const target=height+'px';
    if(node.style.getPropertyValue('--paa-map-adaptive-height')!==target)node.style.setProperty('--paa-map-adaptive-height',target);
  }
  if(preview)fitForecastPreview(node,preview,limit-cardInset,currentGap);
  return true;
}
// Used before painting a resized task view's closing transition. The panel
// is already in its new collapsed layout; settle its map and forecast first.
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
        if(node.hasAttribute('data-quest-focus')||node.hasAttribute('data-map-transition')||node.hasAttribute('data-result-transition'))return;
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
      transitions?.observe(node,{attributes:true,attributeFilter:['data-map-transition','data-result-transition']});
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
