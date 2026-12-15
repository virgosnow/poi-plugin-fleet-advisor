'use strict';
const {t}=require('../../shared/i18n');

// A twin-engine silhouette, drawn nose-up in a 20-unit square.
const bomber='M0-9Q1.5-8.8 1.6-5L1.9-2.7 4-2.1 4-4.5 5.6-4.5 6-1.5 9.2-.4 9.2 2.2 1.6.9 1 5.2 3.6 6.7 3.6 8 0 7.3-3.6 8-3.6 6.7-1 5.2-1.6.9-9.2 2.2-9.2-.4-6-1.5-5.6-4.5-4-4.5-4-2.1-1.9-2.7-1.6-5Q-1.5-8.8 0-9Z';
const fighter='M0-9Q1.6-8 1.6-3L8 1V3L1.4 1.8 1 5.6 3.4 7V8L0 7.3-3.4 8V7L-1 5.6-1.4 1.8-8 3V1L-1.6-3Q-1.6-8 0-9Z';
function bomberIcon(h){
  return h('svg',{viewBox:'-10 -10 20 20',width:18,height:18,'aria-hidden':true},
    h('path',{d:bomber,fill:'currentColor'}));
}
function badge(h,{id,selected}){
  return h('g',{className:'paa-map-airstrike-marker','aria-hidden':true,'data-selected':selected||undefined,
    transform:'scale(.1)'},
    h('rect',{x:-13.5,y:-10,width:27,height:20,rx:9,strokeWidth:1.4}),
    h('path',{d:bomber,transform:'translate(-5.1 0) scale(.71)'}),
    h('text',{x:6.5,y:4.6,textAnchor:'middle',style:{fontSize:14,fontWeight:750,stroke:'none'}},id));
}

// Match the map's visible rectangle even when its SVG is letterboxed or panned.
// The top layer escapes ancestor clipping, so clip it back to the visible map.
function layerRef(){
  let cleanup;
  return layer=>{
    cleanup?.();cleanup=null;
    if(!layer)return;
    const frame=layer.parentElement,scroll=frame.querySelector('.paa-map-scroll'),svg=scroll.querySelector('svg');
    const doc=layer.ownerDocument,win=doc.defaultView,flight=layer.firstElementChild;
    const reduced=win.matchMedia?.('(prefers-reduced-motion: reduce)');
    let pending=null;
    const hide=()=>{
      flight.pauseAnimations?.();
      if(layer.hidePopover&&layer.matches(':popover-open'))layer.hidePopover();
      layer.style.visibility='hidden';
    };
    const clips=[];
    for(let node=scroll;node;node=node.parentElement){
      const style=win.getComputedStyle(node);
      if(style.overflowX!=='visible'||style.overflowY!=='visible')
        clips.push({node,x:style.overflowX!=='visible',y:style.overflowY!=='visible'});
    }
    const place=()=>{
      if(doc.hidden||!layer.isConnected||frame.closest('[hidden],[inert]'))return hide();
      const matrix=svg.getScreenCTM(),bounds=scroll.getBoundingClientRect();
      let left=Math.max(0,bounds.left),top=Math.max(0,bounds.top);
      let right=Math.min(win.innerWidth,bounds.right),bottom=Math.min(win.innerHeight,bounds.bottom);
      for(const {node,x,y} of clips){
        const box=node.getBoundingClientRect();
        if(x){left=Math.max(left,box.left);right=Math.min(right,box.right);}
        if(y){top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom);}
      }
      const width=right-left,height=bottom-top;
      if(!(width>0&&height>0&&matrix?.a>0&&matrix.d>0))return hide();
      const offset=layer.showPopover?{left:0,top:0}:frame.getBoundingClientRect();
      if(layer.showPopover&&!layer.matches(':popover-open'))layer.showPopover();
      layer.style.visibility='visible';
      if(reduced?.matches)flight.pauseAnimations?.();
      else if(flight.animationsPaused?.())flight.unpauseAnimations();
      Object.assign(layer.style,{left:(left-offset.left)+'px',top:(top-offset.top)+'px',width:width+'px',height:height+'px'});
      layer.firstElementChild.setAttribute('viewBox',[(left-matrix.e)/matrix.a,(top-matrix.f)/matrix.d,width/matrix.a,height/matrix.d].join(' '));
      layer.style.setProperty('--paa-flight-scale',String(.85/matrix.a));
      layer.style.setProperty('--paa-map-pixel',String(1/matrix.a));
    };
    const schedule=()=>{
      if(pending===null)pending=win.requestAnimationFrame(()=>{pending=null;place();});
    };
    place();
    const observer=new win.ResizeObserver(schedule);
    observer.observe(svg);observer.observe(scroll);
    doc.addEventListener('scroll',schedule,true);win.addEventListener('resize',schedule);
    doc.addEventListener('visibilitychange',place);reduced?.addEventListener?.('change',place);
    cleanup=()=>{
      observer.disconnect();if(pending!==null)win.cancelAnimationFrame(pending);
      doc.removeEventListener('scroll',schedule,true);win.removeEventListener('resize',schedule);
      doc.removeEventListener('visibilitychange',place);reduced?.removeEventListener?.('change',place);
      hide();
    };
  };
}

