'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {listen,shouldAnimate}=require('../../src/ui/components/section_motion');

function fixture(){
  let callback,frame,timer,reduce=false;const calls=[],cancels=[],attributes=new Set();
  const win={requestAnimationFrame:fn=>(frame=fn,1),cancelAnimationFrame:()=>{frame=null;},matchMedia:()=>({matches:reduce}),
    setTimeout:fn=>(timer=fn,1),clearTimeout:()=>{timer=null;}};
  const section={isConnected:true,rect:{top:100,height:50},getClientRects:()=>[1],getBoundingClientRect(){return {...this.rect};},
    animate:(keyframes,options)=>{const item={keyframes,options,cancel(){cancels.push(item);}};calls.push(item);return item;}};
  const node={ownerDocument:{defaultView:win},contains:()=>true,querySelectorAll:()=>[section],
    addEventListener:(name,fn)=>{callback=fn;},removeEventListener:()=>{callback=null;},
    setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name)};
  const trigger={disabled:false,map:false,matches:selector=>selector==='.paa-wb-arrival,.paa-balance-toggle,.paa-wb-threat,.paa-airbase-disclosure>summary'&&trigger.map},target={closest:()=>trigger};
  const click=()=>callback({target,button:0});
  return {node,section,calls,cancels,attributes,click,flush:()=>{const fn=frame;frame=null;fn?.();},
    finish:()=>{const fn=timer;timer=null;fn?.();},reduce:value=>{reduce=value;},target,trigger};
}
test('disclosures animate displaced and enlarged sections, then cancel on interruption and cleanup',()=>{
  const f=fixture(),stop=listen(f.node);f.click();f.section.rect={top:145,height:90};f.flush();
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].keyframes[0].transform,'translateY(-45px)');
  assert.match(f.calls[0].keyframes[0].clipPath,/40px/);assert.equal(f.calls[0].options.duration,380);
  f.click();assert.equal(f.cancels.length,1);f.section.rect={top:100,height:50};f.flush();
  assert.equal(f.calls.length,2);stop();assert.equal(f.cancels.length,2);
});
test('map fitting is suspended across map transitions, including rapid toggles',()=>{
  const f=fixture(),stop=listen(f.node);f.trigger.map=true;f.click();assert(f.attributes.has('data-map-transition'));
  f.flush();f.click();assert(f.attributes.has('data-map-transition'));f.flush();f.finish();
  assert(!f.attributes.has('data-map-transition'));f.click();assert(f.attributes.has('data-map-transition'));
  stop();assert(!f.attributes.has('data-map-transition'));
});
test('reduced motion and unrelated or disabled controls do not start a transition',()=>{
  const f=fixture(),stop=listen(f.node);f.reduce(true);f.click();f.flush();assert.equal(f.calls.length,0);
  f.reduce(false);f.trigger.disabled=true;f.click();f.flush();assert.equal(f.calls.length,0);
  assert.equal(shouldAnimate(f.node,{target:{closest:()=>null}}),false);
  assert.equal(shouldAnimate(f.node,{target:f.target,button:2}),false);stop();
});
