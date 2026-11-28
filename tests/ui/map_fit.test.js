'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const createMapFit=require('../../src/ui/components/map_fit');

function harness(naturalHeight=300,{fixedTopGap=false,initialPlaceholder=false,fractionalViewport=false}={}){
  let frame,resize,cleanup,gap=12,reserved=0,viewportHeight=fractionalViewport?286.6:286,placeholderVisible=initialPlaceholder,removedGap=0,removedHeight=0,routeOpen=false,combatOpen=false,airbaseOpen=false,mapTransition=false,resultTransition=false;
  const visible={getClientRects:()=>[{}]};
  const placeholders={'.paa-wb-route-placeholder':{getBoundingClientRect:()=>({height:reserved*.35})},
    '.paa-wb-threat-placeholder':{getBoundingClientRect:()=>({height:reserved*.65})}};
  const content={baseHeight:248,children:[visible,visible],querySelector:selector=>placeholderVisible?placeholders[selector]||null:null,
    getBoundingClientRect(){return {height:this.baseHeight+gap+(placeholderVisible?reserved:0)};}};
  const svg={height:235,viewBox:{baseVal:{width:500,height:naturalHeight}},getClientRects:()=>[{}],
    getBoundingClientRect(){return {height:this.height,width:500};}};
  const calculation={get clientHeight(){return fractionalViewport?Math.round(viewportHeight):viewportHeight;},
    getBoundingClientRect:()=>({height:viewportHeight}),getClientRects:()=>[{}],querySelector:()=>content};
  const map={querySelector:()=>svg,getClientRects:()=>[{}]};
  const root={},context={getClientRects:()=>[{}]},quest={};
  if(fixedTopGap)context.nextElementSibling=map;
  const win={
    requestAnimationFrame(callback){frame=callback;return 1;},cancelAnimationFrame(){frame=null;},
    addEventListener(){},removeEventListener(){},
    getComputedStyle(){return {rowGap:`${gap}px`,getPropertyValue:()=> '12px'};},
    ResizeObserver:class{constructor(callback){resize=callback;}observe(){}disconnect(){}},
    MutationObserver:class{observe(){}disconnect(){}},
  };
  const left={
    ownerDocument:{defaultView:win},closest:()=>root,hasAttribute:name=>name==='data-map-transition'&&mapTransition||name==='data-result-transition'&&resultTransition,children:[visible,visible,visible,visible],
    querySelector(selector){if(selector==='.paa-wb-route-requirements[data-open=true],.paa-balance-toggle[aria-expanded=true],.paa-airbase-disclosure[data-open=true]')return routeOpen||combatOpen||airbaseOpen?visible:null;
      return ({'.paa-wb-map-section':map,'.paa-wb-calculation-region':calculation,
      '.paa-wb-context-controls':context,'.paa-quest-section':quest})[selector];},
    style:{setProperty(name,value){
      const next=Number.parseFloat(value);
      if(name==='--paa-map-adaptive-height'){
        const rendered=Math.min(next,naturalHeight);
        viewportHeight-=rendered-svg.height;
        svg.height=rendered;
      }else if(name==='--paa-section-gap'){
        viewportHeight-=(fixedTopGap?2:3)*(next-gap);
        gap=next;
      }else if(name==='--paa-forecast-placeholder-height'){
        reserved=next;
      }else assert.fail(`Unexpected property ${name}`);
    },removeProperty(name){if(name==='--paa-section-gap')removedGap++;if(name==='--paa-map-adaptive-height')removedHeight++;}},
  };
  const React={useEffect(callback){cleanup=callback();}};
  const flush=()=>{const callback=frame;frame=null;callback();};
  createMapFit(React)({current:left},{kind:'normal',hidden:false,questOpen:false,area:'7-5',route:'route'});
  return {left,svg,content,calculation,flush,resize:()=>resize(),gap:()=>gap,reserved:()=>reserved,setPlaceholder:value=>{placeholderVisible=value;},removedGap:()=>removedGap,removedHeight:()=>removedHeight,cleanup:()=>cleanup(),setRouteOpen:value=>{routeOpen=value;},
    setCombatOpen:value=>{combatOpen=value;},setAirbaseOpen:value=>{airbaseOpen=value;},setMapTransition:value=>{mapTransition=value;},setResultTransition:value=>{resultTransition=value;}};
}

test('map uses spare height and gives it back when route content grows',()=>{
  const h=harness();h.flush();assert.equal(h.svg.height,261);assert.equal(h.calculation.clientHeight,260);
  h.resize();h.flush();assert.equal(h.svg.height,261,'a stable layout does not keep growing');
  h.content.baseHeight+=50;h.resize();h.flush();assert.equal(h.svg.height,211);assert.equal(h.calculation.clientHeight,310);
  h.content.baseHeight=988;h.resize();h.flush();assert.equal(h.svg.height,116,'the map keeps a usable minimum height');
  h.cleanup();
});