// Workbenches retain their children while hidden. The popover must unmount
// independently so that its native animation and document listeners stop.
function createFlightLayer(React){
  const {usePageActive}=require('../components/page_activity');
  return function FlightLayer(props){
    const active=usePageActive(React),ref=React.useRef(null);
    if(!ref.current)ref.current=layerRef();
    return active?React.createElement('div',{...props,ref:ref.current}):null;
  };
}
const startFlight=svg=>svg?.setCurrentTime(0);
// Each flight arc has the same bend relative to its chord. A fixed chord
// speed in map units per second also gives a fixed speed along the curve.
const STRIKE_CHORD_SPEED=480;

function airborneBomber(h,cycle,keyTimes){
  // Altitude only changes the silhouette and its shadow. The motion path
  // stays in map coordinates so the plane still arrives with the impact.
  const phases={...cycle,keyTimes,calcMode:'spline',
    keySplines:'.22 .61 .36 1;0 0 1 1;.42 0 .58 1;0 0 1 1'};
  return h('g',{className:'paa-airstrike-plane',opacity:0},
    h('animate',{...phases,attributeName:'opacity',values:'0;1;1;0;0'}),
    h('g',{fill:'#18202b',stroke:'none',opacity:.42},
      h('animateTransform',{...phases,attributeName:'transform',type:'translate',values:'0 0;2 4;2 4;0 0;0 0'}),
      h('path',{d:bomber,transform:'scale(.63)'})),
    h('g',{transform:'scale(.58)'},
      h('animateTransform',{...phases,attributeName:'transform',type:'scale',values:'.58;1;1;.58;.58'}),
      h('path',{d:bomber})));
}

