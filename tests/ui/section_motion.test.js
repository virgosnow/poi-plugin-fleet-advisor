'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {listen,shouldAnimate}=require('../../src/ui/components/section_motion');

function fixture(){
  let callback,frame,timer,resize,reduce=false;const calls=[],cancels=[],attributes=new Set(),properties=new Map();
  const win={requestAnimationFrame:fn=>(frame=fn,1),cancelAnimationFrame:()=>{frame=null;},matchMedia:()=>({matches:reduce}),
    setTimeout:fn=>(timer=fn,1),clearTimeout:()=>{timer=null;},addEventListener:(name,fn)=>{if(name==='resize')resize=fn;},removeEventListener:()=>{resize=null;},
    CSS:{supports:()=>true},getComputedStyle:()=>({blockSize:'72px'})};
  const detail={open:false,getClientRects:()=>[1],style:{setProperty:(key,value)=>properties.set(key,value)},get offsetHeight(){assert.fail('no detail layout checkpoint');}};
  const section={isConnected:true,rect:{top:100,height:50},getClientRects:()=>[1],getBoundingClientRect(){return {...this.rect};},
    animate:(keyframes,options)=>{const item={keyframes,options,cancel(){cancels.push(item);}};calls.push(item);return item;}};
  const node={ownerDocument:{defaultView:win},contains:()=>true,querySelectorAll:()=>[section],querySelector:()=>detail,
    get offsetHeight(){assert.fail('no map layout checkpoint');},
    addEventListener:(name,fn)=>{callback=fn;},removeEventListener:()=>{callback=null;},
    setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name),hasAttribute:name=>attributes.has(name)};
  const trigger={disabled:false,map:false,expedition:false,matches:selector=>selector==='.paa-wb-arrival,.paa-balance-toggle,.paa-wb-threat,.paa-airbase-disclosure>.paa-airbase-toggle'&&trigger.map||selector==='.paa-exp-requirements>summary,.paa-exp-outcome'&&trigger.expedition},target={closest:selector=>selector.includes('paa-quest')?null:trigger};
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
  f.node.querySelector=selector=>selector.includes('.paa-exp-income')?income:f.detail;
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
test('expanded forecast background animates on close while expedition remains unchanged',()=>{
  const node={contains:()=>true};
  for(const [cardSelector,openSelector] of [['.paa-wb-threat','.paa-balance-toggle[aria-expanded=true]'],
    ['.paa-exp-outcome','.paa-exp-requirements[open]']]){
    let open=true;
    const card={matches:selector=>selector===cardSelector,querySelector:selector=>selector===openSelector&&open?{}:null};
    const target={closest:selector=>selector.includes('.paa-wb-arrival[aria-expanded]')?card:null};
    assert.equal(shouldAnimate(node,{target,button:0}),cardSelector==='.paa-wb-threat');
    open=false;assert.equal(shouldAnimate(node,{target,button:0}),true);
  }
});