test('an initial layout keeps gaps compact and reserves surplus within its cards',()=>{
  const h=harness(200,{initialPlaceholder:true});h.flush();
  assert.equal(h.svg.height,200);assert.equal(h.gap(),12);assert.equal(h.reserved(),61);
  assert.equal(h.calculation.clientHeight,h.content.getBoundingClientRect().height);
  h.resize();h.flush();assert.equal(h.gap(),12);assert.equal(h.reserved(),61,'fitting does not feed reserved height back into itself');
  h.content.baseHeight+=30;h.resize();h.flush();assert.equal(h.reserved(),31);
  h.content.baseHeight+=40;h.resize();h.flush();assert.equal(h.reserved(),0);assert.equal(h.gap(),12);
  h.cleanup();
});

test('removing the initial card reservations restores normal gap distribution',()=>{
  const h=harness(200,{initialPlaceholder:true});h.flush();h.setPlaceholder(false);h.resize();h.flush();
  assert.equal(h.gap(),27.25);assert.equal(h.calculation.clientHeight,h.content.getBoundingClientRect().height);h.cleanup();
});

test('reserved forecast space fits the fractional scrollport instead of rounded clientHeight',()=>{
  const h=harness(200,{initialPlaceholder:true,fractionalViewport:true});h.flush();
  assert.ok(h.calculation.clientHeight>h.calculation.getBoundingClientRect().height,'the fixture rounds the scrollport up');
  assert.ok(h.content.getBoundingClientRect().height<=h.calculation.getBoundingClientRect().height,
    'the complete forecast border remains inside the scrollport');
  h.resize();h.flush();
  assert.ok(h.content.getBoundingClientRect().height<=h.calculation.getBoundingClientRect().height);
  h.cleanup();
});

test('space beyond the map natural size is shared by the section gaps',()=>{
  const h=harness(240);h.flush();
  assert.equal(h.svg.height,240);assert.equal(h.gap(),17.25);
  assert.equal(h.calculation.clientHeight,h.content.getBoundingClientRect().height);
  h.resize();h.flush();assert.equal(h.gap(),17.25,'the shared gap settles after resizing');
  h.content.baseHeight+=60;h.resize();h.flush();
  assert.equal(h.gap(),12);assert.equal(h.svg.height,201,'the gaps return to normal before content must scroll');
  h.cleanup();
});

test('surplus is distributed only among gaps other than the fixed picker-to-map gap',()=>{
  const h=harness(240,{fixedTopGap:true});h.flush();
  assert.equal(h.svg.height,240);assert.equal(h.gap(),19);
  assert.equal(h.calculation.clientHeight,h.content.getBoundingClientRect().height);
  h.resize();h.flush();assert.equal(h.gap(),19,'fitting converges with the top gap held fixed');
  h.content.baseHeight+=60;h.resize();h.flush();assert.equal(h.gap(),12);assert.equal(h.svg.height,201);
  h.cleanup();
});

test('route details keep their compact map until the route is closed',()=>{
  const h=harness();h.setRouteOpen(true);h.flush();assert.equal(h.svg.height,235);
  h.setRouteOpen(false);h.resize();h.flush();assert.equal(h.svg.height,261);
  h.cleanup();
});

test('combat details and map transitions do not feed intermediate heights back into map fitting',()=>{
  const h=harness();h.setCombatOpen(true);h.flush();assert.equal(h.svg.height,235);
  h.setCombatOpen(false);h.setMapTransition(true);h.resize();h.flush();assert.equal(h.svg.height,235);
  h.setMapTransition(false);h.resize();h.flush();assert.equal(h.svg.height,261);h.cleanup();
});

test('result animations do not feed intermediate heights back into map fitting',()=>{
  const h=harness();h.flush();assert.equal(h.svg.height,261);h.content.baseHeight+=50;
  h.setResultTransition(true);h.resize();h.flush();assert.equal(h.svg.height,261);
  h.setResultTransition(false);h.resize();h.flush();assert.equal(h.svg.height,211);h.cleanup();
});

test('airbase details keep map fitting suspended until they close',()=>{
  const h=harness();h.setAirbaseOpen(true);h.flush();assert.equal(h.svg.height,235);
  h.setAirbaseOpen(false);h.setMapTransition(true);h.resize();h.flush();assert.equal(h.svg.height,235);
  h.setMapTransition(false);h.resize();h.flush();assert.equal(h.svg.height,261);h.cleanup();
});

test('the settled section gap remains available while details are open',()=>{
  const h=harness(240);h.flush();assert.equal(h.gap(),17.25);
  for(const setOpen of [h.setRouteOpen,h.setCombatOpen,h.setAirbaseOpen]){
    setOpen(true);h.resize();h.flush();assert.equal(h.removedGap(),0);
    setOpen(false);h.resize();h.flush();assert.equal(h.gap(),17.25);
  }
  h.cleanup();
});

test('pausing map fitting preserves the settled layout for the task closing animation',()=>{
  const h=harness(240);h.flush();h.cleanup();
  assert.equal(h.removedGap(),0);assert.equal(h.removedHeight(),0);
});

test('a resized task view can settle the map before starting its closing animation',()=>{
  const h=harness();h.flush();h.content.baseHeight+=50;
  assert.equal(createMapFit.fitNow(h.left),true);assert.equal(h.svg.height,211);h.cleanup();
});
test('preparing a resized task view leaves an expanded airbase map compact',()=>{
  const h=harness();h.flush();h.setAirbaseOpen(true);h.content.baseHeight+=50;
  assert.equal(createMapFit.fitNow(h.left),false);assert.equal(h.svg.height,261);h.cleanup();
});
