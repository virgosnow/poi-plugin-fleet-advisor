'use strict';

const active=new WeakMap();
const timing={duration:240,easing:'cubic-bezier(.25,.65,.3,1)',fill:'both'};
const px=value=>value+'px';

// Slot positions are relative to their list, so the heading can reveal the
// attributes while the same equipment controls move into their compact row.
function measure(heading,list,expanded){
  const bounds=list.getBoundingClientRect();
  const win=list.ownerDocument.defaultView;
  const zoom=list.currentCSSZoom||1;
  const labels=Array.from(list.querySelectorAll('.paa-wb-slot-label,.paa-wb-gear-name,.paa-wb-aircraft-count'));
  const text=labels.length&&list.parentElement.dataset.attributeMotion==='playing'
    ?win.getComputedStyle(labels[0]).opacity:expanded?'0':'1';
  const slots=Array.from(list.children,node=>{
    const rect=node.getBoundingClientRect();
    const icon=node.querySelector('.paa-equipment-icon,.paa-wb-gear-empty');
    const inset=icon?(icon.getBoundingClientRect().left-rect.left)/zoom-node.clientLeft:0;
    return {node,x:(rect.left-bounds.left)/zoom,y:(rect.top-bounds.top+rect.height/2)/zoom,
      width:rect.width/zoom,height:rect.height/zoom,inset:Math.max(0,inset)};
  });
  // A short open card has a vertical scrollbar. Ease into its reserved width
  // so the attribute columns don't jump sideways when native scrolling resumes.
  const rightSpace=parseFloat(win.getComputedStyle(heading).paddingRight)+heading.offsetWidth-heading.clientWidth;
  return {heading:{height:px(heading.getBoundingClientRect().height/zoom),paddingRight:px(rightSpace)},
    list:{height:px(bounds.height/zoom)},slots,text,labels};
}

function prepare(card,expanded){
  const win=card.ownerDocument?.defaultView;
  if(!win||!card.animate||win.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const button=card.querySelector('.paa-fleet-portrait-toggle');
  if((button.getAttribute('aria-expanded')==='true')===expanded)return;
  const heading=card.querySelector('.paa-fleet-ship-heading'),list=card.querySelector('.paa-wb-gears');
  if(!heading||!list)return;
  const before=measure(heading,list,!expanded);
  active.get(card)?.();
  // Start at the card's React commit, before paint,
  // even if a second click reverses an animation already in progress.
  const animations=[];
  const observer=new win.MutationObserver(()=>{
    observer.disconnect();
    if(!card.isConnected||(button.getAttribute('aria-expanded')==='true')!==expanded){finish();return;}
    win.cancelAnimationFrame(frame);
    card.dataset.attributeMotion='measure';
    const after=measure(heading,list,expanded);
    if(before.slots.length!==after.slots.length||before.slots.some((s,i)=>s.node!==after.slots[i].node)){finish();return;}
    card.dataset.attributeMotion='playing';
    const animate=(node,start,end)=>animations.push(node.animate([start,end],timing));
    animate(heading,before.heading,after.heading);
    animate(list,before.list,after.list);
    for(const label of after.labels)animate(label,{opacity:before.text},{opacity:after.text});
    after.slots.forEach((slot,i)=>{
      // Lay out each label once. Move the icon centre along two staggered
      // axes and clip the label as the slot travels into the compact row.
      const first=before.slots[i],wide=first.width>slot.width?first:slot;
      const box={width:px(wide.width),height:px(wide.height),paddingLeft:px(wide.inset)};
      const frame=s=>({...box,translate:px(s.x+s.inset-wide.inset),
        transform:'translateY('+px(s.y-wide.height/2)+')',
        clipPath:'inset(0 '+px(Math.max(0,wide.width-s.width-wide.inset+s.inset))+' 0 '+px(Math.max(0,wide.inset-s.inset))+')'});
      const start=frame(first),end=frame(slot);
      const middle=expanded
        ?[{offset:.15,translate:start.translate},{offset:.85,transform:end.transform}]
        :[{offset:.15,transform:start.transform},{offset:.85,translate:end.translate}];
      animations.push(slot.node.animate([start,...middle,end],timing));
    });
    animations[0].onfinish=finish;
  });
  observer.observe(button,{attributes:true,attributeFilter:['aria-expanded']});
  // Drop the pending measurement if the interaction never commits.
  const frame=win.requestAnimationFrame(finish);
  function finish(){
    if(active.get(card)!==finish)return;
    observer.disconnect();
    win.cancelAnimationFrame(frame);
    for(const animation of animations)animation.cancel();
    // Restore the closed grid before reenabling its normal CSS transition.
    if(card.dataset.attributeMotion){
      card.dataset.attributeMotion='measure';
      void heading.offsetHeight;
      delete card.dataset.attributeMotion;
    }
    active.delete(card);
    win.removeEventListener('resize',finish);
  }
  active.set(card,finish);
  win.addEventListener('resize',finish);
}

module.exports={prepare};
