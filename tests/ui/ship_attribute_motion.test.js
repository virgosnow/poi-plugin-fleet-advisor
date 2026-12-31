'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {prepare}=require('../../src/ui/components/ship_attribute_motion');

function fixture(reduced=false){
  let expanded=false,observer,frame;
  const animations=[],events=new Map();
  const win={matchMedia:()=>({matches:reduced}),requestAnimationFrame:fn=>(frame=fn,1),cancelAnimationFrame:()=>{frame=null;},
    MutationObserver:class{constructor(fn){this.fn=fn;}observe(){observer=this;}disconnect(){if(observer===this)observer=null;}},
    addEventListener:(key,fn)=>events.set(key,fn),removeEventListener:key=>events.delete(key),
    getComputedStyle:()=>({paddingRight:'0px',opacity:'.4'})};
  const doc={defaultView:win};
  function element(read){
    return {ownerDocument:doc,getBoundingClientRect:read,animate(frames,options){
      const animation={frames,options,cancel(){this.cancelled=true;}};animations.push(animation);return animation;
    }};
  }
  const heading={...element(()=>({height:expanded?105:38})),offsetWidth:200,get clientWidth(){return expanded?185:200;}};
  const list=element(()=>({top:expanded?160:92,left:0,height:expanded?28:100}));
  const slot=Object.assign(element(()=>({left:expanded?32:0,top:expanded?160:126,width:expanded?28:200,height:25})),
    {clientLeft:1,querySelector:()=>element(()=>({left:expanded?36:20}))});
  list.children=[slot];list.querySelectorAll=()=>[element(()=>({}))];
  const button={getAttribute:()=>String(expanded)};
  const card=Object.assign(element(()=>({})),{dataset:{},isConnected:true,querySelector:key=>({
    '.paa-fleet-portrait-toggle':button,'.paa-fleet-ship-heading':heading,'.paa-wb-gears':list})[key]});
  list.parentElement=card;
  return {card,list,animations,events,commit(value){expanded=value;observer?.fn();},nextFrame(){frame?.();}};
}

test('all closed cards flow slots by available height without changing the expanded icon row',()=>{
  const styles=require('../../src/ui/components/panel_layout_styles');
  const grid=styles.match(/[^{}]*\.paa-wb-gears\s*\{[^{}]*grid-auto-flow:column[^{}]*\}/)?.[0];
  assert.ok(grid,'the slot grid fills down before starting a second column');
  assert.match(grid,/:not\(:has\(\.paa-fleet-portrait-toggle\[aria-expanded=true\]\)\)/);
  assert.doesNotMatch(grid,/:nth-child/,'four- and five-slot lists must also adapt');
  assert.match(grid,/grid-template-rows:repeat\(auto-fit,var\(--paa-slot-height\)\)/);
  assert.match(styles,/\.paa-wb-ship:has\(\.paa-fleet-portrait-toggle\[aria-expanded=true\]\) \.paa-wb-gears\s*\{\s*display:flex/);
});

test('attribute motion carries the original equipment box into the compact row and releases scrolling',()=>{
  const f=fixture();prepare(f.card,true);f.commit(true);
  const [head,list,label,slot]=f.animations;
  assert.equal(f.card.dataset.attributeMotion,'playing');
  assert.deepEqual(head.frames,[{height:'38px',paddingRight:'0px'},{height:'105px',paddingRight:'15px'}]);
  assert.deepEqual(list.frames,[{height:'100px'},{height:'28px'}]);
  assert.deepEqual(label.frames,[{opacity:'1'},{opacity:'0'}]);
  assert.deepEqual(slot.frames.map(k=>k.translate),['0px','0px',undefined,'16px']);
  assert.deepEqual(slot.frames.map(k=>k.transform),['translateY(34px)',undefined,'translateY(0px)','translateY(0px)']);
  assert.equal(slot.frames[0].width,slot.frames[3].width);
  assert.equal(slot.frames[0].paddingLeft,slot.frames[3].paddingLeft);
  assert.equal(slot.frames[3].clipPath,'inset(0 156px 0 16px)');
  assert(f.animations.every(a=>a.options.easing==='cubic-bezier(.25,.65,.3,1)'));
  head.onfinish();
  assert.equal(f.card.dataset.attributeMotion,undefined);assert.equal(f.events.size,0);
  assert(f.animations.every(a=>a.cancelled));
});

test('reversing a disclosure uses the visible size and opacity and stale completion cannot end the new motion',()=>{
  const f=fixture();prepare(f.card,true);f.commit(true);
  f.list.getBoundingClientRect=()=>({top:120,left:0,height:60});
  prepare(f.card,false);
  f.list.getBoundingClientRect=()=>({top:92,left:0,height:100});f.commit(false);
  assert.deepEqual(f.animations[5].frames[0],{height:'60px'});
  assert.deepEqual(f.animations[6].frames[0],{opacity:'.4'});
  assert.deepEqual(f.animations[7].frames.slice(1,3),[
    {offset:.15,transform:'translateY(40px)'},
    {offset:.85,translate:'0px'},
  ]);
  assert(f.animations.slice(4).every(a=>a.options.easing==='cubic-bezier(.25,.65,.3,1)'));
  f.animations[0].onfinish();assert.equal(f.card.dataset.attributeMotion,'playing');
  f.events.get('resize')();assert.equal(f.card.dataset.attributeMotion,undefined);
});

test('reduced motion, an unchanged peer, or an uncommitted toggle starts no animations',()=>{
  for(const [reduced,open,commit] of [[true,true,true],[false,false,true],[false,true,false]]){
    const f=fixture(reduced);prepare(f.card,open);if(commit)f.commit(open);f.nextFrame();
    assert.equal(f.animations.length,0);assert.equal(f.events.size,0);
  }
});
