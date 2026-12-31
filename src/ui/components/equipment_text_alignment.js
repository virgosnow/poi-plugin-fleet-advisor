'use strict';

// The browser rounds the image edges and the text baseline separately. Work
// in physical pixels and leave half-pixel ties alone to keep glyphs sharp.
function inkOffset(top,height,baseline,metrics){
  const middle=(Math.round(top)+Math.round(top+height))/2;
  const ink=Math.round(baseline)+(metrics.actualBoundingBoxDescent-metrics.actualBoundingBoxAscent)/2;
  return Math.abs(middle-ink)>=1?Math.sign(middle-ink):0;
}

const observers=new WeakMap();
function createObserver(doc){
  const win=doc.defaultView;
  if(!win?.ResizeObserver)return null;
  const context=doc.createElement('canvas').getContext('2d');
  if(!context)return null;
  function align(targets){
    const pending=[];
    for(const target of targets){
      const marker=target.lastElementChild;
      if(!marker||!target.closest('.paa[data-windows-font="zh-CN"]'))continue;
      const box=target.getBoundingClientRect();
      if(!box.width||!box.height)continue;
      const style=win.getComputedStyle(target),ratio=win.devicePixelRatio||1;
      const scale=ratio*(target.currentCSSZoom||1);
      context.font=style.fontWeight+' '+parseFloat(style.fontSize)*scale+'px '+style.fontFamily;
      const metrics=context.measureText(target.textContent);
      const badge=target.nextElementSibling;
      // The image and unshifted text share a center, but not a height.
      // Use their relative geometry to avoid rounding the last correction.
      const ranked=badge?.classList.contains('paa-aircraft-proficiency');
      const reference=ranked?badge.getBoundingClientRect():box;
      const top=reference.top*ratio-(ranked?0:(parseFloat(style.top)||0)*scale);
      const baseline=top+((reference.height-box.height)/2+marker.getBoundingClientRect().top-box.top)*ratio;
      const shift=inkOffset(top,reference.height*ratio,baseline,metrics);
      const value=shift/scale+'px';
      if(target.style.getPropertyValue('--paa-ink-top')!==value)pending.push([target,value]);
    }
    for(const [target,value] of pending)target.style.setProperty('--paa-ink-top',value);
  }
  return {align,observer:new win.ResizeObserver(entries=>align(entries.map(entry=>entry.target)))};
}

// A one-percent zoom change can leave a short label the same number of
// physical pixels wide and tall, so its own ResizeObserver may not fire.
function realignEquipmentText(root){
  observers.get(root.ownerDocument)?.align(root.querySelectorAll('[data-gear-han]'));
}

// One observer per poi document. A relative offset never resizes the row.
function equipmentTextRef(){
  let current,observer;
  return node=>{
    if(current)observer?.unobserve(current);
    current=node;
    if(!node)return;
    const doc=node.ownerDocument;
    if(!observers.has(doc))observers.set(doc,createObserver(doc));
    observer=observers.get(doc)?.observer;
    observer?.observe(node,{box:'device-pixel-content-box'});
  };
}

module.exports={equipmentTextRef,inkOffset,realignEquipmentText};
