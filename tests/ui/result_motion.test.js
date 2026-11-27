'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {capture,animate,stop,createResultMotion}=require('../../src/ui/components/result_motion');

function fixture(){
  const calls=[],attributes=new Set();let timer=null,reduced=false;
  const listeners=new Map();
  const win={matchMedia:()=>({matches:reduced}),setTimeout:fn=>(timer=fn,1),clearTimeout:()=>{timer=null;},
    addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
  const make=height=>({height,getClientRects:()=>[1],getBoundingClientRect(){return {height:this.height};},
    animate(frames,options){const animation={frames,options,cancelled:false,cancel(){this.cancelled=true;}};calls.push(animation);return animation;}});
  const svg=make(150),route=make(100),forecast=make(180),items={
    '.paa-wb-map-section .paa-map-scroll>svg:not(.zoomed)':svg,'.paa-wb-route-status':route,'.paa-wb-threat':forecast};
  const node={ownerDocument:{defaultView:win},querySelector:selector=>items[selector]||null,
    hasAttribute:name=>attributes.has(name),setAttribute:name=>attributes.add(name),removeAttribute:name=>attributes.delete(name),
    addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
  return {node,svg,route,forecast,calls,attributes,state:{node,win,timer:null,animations:[]},
    finish:()=>timer?.(),interrupt:name=>listeners.get(name)?.(),reduce:value=>{reduced=value;}};
}
test('asynchronous result animates the map and both growing and shrinking cards',()=>{
  const f=fixture(),before=capture(f.node);f.svg.height=120;f.route.height=145;f.forecast.height=130;
  animate(f.node,before,f.state);
  assert.equal(f.calls.length,3);assert(f.attributes.has('data-result-transition'));
  assert.deepEqual(f.calls.map(call=>[call.frames[0].height||call.frames[0].maxHeight,call.frames[1].height||call.frames[1].maxHeight]),
    [['150px','120px'],['100px','145px'],['180px','130px']]);
  f.finish();assert(!f.attributes.has('data-result-transition'));assert(f.calls.every(call=>call.cancelled));
});
test('reduced motion and an active task transition do not animate result changes',()=>{
  const f=fixture(),before=capture(f.node);f.route.height=140;f.reduce(true);animate(f.node,before,f.state);
  f.reduce(false);f.attributes.add('data-quest-transition');animate(f.node,before,f.state);
  assert.equal(f.calls.length,0);stop(f.state);
});
test('a user interaction cancels a running result animation and releases map fitting',()=>{
  const f=fixture(),before=capture(f.node);f.route.height=140;animate(f.node,before,f.state);
  f.interrupt('click');assert(!f.attributes.has('data-result-transition'));assert(f.calls.every(call=>call.cancelled));
});
test('a later asynchronous combat result also animates its height change',()=>{
  const f=fixture(),ref={current:f.node},refs=[],effects=[];let refIndex=0,effectIndex=0;
  const React={useRef(value){const i=refIndex++;return refs[i]||(refs[i]={current:value});},
    useLayoutEffect(fn,deps){const i=effectIndex++,old=effects[i];if(!old||deps.some((value,n)=>value!==old.deps[n])){old?.cleanup?.();effects[i]={deps,cleanup:fn()};}},
    useEffect(){}};
  const useMotion=createResultMotion(React),render=revision=>{refIndex=0;effectIndex=0;useMotion(ref,{kind:'normal',hidden:false,pending:false,route:'route',revision});};
  render(0);f.forecast.height=230;render(1);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].frames[0].height,'180px');assert.equal(f.calls[0].frames[1].height,'230px');
  f.finish();assert(!f.attributes.has('data-result-transition'));
});
