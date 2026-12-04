'use strict';

const MAX_PORTRAITS=6,FULL_WIDTH=64,COMPACT_WIDTH=48,GAP=14,COUNT_WIDTH=24;

function fit(total,width){
  const count=Math.min(total,MAX_PORTRAITS);
  const compact=width<count*FULL_WIDTH+(count-1)*GAP;
  const size=compact?COMPACT_WIDTH:FULL_WIDTH;
  if(total===count&&width>=count*size+(count-1)*GAP)return {compact,visible:count};
  return {compact,visible:Math.max(0,Math.min(count,Math.floor((width-COUNT_WIDTH)/(size+GAP))))};
}

// In poi, a size-query container around the animated portraits can cancel
// their CSS animations when the sibling picker opens or closes.
function usePortraitFit(React,total,hidden){
  const row=React.useRef(null),[layout,setLayout]=React.useState({compact:false,visible:MAX_PORTRAITS});
  const effect=React.useLayoutEffect||React.useEffect;
  effect(()=>{
    const node=row.current,win=node?.ownerDocument?.defaultView;
    if(hidden||!total||!win)return;
    const update=width=>{
      const next=fit(total,width);
      setLayout(old=>old.compact===next.compact&&old.visible===next.visible?old:next);
    };
    const style=win.getComputedStyle(node);
    update(node.getBoundingClientRect().width-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight));
    const observer=new win.ResizeObserver(([entry])=>update(entry.contentRect.width));
    observer.observe(node);
    return ()=>observer.disconnect();
  },[total,hidden]);
  return {row,compact:layout.compact,visible:Math.min(layout.visible,total)};
}

// Virtual rows and the popup mount on demand. Start on the same document
// timeline as the selected portraits, retaining each star's own CSS delay.
function syncSparkles(node){
  if(node?.dataset.sparkled!=='true')return;
  for(const animation of node.getAnimations({subtree:true})){
    if(animation.animationName==='paa-portrait-sparkle')animation.startTime=0;
  }
}

module.exports={fit,usePortraitFit,syncSparkles};
