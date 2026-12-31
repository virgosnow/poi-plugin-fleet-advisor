'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {listen,shouldAnimate}=require('../../src/ui/components/section_motion');

function fixture(){
  let callback,frame,timer,resize,reduce=false;const calls=[],cancels=[],attributes=new Set(),properties=new Map();
  const win={requestAnimationFrame:fn=>(frame=fn,1),cancelAnimationFrame:()=>{frame=null;},matchMedia:()=>({matches:reduce}),
    setTimeout:fn=>(timer=fn,1),clearTimeout:()=>{timer=null;},addEventListener:(name,fn)=>{if(name==='resize')resize=fn;},removeEventListener:()=>{resize=null;},
    CSS:{supports:()=>true},getComputedStyle:()=>({blockSize:'72px'})};
  const detail={open:false,getClientRects:()=>[1],style:{setProperty:(key,value)=>properties.set(key,value)},get offsetHeight(){assert.fail('no detail layout checkpoint');}};
  const section={isConnected:true,querySelectorAll:()=>[],rect:{top:100,height:50},getClientRects:()=>[1],getBoundingClientRect(){return {...this.rect};},
    animate:(keyframes,options)=>{const item={keyframes,options,cancel(){cancels.push(item);}};calls.push(item);return item;}};
  const content={animate:section.animate,querySelector:()=>section,querySelectorAll:()=>[]};
  section.parentElement=content;
  const node={ownerDocument:{defaultView:win},contains:()=>true,querySelectorAll:()=>[section],querySelector:s=>s==='.paa-wb-calculation-content'?content:detail,
    get offsetHeight(){assert.fail('no map layout checkpoint');},
    addEventListener:(name,fn)=>{callback=fn;},removeEventListener:()=>{callback=null;},
    setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name),hasAttribute:name=>attributes.has(name)};
  const trigger={disabled:false,map:false,expedition:false,matches:selector=>selector.includes('.paa-wb-arrival[aria-expanded]')&&trigger.map||selector==='.paa-exp-requirements>summary'&&trigger.expedition},target={closest:selector=>selector.includes('paa-quest')?null:trigger};
  const click=(element=target)=>callback({target:element,button:0});
  return {node,section,calls,cancels,attributes,click,detail,properties,resize:()=>resize?.(),flush:()=>{const fn=frame;frame=null;fn?.();},
    finish:()=>{const fn=timer;timer=null;fn?.();},reduce:value=>{reduce=value;},target,trigger};
}
test('disclosures animate displaced and enlarged sections, then cancel on interruption and cleanup',()=>{
  const f=fixture(),stop=listen(f.node);f.click();f.section.rect={top:145,height:90};f.flush();
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].keyframes[0].transform,'translateY(-8px)');
  assert(f.calls[0].keyframes[0].opacity<1);assert.equal(f.calls[0].keyframes[1].opacity,1);
  assert(f.calls[0].keyframes.every(k=>Object.keys(k).every(key=>['transform','opacity'].includes(key))));
  assert(f.calls[0].options.duration<=180);
  f.click();assert.equal(f.cancels.length,1);f.section.rect={top:100,height:50};f.flush();
  assert.equal(f.calls.length,2);stop();assert.equal(f.cancels.length,2);
});
test('a quick reversal records the visible position before cancelling the prior animation',()=>{
  const f=fixture(),stop=listen(f.node);f.click();f.section.rect={top:200,height:50};f.flush();
  assert.equal(f.calls.length,1);
  f.section.currentCSSZoom=1.25;f.section.rect={top:192.5,height:50};f.calls[0].cancel=()=>{f.section.rect={top:200,height:50};};
  f.click();f.flush();assert.equal(f.calls.length,2);
  assert.equal(f.calls[1].keyframes[0].transform,'translateY(-6px)');stop();
});
test('expedition disclosure measures its bounded content before animating and after resizing',()=>{
  const f=fixture(),stop=listen(f.node);f.trigger.expedition=true;f.click();f.detail.open=true;f.flush();
  assert.equal(f.properties.get('--paa-exp-target-height'),'72px');
  assert(!f.attributes.has('data-exp-measure'));assert(!f.attributes.has('data-exp-primed'));
  f.properties.clear();f.resize();assert.equal(f.properties.get('--paa-exp-target-height'),'72px');
  f.properties.clear();f.node.setAttribute('data-quest-focus','true');f.resize();assert.equal(f.properties.size,0);
  stop();
});
test('section motion leaves the measured reward layout in charge during a quick reversal',()=>{
  const f=fixture(),stop=listen(f.node);
  const income={hasAttribute:name=>name==='data-exp-reward-compact'};
  const find=f.node.querySelector;
  f.node.querySelector=selector=>selector.includes('.paa-exp-income')?income:find(selector);
  f.trigger.expedition=true;f.click();f.detail.open=true;
  f.properties.set('--paa-exp-target-height','96px');
  f.flush();f.resize();
  assert.equal(f.properties.get('--paa-exp-target-height'),'96px');
  stop();
});
test('switching to tasks or resizing interrupts pending and playing disclosures before the next fit',()=>{
  for(const interrupt of ['.paa-quest-disclosure>summary','.paa-quest-focus-row','resize']){
    const f=fixture(),stop=listen(f.node);f.trigger.map=true;
    const interruptMotion=()=>interrupt==='resize'?f.resize():f.click({closest:s=>s.includes(interrupt)?{}:null});
    f.click();f.section.rect.top=150;interruptMotion();f.flush();assert.equal(f.calls.length,0);
    assert(!f.attributes.has('data-map-transition'));
    f.click();f.section.rect.top=200;f.flush();assert.equal(f.calls.length,1);
    interruptMotion();assert.equal(f.cancels.length,1);assert(!f.attributes.has('data-map-transition'));stop();
  }
});
test('a focus commit before the scheduled frame skips all stale section reads',()=>{
  const f=fixture(),stop=listen(f.node);f.trigger.map=true;f.click();f.node.setAttribute('data-quest-focus','true');
  f.section.getBoundingClientRect=()=>assert.fail('old section should no longer be measured');
  f.flush();assert(!f.attributes.has('data-map-transition'));assert.equal(f.calls.length,0);stop();
});
test('measure all sections before applying incoming effects, including pure growth',()=>{
  const f=fixture(),stop=listen(f.node),peer={...f.section,rect:{top:100,height:60}};
  peer.getBoundingClientRect=()=>{assert.equal(f.calls.length,0);return {...peer.rect};};
  f.node.querySelectorAll=()=>[f.section,peer];f.click();f.section.rect.top=106;peer.rect.height=90;f.flush();
  assert.equal(f.calls.length,2);assert.equal(f.calls[1].keyframes[0].transform,'translateY(0px)');stop();
});
test('map fitting is suspended across map transitions, including rapid toggles',()=>{
  const f=fixture(),stop=listen(f.node);f.trigger.map=true;f.click();assert(f.attributes.has('data-map-transition'));
  f.flush();f.click();assert(f.attributes.has('data-map-transition'));f.flush();f.finish();
  assert(!f.attributes.has('data-map-transition'));f.click();assert(f.attributes.has('data-map-transition'));
  stop();assert(!f.attributes.has('data-map-transition'));
});
function mapFixture(){
  const f=fixture(),win=f.node.ownerDocument.defaultView,active=new Set();
  function element(height){
    return {height,currentCSSZoom:1.25,getBoundingClientRect(){return {height:this.height*1.25,top:(this.top||0)*1.25};},
      animate(frames,timing){
        const a={frames,timing,cancel(){active.delete(a);}};this.animation=a;active.add(a);return a;
      }};
  }
  const layer=element(300),viewport=element(300),map=element(365),bar=element(20),scroll=element(440);
  layer.parentElement=viewport;layer.querySelector=()=>({});viewport.matches=()=>true;viewport.closest=()=>map;
  map.querySelector=s=>s==='.paa-wb-progress-reveal'?bar:null;
  f.node.querySelector=s=>s.includes('paa-map-real-scroll')?layer:s.includes('paa-balance-scroll')?scroll:null;
  win.getComputedStyle=e=>({height:e.height+'px',opacity:e.height?'1':'0',marginTop:e.height?'8px':'0px',paddingBlock:e.padding});
  return {f,active,element,layer,viewport,bar,scroll,map};
}
test('real map disclosures scale one layer, reveal a stable forecast and reverse from visible height',()=>{
  const {f,active,layer,viewport,bar,scroll}=mapFixture(),stop=listen(f.node);
  f.trigger.map=true;f.click();assert(f.attributes.has('data-detail-motion'));
  viewport.height=200;bar.height=0;f.flush();
  assert.deepEqual(layer.animation.frames,[{transform:'scale(1.5)'},{transform:'scale(1)'}]);
  assert.deepEqual(viewport.animation.frames,[{height:'300px'},{height:'200px'}]);
  assert.deepEqual(scroll.animation.frames.map(k=>k.flex),['0 0 440px','0 0 440px']);
  assert.equal(bar.animation.timing.duration,220);
  const previous=[...active];viewport.height=240;bar.height=8;
  f.click();assert(previous.every(a=>!active.has(a)));
  viewport.height=300;bar.height=20;f.flush();
  assert.equal(layer.animation.frames[0].transform,'scale(0.8)');
  assert.equal(viewport.animation.frames[0].height,'240px');
  f.resize();assert.equal(active.size,0);assert(!f.attributes.has('data-detail-motion'));
  f.click();f.flush();f.finish();assert.equal(active.size,0);assert(!f.attributes.has('data-map-transition'));
  stop();
});
test('closing clips long rules at the visible height and fits the compact forecast before motion',()=>{
  for(const kind of ['route','forecast']){
    const {f,active,element,viewport,bar,map,layer}=mapFixture(),stop=listen(f.node);
    const initial=kind==='route'?498:36,route=element(initial),rules=element(454),preview=element(220);
    const threat=element(498);
    let open=true,fit=false;
    route.isConnected=true;route.querySelector=()=>kind==='route'?rules:null;
    const find=f.node.querySelector;
    const calculation={getClientRects(){assert.equal(active.size,0);fit=true;return [];},querySelector:()=>({})};
    f.node.querySelector=s=>({
      '.paa-wb-map-section':map,'.paa-wb-calculation-region':calculation,
      '.paa-wb-route-status':route,'.paa-forecast-preview':preview,
      '.paa-wb-threat':threat,
    })[s]||(s.includes('aria-expanded=true')&&open?route:find(s));
    threat.padding='5px';map.height=214;viewport.top=7;viewport.height=200;bar.height=0;f.trigger.map=true;f.click();
    threat.padding='14px';map.height=365;viewport.top=9;
    open=false;route.height=54;rules.height=610;viewport.height=300;bar.height=20;
    f.section.rect.top+=140;f.flush();
    assert(fit);assert.deepEqual(route.animation.frames.map(k=>k.height),[initial+'px','54px']);
    assert.equal(route.animation.timing,viewport.animation.timing);
    assert.deepEqual(map.animation.frames.map(k=>k.height),['214px','365px']);
    assert.deepEqual(threat.animation.frames.map(k=>k.paddingBlock),['5px','14px']);
    assert.equal(threat.animation.timing,map.animation.timing);
    assert.equal(viewport.animation.frames[0].transform,'translateY(-2px)');
    assert.equal(layer.animation.frames[0].transform,'scale('+200/300+')');
    const gauge=[...active].find(a=>a.frames[0].translate);
    assert.deepEqual(gauge.frames,[{translate:'0 -102px'},{translate:'0 0'}]);
    assert.equal(gauge.timing,map.animation.timing);
    if(kind==='route')assert(rules.animation.frames.every(k=>k.height==='454px'));
    else assert(!rules.animation);
    assert.deepEqual(preview.animation.frames.map(k=>k.opacity),[0,1]);
    assert.equal(f.calls.length,0,'do not add a second displacement to the returning cards');
    f.finish();assert.equal(active.size,0);assert(!f.attributes.has('data-detail-motion'));stop();
  }
});
test('closing on a wide panel balances the top margin against both changing gaps',()=>{
  const {f,element,map}=mapFixture(),controls=element(100),route=element(36),content=element(395);
  const win=f.node.ownerDocument.defaultView,style=win.getComputedStyle,find=f.node.querySelector;
  let open=true;
  route.isConnected=true;route.querySelector=()=>null;
  f.node.animate=element(0).animate;
  f.node.querySelector=s=>({
    '.paa-wb-route-status':route,'.paa-wb-context-controls':controls,'.paa-wb-calculation-content':content,
  })[s]||(s.includes('aria-expanded=true')&&open?route:find(s));
  win.getComputedStyle=e=>({...style(e),rowGap:open?'8px':'12px',marginBottom:open?'4px':'0px'});
  const stop=listen(f.node);
  f.trigger.map=true;f.click();open=false;f.flush();
  assert.deepEqual(controls.animation.frames,[{marginBottom:'4px'},{marginBottom:'0px'}]);
  for(const el of [content,f.node]){
    assert.deepEqual(el.animation.frames,[{rowGap:'8px'},{rowGap:'12px'}]);
    assert.equal(el.animation.timing,map.animation.timing);
  }
  stop();
});
test('map resizing keeps the boss progress out of the card reveal clip',()=>{
  const f=fixture(),stop=listen(f.node);f.trigger.map=true;f.section.matches=selector=>selector==='.paa-wb-map-section';
  f.click();f.section.rect={top:130,height:90};f.flush();
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].keyframes[0].clipPath,undefined);
  assert.equal(f.calls[0].options.easing,'ease-out');stop();
});
test('reduced motion and unrelated or disabled controls do not start a transition',()=>{
  const f=fixture(),stop=listen(f.node);f.reduce(true);f.click();f.flush();assert.equal(f.calls.length,0);
  f.reduce(false);f.trigger.disabled=true;f.click();f.flush();assert.equal(f.calls.length,0);
  assert.equal(shouldAnimate(f.node,{target:{closest:()=>null}}),false);
  assert.equal(shouldAnimate(f.node,{target:f.target,button:2}),false);stop();
});
test('route rules and forecast details animate on card clicks but not on links or scrollbars',()=>{
  const node={contains:()=>true};
  for(const [kind,scroll] of [['route-status','paa-wb-route-rules-scroll'],['threat','paa-balance-table-scroll']]){
    const matches=s=>s.includes('.paa-wb-'+kind+'[data-expandable=true]');
    const card={matches};
    const target={closest:s=>matches(s)?card:null};
    assert(shouldAnimate(node,{target,button:0}));
    const link={closest:s=>matches(s)?card:s.includes('a,button')?{}:null};
    assert(!shouldAnimate(node,{target:link,button:0}));
    const port={...target,matches:s=>s.includes('.'+scroll),getBoundingClientRect:()=>({left:10,top:10}),
      clientLeft:0,clientTop:0,clientWidth:200,clientHeight:100,currentCSSZoom:1.25};
    assert(shouldAnimate(node,{target:port,clientX:240,clientY:125}));
    assert(!shouldAnimate(node,{target:port,clientX:265,clientY:125}));
    assert(!shouldAnimate(node,{target:port,clientX:240,clientY:140}));
  }
  const target={closest:s=>s.includes('.paa-exp-outcome')?{}:null};
  assert(!shouldAnimate(node,{target,button:0}),'only the forwarded summary click starts motion');
});
test('expedition animates the full card height once without a second displacement',()=>{
  const f=fixture(),stop=listen(f.node);f.trigger.expedition=true;
  f.click();f.detail.open=true;f.section.rect.height=160;f.flush();
  assert(f.attributes.has('data-exp-motion'));
  assert.equal(f.calls.length,1);
  assert.deepEqual(f.calls[0].keyframes.map(frame=>frame.height),['50px','160px']);
  f.section.rect.height=91;f.click();f.detail.open=false;f.section.rect.height=50;f.flush();
  assert.equal(f.cancels.length,1);
  assert.deepEqual(f.calls[1].keyframes.map(frame=>frame.height),['91px','50px']);
  f.finish();assert(!f.attributes.has('data-exp-motion'));stop();
});

test('clearing expedition motion cannot restart native details sizing',()=>{
  const styles=require('../../src/ui/components/disclosure_cue_styles');
  assert.match(styles,/\.paa-exp-requirements::details-content\s*\{transition:none\}/);
  assert.doesNotMatch(styles,/\.paa-exp-requirements::details-content\s*\{transition:block-size/);
});
