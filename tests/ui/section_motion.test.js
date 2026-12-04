'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {listen,shouldAnimate}=require('../../src/ui/components/section_motion');

function fixture(){
  let callback,frame,timer,resize,reduce=false;const calls=[],cancels=[],attributes=new Set(),properties=new Map();
  const win={requestAnimationFrame:fn=>(frame=fn,1),cancelAnimationFrame:()=>{frame=null;},matchMedia:()=>({matches:reduce}),
    setTimeout:fn=>(timer=fn,1),clearTimeout:()=>{timer=null;},addEventListener:(name,fn)=>{if(name==='resize')resize=fn;},removeEventListener:()=>{resize=null;},
    CSS:{supports:()=>true},getComputedStyle:()=>({blockSize:'72px'})};
  const detail={open:false,getClientRects:()=>[1],style:{setProperty:(key,value)=>properties.set(key,value)},offsetHeight:1};
  const section={isConnected:true,rect:{top:100,height:50},getClientRects:()=>[1],getBoundingClientRect(){return {...this.rect};},
    animate:(keyframes,options)=>{const item={keyframes,options,cancel(){cancels.push(item);}};calls.push(item);return item;}};
  const node={ownerDocument:{defaultView:win},contains:()=>true,querySelectorAll:()=>[section],querySelector:()=>detail,
    addEventListener:(name,fn)=>{callback=fn;},removeEventListener:()=>{callback=null;},
    setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name),hasAttribute:name=>attributes.has(name)};
  const trigger={disabled:false,map:false,expedition:false,matches:selector=>selector==='.paa-wb-arrival,.paa-balance-toggle,.paa-wb-threat,.paa-airbase-disclosure>.paa-airbase-toggle'&&trigger.map||selector==='.paa-exp-requirements>summary,.paa-exp-outcome'&&trigger.expedition},target={closest:()=>trigger};
  const click=()=>callback({target,button:0});
  return {node,section,calls,cancels,attributes,click,detail,properties,resize:()=>resize?.(),flush:()=>{const fn=frame;frame=null;fn?.();},
    finish:()=>{const fn=timer;timer=null;fn?.();},reduce:value=>{reduce=value;},target,trigger};
}
test('disclosures animate displaced and enlarged sections, then cancel on interruption and cleanup',()=>{
  const f=fixture(),stop=listen(f.node);f.click();f.section.rect={top:145,height:90};f.flush();
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].keyframes[0].transform,'translateY(-45px)');
  assert.match(f.calls[0].keyframes[0].clipPath,/40px/);assert.equal(f.calls[0].options.duration,380);
  f.click();assert.equal(f.cancels.length,1);f.section.rect={top:100,height:50};f.flush();
  assert.equal(f.calls.length,2);stop();assert.equal(f.cancels.length,2);
});
test('a quick reversal records the visible position before cancelling the prior animation',()=>{
  const f=fixture(),stop=listen(f.node);f.click();f.section.rect={top:200,height:50};f.flush();
  assert.equal(f.calls.length,1);
  f.section.rect={top:150,height:50};f.calls[0].cancel=()=>{f.section.rect={top:300,height:50};};
  f.click();f.flush();assert.equal(f.calls.length,2);
  assert.equal(f.calls[1].keyframes[0].transform,'translateY(-150px)');stop();
});
test('expedition disclosure measures its bounded content before animating and after resizing',()=>{
  const f=fixture(),stop=listen(f.node);f.trigger.expedition=true;f.click();f.detail.open=true;f.flush();
  assert.equal(f.properties.get('--paa-exp-target-height'),'72px');
  assert(!f.attributes.has('data-exp-measure'));assert(!f.attributes.has('data-exp-primed'));
  f.properties.clear();f.resize();assert.equal(f.properties.get('--paa-exp-target-height'),'72px');
  f.properties.clear();f.node.setAttribute('data-quest-transition','true');f.resize();assert.equal(f.properties.size,0);
  stop();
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
  assert.equal(f.calls[0].options.easing,'cubic-bezier(.4,0,.2,1)');stop();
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
