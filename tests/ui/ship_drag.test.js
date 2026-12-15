'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');

function fixture(){
  const listeners=new Map(),swaps=[],ghosts=[],frames=new Map(),hits=[];let scroll=0,next=0;
  const classes=()=>{const values=new Set();return {add:x=>values.add(x),remove:x=>values.delete(x),contains:x=>values.has(x)};};
  const scrollAreas=()=>({'.paa-fleet-ship-heading':{scrollTop:0,scrollLeft:0},'.paa-wb-gears':{scrollTop:0,scrollLeft:0}});
  const cards=Array.from({length:6},(_,i)=>({dataset:{fleetSlot:String(i),shipId:String(100+i),empty:'false'},classList:classes(),
    areas:scrollAreas(),querySelector(selector){return this.areas[selector];},
    closest(selector){return selector==='[data-fleet-slot]'?this:null;},
    getBoundingClientRect(){return {left:i%2*210,top:Math.floor(i/2)*210-scroll,width:200,height:200};},
    cloneNode(deep){
      assert(deep);const open=!!this.attributesOpen;
      const attrs={'data-ship-id':this.dataset.shipId,'data-fleet-slot':this.dataset.fleetSlot,'data-attribute-motion':'playing'};
      const detail={removed:false,id:'attr-'+i,remove(){this.removed=true;},removeAttribute(key){delete this[key];}};
      const measure={remove(){this.removed=true;}};
      return {detail,measure,classList:classes(),style:{},attrs,areas:scrollAreas(),title:'舰船 '+i,
        setAttribute(key,value){attrs[key]=value;},removeAttribute(key){delete attrs[key];},
        querySelector(selector){return this.areas[selector];},querySelectorAll(selector){
          if(selector==='[id]')return detail.removed?[]:[detail];
          assert.notEqual(selector,'*','do not traverse every descendant');
          return [...(!open&&selector.includes('.paa-collapse[data-open=false]')?[detail]:[]),...(selector.includes('.paa-mechanism-measure')?[measure]:[])];
        },
        appendChild(node){this.hint=node;},showPopover(){assert(ghosts.includes(this));assert.equal(attrs.popover,'manual');this.shown=true;},
        remove(){ghosts.splice(ghosts.indexOf(this),1);}};
    }}));
  const root={classList:classes(),isConnected:true,contains:card=>cards.includes(card)&&!card.disconnected,
    appendChild(node){assert.equal(node.attrs['data-fleet-slot'],undefined);assert.equal(node.attrs['data-ship-id'],undefined);
      node.parentElement=this;ghosts.push(node);},
    addEventListener:(type,fn)=>listeners.set('root:'+type,fn),removeEventListener:type=>listeners.delete('root:'+type)};
  const window={addEventListener:(type,fn,capture)=>listeners.set(type,{fn,capture}),removeEventListener:type=>listeners.delete(type),
    requestAnimationFrame:fn=>{frames.set(++next,fn);return next;},cancelAnimationFrame:id=>frames.delete(id),
    getComputedStyle(){assert.fail('preview should inherit styles instead of copying computed properties');}};
  const document={createElement:type=>{assert.equal(type,'span');return {};},elementFromPoint(x,y){
    hits.push([x,y]);if(x<0||x>=410||y<0||y>=240||x%210>=200||(y+scroll)%210>=200)return null;
    return cards[Math.floor((y+scroll)/210)*2+Math.floor(x/210)]||null;
  }};
  root.ownerDocument=document;document.defaultView=window;
  // Portal content belongs to a child document; using main-window globals fails.
  const context={module:{exports:{}}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../../src/ui/components/ship_drag'),'utf8'),context);
  const dispose=context.module.exports(root,(a,b)=>{assert.equal(ghosts.length,0);swaps.push([a,b]);});
  const pointer=(type,x,y,extra={})=>{const e={target:cards[0],button:0,pointerId:1,clientX:x,clientY:y,preventDefault(){this.prevented=true;},...extra};
    (type==='pointerdown'?listeners.get('root:'+type):listeners.get(type)?.fn)?.(e);return e;};
  const flush=()=>{const pending=[...frames.values()];frames.clear();for(const fn of pending)fn();};
  return {cards,root,swaps,ghosts,listeners,dispose,pointer,frames,flush,hits,
    start(){pointer('pointerdown',40,40);pointer('pointermove',250,60);flush();},
    scrollTo(value,notify=true){scroll=value;if(notify)listeners.get('scroll')?.fn();},
    target:()=>cards.findIndex(c=>c.classList.contains('is-drop-target'))};
}

test('drag interaction suppression starts only after movement and ends on every exit, including a queued frame',()=>{
  for(const exit of ['pointerup','pointercancel','blur','Escape','dispose']){
    const f=fixture();f.pointer('pointerdown',40,40);
    assert.equal(f.root.classList.contains('is-ship-dragging'),false);
    assert(!f.pointer('pointermove',42,42).prevented);assert.equal(f.frames.size,0);
    assert(f.pointer('pointermove',250,60).prevented);f.flush();assert(f.root.classList.contains('is-ship-dragging'));
    f.pointer('pointermove',255,65);assert.equal(f.frames.size,1);
    if(exit==='Escape')f.listeners.get('keydown').fn({key:'Escape'});
    else if(exit==='dispose')f.dispose();
    else f.pointer(exit,250,60);
    assert.equal(f.frames.size,0);f.flush();assert.equal(f.ghosts.length,0);assert.equal(f.target(),-1);
    assert.equal(f.root.classList.contains('is-ship-dragging'),false,exit);assert(!f.cards[0].classList.contains('is-dragging'));
    assert.deepEqual(f.swaps,exit==='pointerup'?[[0,1]]:[]);
    if(exit!=='dispose')f.dispose();assert.equal(f.listeners.size,0);
  }
});

test('the top-layer copy preserves expanded attributes and removes hidden duplicates and temporary state',()=>{
  for(const open of [false,true]){
    const f=fixture();f.cards[0].attributesOpen=open;f.start();const ghost=f.ghosts[0];
    assert.equal(ghost.detail.removed,!open);if(open)assert.equal(ghost.detail.id,undefined);
    assert(ghost.measure.removed);assert.equal(ghost.attrs['data-attribute-motion'],undefined);
    assert.equal(ghost.attrs['aria-hidden'],'true');assert.equal(ghost.attrs.inert,'');assert(ghost.shown);
    assert.equal(f.cards[0].attributesOpen,open);assert.equal(f.cards[0].dataset.shipId,'100');
    f.pointer('pointercancel',250,60);f.dispose();
  }
});

test('the preview stays in the same theme, font, language and container context with its scroll offsets',()=>{
  const f=fixture();f.root.dataset={windowsFont:'ja-JP',theme:'dark'};f.root.lang='ja-JP';
  f.cards[0].attributesOpen=true;const areas=f.cards[0].areas;
  areas['.paa-fleet-ship-heading'].scrollTop=12;areas['.paa-wb-gears'].scrollLeft=3;
  f.start();const ghost=f.ghosts[0];
  assert.equal(ghost.parentElement,f.root);assert.equal(ghost.title,'舰船 0');assert.deepEqual(ghost.areas,areas);
  assert.equal(ghost.hint.textContent,'与第 2 位交换');assert(ghost.classList.contains('paa-drag-ghost'));
  const styles=require('../../src/ui/shell/styles');
  assert.match(styles,/\.paa-wb-ships>\.paa-wb-ship\.paa-drag-ghost\{position:fixed;[^}]*overflow:visible/);
  assert.match(styles,/\.paa-drag-ghost \*\{[^}]*pointer-events:none!important/);
  assert.match(styles,/\.paa-fleet-ship-stats dt::after\{[^}]*content:''/);
  assert.match(styles,/\.paa-portrait-sparkles i::before/);
  f.dispose();
});

test('movement and nested scrolling share one hit test at the newest pointer coordinates per frame',()=>{
  const f=fixture();f.pointer('pointerdown',40,40);f.pointer('pointermove',245,60);f.scrollTo(180);f.pointer('pointermove',260,70);
  assert.equal(f.frames.size,1);assert.equal(f.ghosts.length,0);assert.equal(f.hits.length,0);f.flush();
  assert.deepEqual(f.hits,[[260,70]]);assert.equal(f.target(),3);assert.equal(f.ghosts[0].hint.textContent,'与第 4 位交换');
  assert.equal(f.ghosts[0].style.transform,'translate(220px,30px) rotate(1deg)');
  f.scrollTo(0);f.pointer('pointermove',45,55);f.pointer('pointermove',50,60);f.flush();
  assert.equal(f.hits.length,2);assert.equal(f.target(),-1);assert.equal(f.ghosts[0].hint.textContent,'拖动调整顺序');f.dispose();
});

test('scrolling both ways retargets a stationary drag and preserves its floating position',()=>{
  const f=fixture();f.start();assert.equal(f.target(),1);const position={...f.ghosts[0].style};
  assert.equal(f.listeners.get('scroll').capture,true,'capture nested non-bubbling scrolls');
  f.scrollTo(180);f.flush();assert.equal(f.target(),3);assert.deepEqual(f.ghosts[0].style,position);
  f.scrollTo(0);f.flush();assert.equal(f.target(),1);
  f.scrollTo(180);f.pointer('pointerup',250,60);assert.deepEqual(f.swaps,[[0,3]]);
  assert.equal(f.ghosts.length,0);assert.equal(f.target(),-1);f.dispose();assert.equal(f.listeners.size,0);
});

test('grab offset survives scrolling before the first drag movement',()=>{
  const f=fixture();f.pointer('pointerdown',40,40);f.scrollTo(80);f.pointer('pointermove',60,50);f.flush();
  assert.equal(f.ghosts[0].style.top,'0px');assert.equal(f.ghosts[0].style.transform,'translate(20px,10px) rotate(1deg)');f.dispose();
});

test('a drag starting after page scroll uses the current viewport grab position at fractional zoom',()=>{
  for(const zoom of [1,.8,1.25]){
    const f=fixture();f.cards[2].currentCSSZoom=zoom;f.scrollTo(160);f.pointer('pointerdown',40,80,{target:f.cards[2]});f.pointer('pointermove',250,90);f.flush();
    const style=f.ghosts[0].style;assert.equal(style.top,50/zoom+'px');assert.equal(style.width,200/zoom+'px');assert.equal(style.height,200/zoom+'px');
    assert.equal(style.transformOrigin,`${40/zoom}px ${30/zoom}px`);assert.equal(style.transform,`translate(${210/zoom}px,${10/zoom}px) rotate(1deg)`);
    assert.equal(f.target(),3);f.pointer('pointerup',250,90);assert.deepEqual(f.swaps,[[2,3]]);f.dispose();
  }
});

test('release rechecks the actual card even before a queued scroll event arrives',()=>{
  const f=fixture();f.start();f.scrollTo(180,false);assert.equal(f.target(),1);f.pointer('pointerup',250,60);
  assert.deepEqual(f.swaps,[[0,3]]);f.dispose();
});

test('a release before the first paint swaps using the final position without mounting a preview',()=>{
  const f=fixture();f.pointer('pointerdown',40,40);f.pointer('pointermove',50,50);f.pointer('pointerup',250,60);
  assert.deepEqual(f.swaps,[[0,1]]);assert.equal(f.frames.size,0);f.flush();assert.equal(f.ghosts.length,0);f.dispose();
});

test('leaving the clipped viewport, an empty destination or a detached source cannot swap the last hovered card',()=>{
  for(const change of ['outside','empty','detached','reordered']){
    const f=fixture();f.start();assert.equal(f.target(),1);
    if(change==='empty')f.cards[1].dataset.empty='true';
    if(change==='detached')f.cards[0].disconnected=true;
    if(change==='reordered')f.cards[0].dataset.fleetSlot='2';
    f.pointer('pointerup',250,change==='outside'?260:60);assert.deepEqual(f.swaps,[]);assert.equal(f.ghosts.length,0);f.dispose();
  }
});

test('clicks, scroll-only gestures, controls, unrelated pointers and cancellation do not swap',()=>{
  const f=fixture();f.pointer('pointerdown',40,40);f.scrollTo(180);f.pointer('pointerup',250,60);assert.deepEqual(f.swaps,[]);
  f.scrollTo(0);f.pointer('pointerdown',40,40,{target:{closest:selector=>selector==='[data-fleet-slot]'?f.cards[0]:{}}});
  f.pointer('pointermove',250,60);assert.equal(f.frames.size,0);f.start();
  for(const type of ['pointerdown','pointerup','pointercancel'])f.pointer(type,250,60,{target:f.cards[1],pointerId:2});
  assert.equal(f.ghosts.length,1);assert.deepEqual(f.swaps,[]);
  f.pointer('pointercancel',250,60);assert.equal(f.ghosts.length,0);assert.deepEqual(f.swaps,[]);f.dispose();
});