function flightLayers(h,{layout,airbase,positions,base,impactRadius,fixedSize,FlightLayer='div'}){
  if(!base||!['出击','防空'].includes(base.modeLabel))return null;
  const start=airbase?{x:airbase.x+20,y:airbase.y+20}:{x:layout.width*.085,y:layout.height*.89};
  const flightOverlay=(key,...children)=>h(FlightLayer,{key,className:'paa-airstrike-layer','data-mode':base.modeLabel,popover:'manual','aria-hidden':true},
    h('svg',{className:'paa-airstrike-flight',viewBox:`0 0 ${layout.width} ${layout.height}`,preserveAspectRatio:'none',ref:startFlight},
      !airbase?h('g',{transform:`translate(${start.x} ${start.y})`},h('g',{className:'paa-airstrike-origin'},
        h('circle',{r:4}),h('text',{x:-8,y:-7,style:{fontSize:13}},t('airbase.origin')))):null,...children));
  if(base.modeLabel==='防空'){
    const radius=Math.min(52,layout.width*.06,layout.height*.07);
    return {overlay:flightOverlay(`patrol:${base.id}`,
      h('g',{transform:`translate(${start.x} ${start.y})`},
        h('circle',{className:'paa-airbase-patrol-ring',r:radius,vectorEffect:'non-scaling-stroke'}),
        h('g',{className:'paa-airbase-patrol-orbit'},h('g',{transform:`translate(${radius} 0)`},
          h('path',{className:'paa-airstrike-plane',d:fighter})))))};
  }
  const targets=(base.targets||[]).slice(0,2);
  const concentrated=targets.length===2&&targets[0]===targets[1];
  const stops=[...new Set(targets)].map(node=>positions.get(node)).filter(node=>node&&(node.x!==start.x||node.y!==start.y));
  if(!stops.length)return null;
  const legs=[...stops,start].map((to,i)=>{
    const from=i===0?start:stops[i-1],dx=to.x-from.x,dy=to.y-from.y;
    // With only one stop the return retraces the outbound arc.
    const bend=stops.length===1&&i===1?-.16:.16;
    const control=`${(from.x+to.x)/2+dy*bend} ${(from.y+to.y)/2-dx*bend}`;
    return {from,curve:`Q ${control} ${to.x} ${to.y}`,length:Math.hypot(dx,dy)};
  });
  const total=legs.reduce((sum,leg)=>sum+leg.length,0);
  const path=[`M ${start.x} ${start.y}`,...legs.map(leg=>leg.curve)].join(' ');
  const points=[0],times=[0],arrivals=[];
  const pulse=concentrated?.26:.4;
  const impactOffsets=concentrated?[0,.34]:[0];
  const bomb=impactOffsets.at(-1)+pulse;
  const duration=total/STRIKE_CHORD_SPEED+bomb*stops.length+.3;
  let distance=0;
  for(const [i,leg] of legs.entries()){
    // All arcs have the same bend ratio, so chord lengths give their exact
    // proportions of the flight path. Hold at each target during its impact.
    distance+=leg.length;
    const fraction=distance/total,arrival=distance/STRIKE_CHORD_SPEED+i*bomb;
    arrivals.push(arrival);
    points.push(fraction,fraction);
    times.push(arrival/duration,i===stops.length?1:(arrival+bomb)/duration);
  }
  const cycle={dur:duration+'s',repeatCount:1};
  // Finish climbing before the first target and descend only on the last
  // leg. A short hop gets a proportionally shorter transition.
  const climbEnd=Math.min(.32,arrivals[0]*.75);
  const touchdown=arrivals.at(-1);
  const descentStart=touchdown-Math.min(.38,legs.at(-1).length/STRIKE_CHORD_SPEED*.75);
  const altitudeTimes=[0,climbEnd,descentStart,touchdown,duration].map(time=>time/duration).join(';');
  const tracks=h('g',{key:'airstrike-tracks',className:'paa-airstrike-tracks',pointerEvents:'none','aria-hidden':true},
    ...(stops.length===1?legs.slice(0,1):legs).map(({from,curve},i)=>h('path',{key:i,d:`M ${from.x} ${from.y} ${curve}`,className:'paa-airstrike-track',vectorEffect:'non-scaling-stroke'})));
  const overlay=flightOverlay(`${base.id}:${duration}:${path}`,
    ...stops.map((to,i)=>{
      const radius=impactRadius(to),startRadius=radius*1.1,endRadius=radius*1.6;
      return h('g',{key:`impact-${i}`,transform:`translate(${to.x} ${to.y})`},
        ...impactOffsets.map(offset=>{
          const hit=arrivals[i]+offset,end=arrivals[i]+(offset+pulse);
          const keyTimes=[0,Math.max(0,hit-.01)/duration,hit/duration,end/duration,1].join(';');
          return h('circle',{key:offset,className:'paa-airstrike-impact',r:startRadius,opacity:0,vectorEffect:'non-scaling-stroke',
            style:fixedSize?{transform:'scale(var(--paa-map-pixel,1))'}:undefined},
            h('animate',{...cycle,attributeName:'r',keyTimes,values:[startRadius,startRadius,startRadius,endRadius,endRadius].join(';')}),
            h('animate',{...cycle,attributeName:'opacity',keyTimes,values:'0;0;1;0;0'}));
        }));
    }),
    h('g',{className:'paa-airstrike-wave'},
      h('animateMotion',{...cycle,path,rotate:'auto',calcMode:'linear',keyPoints:points.join(';'),keyTimes:times.join(';')}),
      airborneBomber(h,cycle,altitudeTimes)));
  return {tracks,overlay};
}
module.exports={badge,flightLayers,bomberIcon,createFlightLayer};
