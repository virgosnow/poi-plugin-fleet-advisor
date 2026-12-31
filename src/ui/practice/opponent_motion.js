'use strict';

// Move one highlight behind the selected card without moving its contents.
function attach(list){
  const indicator=list.querySelector('.paa-practice-opponent-indicator'),win=list.ownerDocument.defaultView;
  if(!indicator||!win)return {select(){},dispose(){}};
  let frame=null,disposed=false,open,animations=[];
  const cancel=()=>{for(const animation of animations){animation.onfinish=null;animation.cancel();}animations=[];};
  const slide=next=>{
    const changed=open!==undefined&&open!==next;
    open=next;
    if(!changed)return;
    const panel=list.parentElement?.querySelector('.paa-practice-enemy-detail');
    if(!panel?.animate||win.matchMedia?.('(prefers-reduced-motion: reduce)').matches){cancel();return;}
    // The list snaps to its destination layout once. Move its right-hand
    // controls with the drawer without repeatedly resizing the five rows.
    const zoom=panel.currentCSSZoom||1,rect=panel.getBoundingClientRect();
    const width=rect.width/zoom;
    const start=animations[0]?.playState==='running'
      ?(rect.right-list.parentElement.getBoundingClientRect().right)/zoom:next?width:0;
    cancel();
    if(!width)return;
    const timing={duration:380,easing:'cubic-bezier(.34,0,.66,1)'};
    const play=(el,a,b)=>animations.push(el.animate([a,b],timing));
    const drawer=x=>({transform:'translateX('+x+'px)',visibility:'visible'});
    const end=next?0:width,delta=(start-end)*(width+8)/width;
    play(panel,drawer(start),drawer(end));
    for(const control of list.querySelectorAll('.paa-practice-opponent-toggle,.paa-practice-rank'))
      play(control,{transform:'translateX('+delta+'px)'},{transform:'translateX(0)'});
    if(!next)for(const body of list.querySelectorAll('.paa-practice-opponent-body'))
      play(body,{clipPath:'inset(0 '+Math.max(0,-delta)+'px 0 0)'},{clipPath:'inset(0 0px 0 0)'});
    const size=parseFloat(indicator.style.width);
    if(size&&indicator.dataset.ready)
      play(indicator,{scale:Math.max(0,1+delta/size)+' 1',transformOrigin:'left'},{scale:'1 1',transformOrigin:'left'});
    animations[0].onfinish=cancel;
  };
  const measure=(tracking=false)=>{
    if(disposed)return;
    const target=list.querySelector('.paa-practice-opponent-item[data-selected="true"]');
    if(!target){delete indicator.dataset.ready;delete indicator.dataset.tracking;delete list.dataset.motionReady;return;}
    const parent=list.getBoundingClientRect(),rect=target.getBoundingClientRect(),zoom=list.currentCSSZoom||1;
    if(!rect.width||!rect.height)return;
    if(tracking)indicator.dataset.tracking='true';else delete indicator.dataset.tracking;
    indicator.style.transform=`translate(${(rect.left-parent.left)/zoom-list.clientLeft}px,${(rect.top-parent.top)/zoom-list.clientTop}px)`;
    indicator.style.width=rect.width/zoom+'px';indicator.style.height=rect.height/zoom+'px';
    if(!indicator.dataset.ready){indicator.getBoundingClientRect();indicator.dataset.ready='true';}
    list.dataset.motionReady='true';
  };
  const schedule=()=>{if(frame===null&&!disposed)frame=win.requestAnimationFrame(()=>{frame=null;measure(true);});};
  const observer=win.ResizeObserver?new win.ResizeObserver(schedule):null;
  for(const element of [list,...list.querySelectorAll('.paa-practice-opponent-item')])observer?.observe(element);
  const resize=()=>{cancel();schedule();};
  win.addEventListener('resize',resize);measure();
  return {select:next=>{measure();slide(next);},dispose(){disposed=true;cancel();observer?.disconnect();if(frame!==null)win.cancelAnimationFrame(frame);
    win.removeEventListener('resize',resize);delete indicator.dataset.ready;delete indicator.dataset.tracking;delete list.dataset.motionReady;}};
}
function useOpponentMotion(React,root,hidden,known,opponentKey,opponentId,open){
  const motion=React.useRef(null),layoutEffect=React.useLayoutEffect||React.useEffect;
  layoutEffect(()=>{if(hidden||!known||!root.current)return;const current=attach(root.current);motion.current=current;
    return()=>{current.dispose();motion.current=null;};},[root,hidden,known,opponentKey]);
  layoutEffect(()=>{motion.current?.select(open);},[opponentId,hidden,known,opponentKey,open]);
}
module.exports=useOpponentMotion;
module.exports.attach=attach;
