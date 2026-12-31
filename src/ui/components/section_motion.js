'use strict';
const {fitNow}=require('./map_fit');

// Animate the sections displaced by a disclosure as well as the disclosure
// itself. Their final layout remains in normal flow and is never rewritten.
const DETAIL_CARDS='.paa-wb-route-status[data-expandable=true],.paa-wb-threat[data-expandable=true]';
const MAP_TRIGGERS=['.paa-wb-arrival[aria-expanded]', '.paa-balance-toggle', DETAIL_CARDS,
  '.paa-airbase-disclosure>.paa-airbase-toggle'].join(',');
const TRIGGERS=MAP_TRIGGERS+',.paa-exp-requirements>summary';
const SECTIONS=[
  '.paa-wb-map-section', '.paa-airbase', '.paa-wb-route-status', '.paa-wb-threat',
  '.paa-exp-time', '.paa-exp-unlock', '.paa-exp-outcome', '.paa-exp-income',
  '.paa-quest-section',
].join(',');
const INTERACTIVE='a,button,input,select,textarea,summary,[role="button"]';
const SCROLLPORTS=[
  '.paa-wb-route-warnings','.paa-wb-route-rules-scroll','.paa-balance-scroll','.paa-balance-table-scroll',
  '.paa-exp-requirements-content','.paa-exp-outcome','.paa-fleet-ship-heading','.paa-wb-gears',
].join(',');
// Capture (motion) and bubble (React) must agree on clicks throughout both cards.
function detailCardClick(event,card){
  const target=event.target?.nodeType===3?event.target.parentElement:event.target;
  if(!target?.closest||event.defaultPrevented||event.button!=null&&event.button!==0||target.closest(INTERACTIVE))return false;
  // Native scrollbar clicks target the scrollport itself. Content clicks
  // don't need a layout read, including inside the horizontal battle table.
  if(target.matches?.(SCROLLPORTS)){
    const rect=target.getBoundingClientRect(),zoom=target.currentCSSZoom||1;
    if(event.clientX<rect.left+target.clientLeft*zoom||event.clientX>=rect.left+(target.clientLeft+target.clientWidth)*zoom||
       event.clientY>=rect.top+(target.clientTop+target.clientHeight)*zoom)return false;
  }
  const selection=card.ownerDocument?.getSelection?.();
  return !(selection&&selection.isCollapsed===false&&(!selection.anchorNode||card.contains(selection.anchorNode)));
}
function shouldAnimate(node,event){
  const target=event.target?.nodeType===3?event.target.parentElement:event.target;
  if(!target?.closest||event.defaultPrevented||event.button!=null&&event.button!==0)return false;
  const trigger=target.closest(TRIGGERS);
  if(!trigger||!node.contains(trigger)||trigger.disabled)return false;
  if(trigger.matches(DETAIL_CARDS))return detailCardClick(event,trigger);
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
// The reward fitter resolves the destination between the native summary
// activation and the next frame. Keep the table and scrollport at that size
// while the card edges move. Row offsets are relative to the moving card.
function expeditionBoxes(node,win){
  const content=node.querySelector('.paa-wb-calculation-content');
  if(!content?.animate)return;
  const income=content.querySelector('.paa-exp-income');
  if(!income)return;
  const top=income.getBoundingClientRect().top;
  const rows=new Map(Array.from(income.querySelectorAll(':scope>.paa-exp-section-head,.paa-exp-income-table>.paa-exp-income-row'),
    row=>[row,row.getBoundingClientRect().top-top]));
  return {content,gap:win.getComputedStyle(content).rowGap,rows};
}
function playExpedition(node,win,from,before,animations){
  const to=expeditionBoxes(node,win);
  if(to?.content!==from.content)return;
  const moves=[];
  for(const [card,rect] of before){
    if(card.parentElement!==to.content||!card.animate)continue;
    const start=rect.height/(card.currentCSSZoom||1),end=height(card);
    if(Math.abs(start-end)<.1)continue;
    const frame=h=>({height:h+'px',flex:'none',minHeight:0,overflow:'clip'});
    moves.push([card,[frame(start),frame(end)]]);
  }
  if(from.gap!==to.gap)moves.push([to.content,[{rowGap:from.gap},{rowGap:to.gap}]]);
  for(const inner of to.content.querySelectorAll('.paa-exp-income:not(.paa-exp-support)>.paa-exp-income-table,.paa-exp-requirements[open]')){
    const fixed={flex:'0 0 '+height(inner)+'px'};
    moves.push([inner,[fixed,fixed]]);
  }
  for(const [row,offset] of to.rows){
    const dy=(from.rows.get(row)-offset)/(row.currentCSSZoom||1);
    if(Math.abs(dy)>.1)moves.push([row,[{transform:'translateY('+dy+'px)'},{transform:'translateY(0)'}]]);
  }
  for(const [el,frames] of moves)animations.push(el.animate(frames,closeTiming));
  for(const el of to.content.querySelectorAll('.paa-exp-requirements[open]>.paa-exp-requirements-content,.paa-exp-requirements:not([open])+.paa-exp-shortfalls,.paa-exp-chain-collapse')){
    const delay=el.matches('.paa-exp-shortfalls')?140:0;
    animations.push(el.animate([{opacity:0},{opacity:1}],{duration:220,delay,fill:'backwards',easing:'ease'}));
  }
}
// Animate the chart as one layer. Its viewport still follows the natural
// panel height, so the buttons, legend and gauge stay in the document flow.
const detailTiming={duration:380,easing:'cubic-bezier(.4,0,.2,1)'};
const expandedDetail='.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true]';
const height=element=>element.getBoundingClientRect().height/(element.currentCSSZoom||1);
function routeBox(route,win){
  const style=win.getComputedStyle(route);
  return {height:height(route)+'px',paddingBlock:style.paddingBlock,rowGap:style.rowGap};
}
function captureClose(node,win){
  const route=node.querySelector('.paa-wb-route-status');
  if(!route||!node.querySelector(expandedDetail))return;
  const rules=route.querySelector('.paa-wb-route-requirements[data-open=true]');
  const style=rules&&win.getComputedStyle(rules);
  const threat=node.querySelector('.paa-wb-threat');
  return {route,box:routeBox(route,win),threat,padding:threat&&win.getComputedStyle(threat).paddingBlock,rules,shown:rules&&{
    height:height(rules)+'px',flexShrink:0,visibility:'visible',gridTemplateRows:'1fr',
    marginTop:style.marginTop,paddingTop:style.paddingTop,borderTopColor:style.borderTopColor,opacity:style.opacity,
  }};
}
function detailBoxes(node,win){
  const layer=node.querySelector?.('.paa-wb-map-section .paa-map-real-scroll');
  const viewport=layer?.parentElement;
  if(!layer?.animate||!viewport?.matches('.paa-map-viewport')||!layer.querySelector('svg.paa-map-real:not(.zoomed)'))return;
  const map=viewport.closest('.paa-wb-map-section');
  const rows=['.paa-map-legend','.paa-wb-progress-reveal'].map(selector=>{
    const row=map.querySelector(selector);
    if(!row)return;
    const style=win.getComputedStyle(row);
    return {row,height:height(row),margin:style.marginTop,opacity:style.opacity};
  });
  // A quick reversal must start from the painted chart, not its full-size viewport.
  const visible=node.getAttribute?.('data-detail-motion')==='closing'?layer:viewport;
  const controls=node.querySelector('.paa-wb-context-controls');
  return {layer,viewport,map,rows,height:height(visible),top:visible.getBoundingClientRect().top,mapHeight:height(map),gap:win.getComputedStyle(node).rowGap,
    controls,margin:controls&&win.getComputedStyle(controls).marginBottom,
    padding:win.getComputedStyle(map).paddingBlock};
}
function playGaps(node,from,to,play){
  if(from.gap===to.gap)return;
  const content=node.querySelector('.paa-wb-calculation-content');
  for(const el of [node,content])if(el)play(el,[{rowGap:from.gap},{rowGap:to.gap}]);
}
// Fit once, then resize only the two outer boxes in normal flow. The chart
// scales separately and the legend and gauge keep their natural line heights.
// A gentler peak velocity helps when a long rule list moves the forecast by
// several hundred pixels in the same 380ms.
const closeTiming={duration:detailTiming.duration,easing:'cubic-bezier(.34,0,.66,1)'};
function closeDetail(node,win,from,animations,closing){
  const to=detailBoxes(node,win);
  if(!to||from.layer!==to.layer||!from.height||!to.height)return;
  const {route,threat,rules,shown}=closing,preview=node.querySelector('.paa-forecast-preview');
  const box=routeBox(route,win),padding=threat&&win.getComputedStyle(threat).paddingBlock;
  const play=(el,frames,timing=closeTiming)=>animations.push(el.animate(frames,timing));
  const fade={duration:220,easing:'ease'};
  // Wider layouts trade space below the controls for tighter card gaps.
  playGaps(node,from,to,play);
  if(to.controls&&from.controls===to.controls&&from.margin!==to.margin)
    play(to.controls,[{marginBottom:from.margin},{marginBottom:to.margin}]);
  play(to.map,[{height:from.mapHeight+'px'},{height:to.mapHeight+'px'}]);
  play(route,[closing.box,box]);
  if(threat)play(threat,[{paddingBlock:closing.padding},{paddingBlock:padding}]);
  const dy=(from.top-to.top)/(to.viewport.currentCSSZoom||1);
  play(to.viewport,[{transform:'translateY('+dy+'px)'},{transform:'translateY(0)'}]);
  play(to.layer,[{transform:'scale('+from.height/to.height+')'},{transform:'scale(1)'}]);
  to.rows.forEach((end,i)=>{
    const start=from.rows[i];
    if(!end||start?.row!==end.row||!end.height)return;
    play(end.row,[{translate:'0 '+(dy+from.height-to.height)+'px'},{translate:'0 0'}]);
    play(end.row,[{opacity:start.opacity},{opacity:end.opacity}],fade);
  });
  if(rules)play(rules,[shown,{...shown,opacity:0}]);
  if(preview)play(preview,[{opacity:0},{opacity:1}],fade);
}
function playDetail(node,win,from,animations){
  const to=detailBoxes(node,win);
  if(!to||from.layer!==to.layer||!from.height||!to.height)return;
  const scroll=node.querySelector('.paa-balance-scroll[data-open=true]');
  const scrollHeight=scroll&&win.getComputedStyle(scroll).height;
  const play=(el,frames,timing=detailTiming)=>animations.push(el.animate(frames,timing));
  playGaps(node,from,to,play);
  if(from.padding!==to.padding)play(to.map,[{paddingBlock:from.padding},{paddingBlock:to.padding}]);
  if(Math.abs(from.height-to.height)>.1){
    play(to.viewport,[{height:from.height+'px'},{height:to.height+'px'}]);
    play(to.layer,[{transform:`scale(${from.height/to.height})`},{transform:'scale(1)'}]);
  }
  to.rows.forEach((end,i)=>{
    const start=from.rows[i];
    if(!end||start?.row!==end.row||start.height===end.height)return;
    const frame=box=>({height:box.height+'px',marginTop:box.margin,visibility:'visible',gridTemplateRows:'1fr'});
    play(end.row,[frame(start),frame(end)]);
    play(end.row,[{opacity:start.opacity},{opacity:end.opacity}],{duration:220,easing:'ease'});
  });
  // Height container queries resize the forecast text and equipment. Lay
  // them out at the destination size once and reveal them through the card.
  if(scrollHeight){
    const fixed={flex:'0 0 '+scrollHeight};
    play(scroll,[fixed,fixed]);
  }
}
function listen(node){
  const win=node?.ownerDocument?.defaultView;
  if(!node||!win?.requestAnimationFrame)return ()=>{};
  let frame=null,timer=null,animations=[];
  const cancel=()=>{if(frame!==null)win.cancelAnimationFrame(frame);frame=null;
    for(const animation of animations)animation.cancel();animations=[];
    if(timer!==null){win.clearTimeout(timer);timer=null;node.removeAttribute('data-map-transition');node.removeAttribute('data-detail-motion');node.removeAttribute('data-exp-motion');}};
  const click=event=>{
    const target=event.target?.nodeType===3?event.target.parentElement:event.target;
    // A task disclosure replaces the entire column. Never replay a pending
    // section animation over that layout or delay fitting on a quick return.
    if(target?.closest?.('.paa-quest-disclosure>summary,.paa-quest-focus-row')){cancel();return;}
    if(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches||!shouldAnimate(node,event))return;
    const trigger=target.closest(TRIGGERS);
    const mapTransition=!!trigger?.matches(MAP_TRIGGERS);
    // Capture the currently painted position before cancelling an interrupted
    // animation, so a quick reversal starts from what the player can see.
    const before=new Map([...node.querySelectorAll(SECTIONS)].filter(section=>section.getClientRects().length)
      .map(section=>[section,section.getBoundingClientRect()]));
    const expedition=trigger.matches('.paa-exp-requirements>summary')&&expeditionBoxes(node,win);
    const detail=mapTransition&&!trigger.matches('.paa-airbase-toggle')&&detailBoxes(node,win);
    const previousDetail=detail&&captureClose(node,win);
    cancel();
    if(mapTransition){
      node.setAttribute('data-map-transition','true');
      if(detail)node.setAttribute('data-detail-motion',previousDetail?'closing':'true');
    }
    if(expedition)node.setAttribute('data-exp-motion','true');
    if(mapTransition||expedition)timer=win.setTimeout(cancel,450);
    frame=win.requestAnimationFrame(()=>{
      frame=null;
      if(node.hasAttribute('data-quest-focus')){cancel();return;}
      if(previousDetail){
        if(previousDetail.route.isConnected&&!node.querySelector(expandedDetail)){
          // The compact forecast was remounted hidden. Fit it before the first
          // frame, then let only the measured motion move the returning cards.
          fitNow(node);
          closeDetail(node,win,detail,animations,previousDetail);
          return;
        }
        // Switching directly between disclosures keeps the map compact.
        node.setAttribute('data-detail-motion','true');
      }
      if(expedition){
        sizeExpeditionContent(node,win);
        playExpedition(node,win,expedition,before,animations);
        return;
      }
      const incoming=[];
      for(const [section,old] of before){
        if(!section.isConnected||!section.getClientRects().length||!section.animate)continue;
        const now=section.getBoundingClientRect(),dy=(old.top-now.top)/(section.currentCSSZoom||1);
        if(Math.abs(dy)<1&&now.height-old.height<1)continue;
        incoming.push([section,Math.max(-8,Math.min(8,dy))]);
      }
      // Finish all geometry reads before starting any new animation.
      if(detail)playDetail(node,win,detail,animations);
      for(const [section,dy] of incoming)animations.push(section.animate([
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
module.exports={listen,shouldAnimate,detailCardClick,sizeExpeditionContent,createSectionMotion};
