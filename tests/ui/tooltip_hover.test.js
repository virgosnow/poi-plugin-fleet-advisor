'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const useTooltip=require('../../src/ui/components/tooltip');

test('enemy-name tooltips activate only when their text is truncated',()=>{
  const node=(marked,scrollWidth,clientWidth)=>({hasAttribute:key=>key==='data-tooltip-overflow'&&marked,scrollWidth,clientWidth});
  assert.equal(useTooltip.tooltipAllowed(node(true,120,60)),true);
  assert.equal(useTooltip.tooltipAllowed(node(true,60,60)),false);
  assert.equal(useTooltip.tooltipAllowed(node(false,60,60)),true);
});

test('equipment hover rectangle includes padding but avoids the slot and adjacent status',()=>{
  const icon={getBoundingClientRect:()=>({left:20,right:40,top:22,bottom:42,width:20})};
  const name={getBoundingClientRect:()=>({left:45,right:100,top:24,bottom:40,width:55})};
  const status={getBoundingClientRect:()=>({left:105,right:125,width:20})};
  const group={getBoundingClientRect:()=>({left:0,right:140,top:20,bottom:44}),
    querySelector:selector=>selector.startsWith('.paa-equipment-icon')?icon:name,querySelectorAll:()=>[status]};
  assert(useTooltip.equipmentHoverContains(group,18,20.5));
  assert(useTooltip.equipmentHoverContains(group,103,43.5));
  assert(!useTooltip.equipmentHoverContains(group,17,30),'slot number is outside');
  assert(!useTooltip.equipmentHoverContains(group,104,30),'adjacent status is outside');
  assert(!useTooltip.equipmentHoverContains(group,50,44),'adjacent row is outside');
});

test('equipment icon remains hoverable when its name is visually hidden',()=>{
  const icon={getBoundingClientRect:()=>({left:102,right:122,top:22,bottom:42,width:20})};
  const name={getBoundingClientRect:()=>({left:98,right:99,top:20,bottom:21,width:1})};
  const hiddenCount={getBoundingClientRect:()=>({left:122,right:123,width:1})};
  const group={getBoundingClientRect:()=>({left:98,right:126,top:20,bottom:46}),
    querySelector:selector=>selector.startsWith('.paa-equipment-icon')?icon:name,querySelectorAll:()=>[hiddenCount]};
  assert(useTooltip.equipmentHoverContains(group,103,30));
  assert(useTooltip.equipmentHoverContains(group,121,30));
  assert(!useTooltip.equipmentHoverContains(group,127,30));
});

function harness(structured,tooltipText='测试提示',getStore){
  const events=()=>({listeners:{},addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);},
    removeEventListener(type,fn){this.listeners[type]=(this.listeners[type]||[]).filter(f=>f!==fn);},
    emit(type,event={}){for(const fn of this.listeners[type]||[])fn(event);}});
  const rect={left:20,right:120,top:20,bottom:50,width:100,height:30},doc=events(),win=events(),popovers=[];let currentTip=null;
  const page={...events(),ownerDocument:doc,parentElement:null,contains:n=>n===target||popovers.includes(n),querySelectorAll:()=>popovers};
  const target={dataset:{tooltip:tooltipText,...(structured?{tooltipContent:JSON.stringify({sections:[]})}:{})},
    isConnected:true,getClientRects:()=>[rect],closest:selector=>selector==='[data-tooltip]'?target:null,
    querySelector:()=>null,contains:n=>n===target,getBoundingClientRect:()=>rect,
    getAttribute:()=>null,setAttribute(){},removeAttribute(){}};
  const other={closest:()=>null};
  doc.body={appendChild(node){currentTip=node;node.isConnected=true;}};
  doc.createElement=()=>({...events(),style:{setProperty(key,value){this[key]=value;}},children:[],appendChild(child){this.children.push(child);},prepend(child){this.children.unshift(child);},
    attributes:{},setAttribute(key,value){this.attributes[key]=value;},querySelector(selector){return this.children.find(c=>'.'+c.className===selector)||null;},querySelectorAll:()=>[],contains(n){return n===this;},getBoundingClientRect:()=>({width:100,height:40}),
    remove(){this.isConnected=false;if(currentTip===this)currentTip=null;}});
  Object.assign(win,{innerWidth:1000,innerHeight:800,setTimeout,clearTimeout,getComputedStyle:()=>({getPropertyValue:()=>''}),
    MutationObserver:class{constructor(fn){win.mutate=fn;}observe(){}disconnect(){}}});doc.defaultView=win;
  let cleanup;useTooltip({useEffect:fn=>{cleanup=fn();}},{current:page},'test',getStore);
  return {page,doc,win,target,other,popovers,get tip(){return currentTip;},cleanup};
}

test('quest originals show and hide synchronously on pointer and focus, including Escape',()=>{
  const h=harness(false,'原文\n出撃！');h.target.dataset.questDescription='true';
  for(const [enter,leave] of [['pointerover','pointerout'],['focusin','focusout']]){
    h.page.emit(enter,{type:enter,target:h.target});assert.equal(h.tip.textContent,'原文\n出撃！');assert.equal(h.tip.attributes.lang,'ja');
    h.page.emit(leave,{target:h.target,relatedTarget:h.other});assert.equal(h.tip,null);
    h.page.emit(enter,{type:enter,target:h.target});assert(h.tip);h.doc.emit('keydown',{key:'Escape'});assert.equal(h.tip,null);
  }
  h.cleanup();
});

test('quest originals track the cursor horizontally while staying aligned with the title',()=>{
  const h=harness(false,'航路護衛任務');h.target.dataset.questDescription='true';
  const rect={left:120,right:138,top:60,bottom:78,width:18,height:18};let reads=0;
  h.target.getBoundingClientRect=()=>{reads++;return rect;};
  h.target.closest=selector=>selector==='[data-tooltip]'?h.target:selector==='h4,li'?{getBoundingClientRect:()=>({top:56})}:null;
  const move=(type,clientX,clientY)=>h.page.emit(type,{type,target:h.target,clientX,clientY});
  move('pointerover',122,61);const tip=h.tip;
  assert.equal(tip.style.left,'150px');assert.equal(tip.style.top,'56px');
  move('pointermove',137,77);assert.equal(h.tip,tip);assert.equal(tip.style.left,'165px');assert.equal(tip.style.top,'56px');
  assert.equal(reads,1);h.page.emit('pointerout',{target:h.target,relatedTarget:h.other});assert.equal(h.tip,null);h.cleanup();
});

test('quest originals avoid the title near the right edge and flip above near the bottom',()=>{
  const css=require('../../src/ui/components/quest_section_styles');
  assert.match(css,/\.paa-quest-original\{[^}]*cursor:help/);
  assert.match(css,/\.paa-quest-item\[role=checkbox\][^{]*:not\(\.paa-quest-original\)\{cursor:pointer/);
  for(const [left,top,width,x,y] of [[20,180,1000,57,180],[970,12,1000,875,32],[970,770,1000,875,722],[40,180,120,8,214]]){
    const h=harness(false,'航路護衛任務');h.target.dataset.questDescription='true';h.win.innerWidth=width;
    Object.assign(h.target.getBoundingClientRect(),{left,right:left+18,top,bottom:top+18,height:18,width:18});
    h.page.emit('pointerover',{type:'pointerover',target:h.target,clientX:left+9,clientY:top+17});
    assert.equal(h.tip.style.top,y+'px');assert.equal(h.tip.style.left,x+'px');h.cleanup();
  }
});

test('only live plain-text hints update in place while hovered or focused',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const event of ['pointerover','focusin'])for(const kind of ['live','static','structured']){
    const h=harness(kind==='structured','入渠剩余：00:00:02');
    if(kind!=='static')h.target.dataset.tooltipLive='true';
    h.page.emit(event,{type:event,target:h.target,buttons:0});t.mock.timers.tick(350);
    const tip=h.tip;assert(tip);
    h.target.dataset.tooltip='入渠剩余：00:00:01';h.win.mutate();
    if(kind==='live'){
      assert.equal(h.tip,tip);assert.equal(tip.textContent,h.target.dataset.tooltip);
      h.target.isConnected=false;h.win.mutate();
    }
    assert.equal(h.tip,null);h.cleanup();
  }
});

test('tooltips opt in to larger text without changing the default',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false);
  h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);
  assert.equal(h.tip.attributes['data-tooltip-size'],undefined);
  h.page.emit('focusout',{});h.target.dataset.tooltipSize='large';
  h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);
  assert.equal(h.tip.attributes['data-tooltip-size'],'large');h.cleanup();
});

test('tooltip can anchor to its portrait instead of a nested remove button',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false),attributes={};
  h.target.dataset.tooltipFast='true';h.target.dataset.tooltipAnchorSelf='true';
  h.target.querySelector=()=>({});h.target.setAttribute=(key,value)=>{attributes[key]=value};
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});
  assert(h.tip);assert.match(attributes['aria-describedby'],/^paa-tip-/);h.cleanup();
});

test('portal tooltip inherits positive and negative colors from its page theme',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(true);
  h.win.getComputedStyle=()=>({getPropertyValue:key=>({'--paa-good':'#087a59','--paa-bad':'#b42336'})[key]||''});
  h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);
  assert.equal(h.tip.style['--paa-good'],'#087a59');assert.equal(h.tip.style['--paa-bad'],'#b42336');h.cleanup();
});

test('detached tooltips follow the current Windows language and leave other platforms unchanged',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false);
  h.page.dataset={windowsFont:'ja-JP'};h.page.lang='ja-JP';
  h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);
  assert.equal(h.tip.attributes['data-windows-font'],'ja-JP');assert.equal(h.tip.attributes.lang,'ja-JP');
  h.page.emit('focusout',{});h.page.dataset.windowsFont='zh-TW';h.page.lang='zh-TW';
  h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);
  assert.equal(h.tip.attributes['data-windows-font'],'zh-TW');assert.equal(h.tip.attributes.lang,'zh-TW');
  h.page.emit('focusout',{});delete h.page.dataset.windowsFont;
  h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);
  assert.equal(h.tip.attributes['data-windows-font'],undefined);h.cleanup();
});

test('equipment inventory is read when its tooltip opens',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const store={info:{equips:{1:{api_slotitem_id:35}}}},h=harness(true,'装备',()=>store);
  h.target.dataset.tooltipContent=JSON.stringify({kind:'equipment',equipmentMasterId:35,sections:[]});
  store.info.equips[2]={api_slotitem_id:35};h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});
  assert(h.tip,'equipment details open immediately');
  const type=h.tip.children.find(n=>n.className==='paa-tooltip-equipment-type');
  assert.equal(type.children.find(n=>n.className==='paa-tooltip-equipment-owned').textContent,'持有 2 件');
  h.cleanup();
});
test('equipment details close after a short delay even if the pointer enters the panel',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(true,'装备');
  h.target.dataset.tooltipContent=JSON.stringify({kind:'equipment',sections:[]});
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});
  const tip=h.tip;assert(tip);
  h.page.emit('pointerout',{target:h.target,relatedTarget:tip});
  tip.emit('pointerenter');t.mock.timers.tick(79);assert.equal(h.tip,tip);
  t.mock.timers.tick(1);assert.equal(h.tip,null,'hovering the panel cannot keep equipment details open');
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});assert(h.tip);
  h.tip.emit('pointerenter');t.mock.timers.tick(80);assert.equal(h.tip,null);h.cleanup();
});
test('briefly leaving and returning to equipment cancels the close without flicker',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(true,'装备');
  h.target.dataset.tooltipContent=JSON.stringify({kind:'equipment',sections:[]});
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});
  const tip=h.tip;assert(tip);h.page.emit('pointerout',{target:h.target,relatedTarget:h.other});
  t.mock.timers.tick(40);h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});
  t.mock.timers.tick(80);assert.equal(h.tip,tip);
  h.page.emit('pointerout',{target:h.target,relatedTarget:h.other});t.mock.timers.tick(80);assert.equal(h.tip,null);
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});assert(h.tip);assert.notEqual(h.tip,tip);h.cleanup();
});
test('hovering a mechanism starts with its full badge label for text and structured details',()=>{
  const h=harness(false),badges=require('../../src/ui/components/mechanism_badges')({
    createElement:(type,props,...children)=>({type,props,children}),
  });
  for(const badge of [
    {key:'opening-air',label:'开幕航空攻击',detail:'航空战说明',tooltipData:{kind:'aircraft',activation:'有可用攻击机时固定发动'},attacks:[{slot:4,name:'瑞雲12型',planes:2,powers:[34]}]},
    {key:'speed',label:'低速',detail:'当前航速：低速'},
    {key:'speed',label:'低速'},
    {key:'saury',label:'捕鱼加成',sources:[['探照灯','照明']]},
  ]){
    const props=badges([badge])[0].props;
    Object.assign(h.target.dataset,{tooltip:props['data-tooltip'],tooltipContent:props['data-tooltip-content'],
      tooltipTitle:props['data-tooltip-title'],tooltipFast:'true',mechanism:badge.key});
    h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});
    assert.equal(h.tip.children[0].className,'paa-tooltip-heading');
    assert.equal(h.tip.children[0].textContent,badge.label);
    assert.equal(h.tip.children.filter(n=>n.className==='paa-tooltip-heading').length,1);
    if(badge.key==='opening-air')assert.equal(h.tip.children[1].textContent,badge.tooltipData.activation);
    if(badge.key==='speed')assert.equal(h.tip.textContent,badge.detail||'');
    h.doc.emit('keydown',{key:'Escape'});
  }
  h.cleanup();
});
test('moving directly between equipment switches the shown detail immediately',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(true,'装备一');
  h.target.dataset.tooltipContent=JSON.stringify({kind:'equipment',title:'装备一',sections:[]});
  const second={...h.target,dataset:{tooltip:'装备二',tooltipContent:JSON.stringify({kind:'equipment',title:'装备二',sections:[]})}};
  second.closest=selector=>selector==='[data-tooltip]'?second:null;
  h.page.contains=node=>node===h.target||node===second;
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});const first=h.tip;assert(first);
  h.page.emit('pointermove',{type:'pointermove',target:second,buttons:0});
  assert(h.tip);assert.notEqual(h.tip,first);assert.equal(h.tip.children[0].textContent,'装备二');h.cleanup();
});
test('fast plain value tooltips switch immediately and close like equipment',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false,'收益一');
  h.target.dataset.tooltipFast='true';
  const second={...h.target,dataset:{tooltip:'收益二',tooltipFast:'true'}};
  second.closest=selector=>selector==='[data-tooltip]'?second:null;
  h.page.contains=node=>node===h.target||node===second;
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});const first=h.tip;assert(first);
  h.page.emit('pointermove',{type:'pointermove',target:second,buttons:0});const next=h.tip;
  assert(next);assert.notEqual(next,first);
  h.page.emit('pointerout',{target:second,relatedTarget:h.other});t.mock.timers.tick(79);assert.equal(h.tip,next);
  t.mock.timers.tick(1);assert.equal(h.tip,null);h.cleanup();
});
test('opening the flight layer preserves the hovered squadron tooltip during map focus restoration',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false,'轰炸：P 点');
  h.target.dataset.tooltipFast='true';
  h.target.matches=selector=>selector==='.paa-airbase-strip:hover';
  h.page.querySelector=selector=>selector==='.paa-airstrike-layer'?{}:null;
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});
  const tip=h.tip;assert(tip);
  h.page.emit('focusout',{type:'focusout',target:h.other});
  h.page.emit('focusin',{type:'focusin',target:h.other,buttons:0});
  assert.equal(h.tip,tip);
  h.page.emit('pointerout',{target:h.target,relatedTarget:h.other});
  t.mock.timers.tick(80);assert.equal(h.tip,null);h.cleanup();
});
test('equipment details remain available for keyboard focus until focus leaves',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(true,'装备');
  h.target.dataset.tooltipContent=JSON.stringify({kind:'equipment',sections:[]});
  h.page.emit('focusin',{type:'focusin',target:h.target,buttons:0});t.mock.timers.tick(350);
  const tip=h.tip;assert(tip);t.mock.timers.tick(1000);assert.equal(h.tip,tip);
  h.page.emit('focusout',{});assert.equal(h.tip,null);h.cleanup();
});
test('focus-only equipment rows ignore pointer hover but remain available to keyboard focus',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false,'装备详情');
  h.target.hasAttribute=key=>key==='data-tooltip-focus-only';
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});t.mock.timers.tick(350);
  assert.equal(h.tip,null,'row whitespace and slot numbers do not open equipment details');
  h.page.emit('focusin',{type:'focusin',target:h.target,buttons:0});t.mock.timers.tick(350);
  assert(h.tip,'keyboard focus retains access to equipment details');h.cleanup();
});
test('equipment tooltip stays open throughout the expanded rectangle and closes outside it',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(true,'装备详情');
  h.target.dataset.tooltipContent=JSON.stringify({kind:'equipment',sections:[]});
  h.target.hasAttribute=key=>key==='data-tooltip-focus-only';
  h.target.closest=selector=>['[data-tooltip]','[data-equipment-tooltip-group]'].includes(selector)?h.target:null;
  const icon={getBoundingClientRect:()=>({left:20,right:40,top:20,bottom:40})};
  const name={getBoundingClientRect:()=>({left:48,right:108,top:22,bottom:38})};
  h.target.querySelector=selector=>selector.startsWith('.paa-equipment-icon')?icon:selector.startsWith('.paa-wb-gear-name')?name:null;
  const move=(x,y)=>h.page.emit('pointermove',{type:'pointermove',target:h.target,buttons:0,clientX:x,clientY:y});
  move(30,30);const tip=h.tip;assert(tip);
  move(44,20.5);assert.strictEqual(h.tip,tip,'expanded top edge and gap retain the tooltip');
  move(113,49.5);assert.strictEqual(h.tip,tip,'the name has padding on the right and bottom');
  move(115,30);t.mock.timers.tick(80);assert.equal(h.tip,null,'blank space remains outside the trigger');
  move(44,49.8);assert.equal(h.tip,null,'the rectangle remains inside its row');
  h.cleanup();
});
test('fixed and selectable rewards open and close immediately and read live inventory on each entry',()=>{
  const store={info:{useitems:{64:{api_count:4}}}},h=harness(false,'补强增设',()=>store);
  const render=require('../../src/ui/components/quest_rewards')({createElement:(type,props,...children)=>({type,props,children:children.flat()})});
  const tree=render({rewards:{fixed:[{kind:13,id:64,name:'补强增设',count:1}],choices:[[{kind:12,id:47,name:'三式水中探信儀',count:1}]],resources:[]}},store);
  const items=n=>n?.props?.className==='paa-overview-reward-item'?[n]:(n?.children||[]).flatMap(items);
  const rows=items(tree);assert.equal(rows.length,2);
  for(const {props} of [rows[0],rows[1],rows[0]]){
    assert.equal(props['data-tooltip-instant'],true);
    h.target.dataset={tooltip:props['data-tooltip'],tooltipContent:props['data-tooltip-content'],tooltipInstant:'true'};
    h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0});assert(h.tip);
    if(props===rows[0].props){
      const owned=h.tip.children.find(n=>n.className==='paa-tooltip-reward-owned');
      assert.equal(owned.textContent,`持有 ${store.info.useitems[64].api_count++} 件`);
    }
    h.page.emit('pointerout',{target:h.target,relatedTarget:h.other});assert.equal(h.tip,null);
  }
  h.cleanup();
});

for(const structured of [false,true])test((structured?'structured':'plain')+' tooltip waits on exit and remains open if the pointer returns',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(structured);
  h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);assert(h.tip);
  h.page.emit('pointerout',{target:h.target,relatedTarget:h.other});
  h.page.emit('pointermove',{target:h.other,buttons:0});t.mock.timers.tick(400);assert(h.tip);
  h.tip.emit('pointerenter');t.mock.timers.tick(500);assert(h.tip,'returning to the panel cancels the pending close');
  h.tip.emit('pointerleave',{relatedTarget:h.other});t.mock.timers.tick(400);assert(h.tip);
  h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(500);assert(h.tip,'returning to the trigger also cancels close');
  h.page.emit('pointerout',{target:h.target,relatedTarget:h.other});t.mock.timers.tick(499);assert(h.tip);
  t.mock.timers.tick(1);assert.equal(h.tip,null);h.cleanup();
});

test('an outside click immediately dismisses a tooltip even during the grace period',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(true);
  h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);assert(h.tip);
  h.page.emit('pointerout',{target:h.target,relatedTarget:h.other});h.doc.emit('pointerdown',{target:h.other});
  assert.equal(h.tip,null);t.mock.timers.tick(500);assert.equal(h.tip,null);h.cleanup();
});

test('closing an import menu does not reveal a tooltip under a stationary pointer',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false);
  h.page.emit('paa-tooltip-pointer-guard',{detail:{x:100,y:200}});
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0,clientX:100,clientY:200});
  h.page.emit('pointermove',{type:'pointermove',target:h.target,buttons:0,clientX:102,clientY:201});
  t.mock.timers.tick(1000);assert.equal(h.tip,null,'layout changes and tiny pointer jitter do not open a hint');
  h.page.emit('pointermove',{type:'pointermove',target:h.target,buttons:0,clientX:106,clientY:200});
  t.mock.timers.tick(350);assert(h.tip,'intentional movement restores the regular hover hint');
  h.cleanup();
});

test('suppressing a stationary pointer does not block keyboard focus tooltips',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false);
  h.page.emit('paa-tooltip-pointer-guard',{detail:{x:100,y:200}});
  h.page.emit('focusin',{type:'focusin',target:h.target,buttons:0});
  t.mock.timers.tick(350);assert(h.tip);h.cleanup();
});

test('closing any lightweight picker under a pointer suppresses only the accidental hover',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false);
  const picker={isConnected:true,getClientRects:()=>[{}],closest:()=>null};h.popovers.push(picker);
  h.doc.emit('pointerdown',{target:h.other,clientX:100,clientY:200});
  h.doc.emit('click',{target:h.other,detail:1});picker.isConnected=false;t.mock.timers.tick(0);
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0,clientX:100,clientY:200});
  t.mock.timers.tick(350);assert.equal(h.tip,null);
  h.page.emit('pointermove',{type:'pointermove',target:h.target,buttons:0,clientX:106,clientY:200});
  t.mock.timers.tick(350);assert(h.tip);h.cleanup();
});

test('clicks inside an open picker do not suppress normal hover, and keyboard dismissal is unaffected',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false);
  const picker={isConnected:true,getClientRects:()=>[{}],closest:()=>null};h.popovers.push(picker);
  h.doc.emit('pointerdown',{target:h.other,clientX:100,clientY:200});h.doc.emit('click',{target:h.other,detail:1});t.mock.timers.tick(0);
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0,clientX:100,clientY:200});t.mock.timers.tick(350);assert(h.tip);
  h.doc.emit('pointerdown',{target:h.other,clientX:100,clientY:200});h.doc.emit('click',{target:h.other,detail:0});picker.isConnected=false;t.mock.timers.tick(0);
  h.page.emit('focusin',{type:'focusin',target:h.target,buttons:0});t.mock.timers.tick(350);assert(h.tip);h.cleanup();
});

test('moving the pointer before the picker closes does not suppress the new target',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false);
  const picker={isConnected:true,getClientRects:()=>[{}],closest:()=>null};h.popovers.push(picker);
  h.doc.emit('pointerdown',{target:h.other,clientX:100,clientY:200});h.doc.emit('click',{target:h.other,detail:1});
  h.doc.emit('pointermove',{clientX:110,clientY:200});picker.isConnected=false;t.mock.timers.tick(0);
  h.page.emit('pointerover',{type:'pointerover',target:h.target,buttons:0,clientX:110,clientY:200});t.mock.timers.tick(350);assert(h.tip);h.cleanup();
});

test('a pending tooltip does not appear if its trigger is removed before the delay',t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=harness(false);
  h.page.emit('focusin',{target:h.target,buttons:0});t.mock.timers.tick(200);
  delete h.target.dataset.tooltip;t.mock.timers.tick(150);
  assert.equal(h.tip,null);h.cleanup();
});

test('a real map node tooltip shows radius after the delay and closes on click or scroll',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const create=(type,props,...children)=>({type,props:props||{},children});
  const walk=(tree,predicate)=>!tree||typeof tree!=='object'?[]:
    [...(predicate(tree)?[tree]:[]),...(tree.children||[]).flatMap(child=>walk(child,predicate))];
  const profile=require('../../src/domain/routes/sortie_profile').previewForMap('6-5');
  const tree=require('../../src/ui/maps/route_preview')(create,{profile,compact:true,textOnly:true});
  const node=walk(tree,row=>row.props?.className?.includes('paa-map-node ')&&row.props['aria-label']?.startsWith('M 点'))[0];
  assert(node);const h=harness(false,node.props['data-tooltip']);
  h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(349);assert.equal(h.tip,null);
  t.mock.timers.tick(1);assert.match(h.tip.textContent,/M 点 · Boss 战.*基地航程 5/);
  h.doc.emit('click',{target:h.other});assert.equal(h.tip,null);
  h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);assert(h.tip);
  h.win.emit('scroll',{target:h.other});assert.equal(h.tip,null);h.cleanup();
});

test('language switching dismisses stale or pending tooltip and next hover uses the new locale',t=>{
  const locale=require('../../src/shared/i18n');t.mock.timers.enable({apis:['setTimeout']});const h=harness(false,'满足先制雷击条件时固定发动');h.target.dataset.mechanism='torpedo';
  try{
    locale.setLocale('zh-CN');h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);
    assert.match(h.tip.textContent,/满足先制雷击条件时固定发动/);
    locale.setLocale('ja-JP');assert.equal(h.tip,null,'existing tooltip is dismissed');
    h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);
    assert.match(h.tip.textContent,/開幕雷撃/);assert.doesNotMatch(h.tip.textContent,/先制雷击/);
    h.page.emit('focusout',{});h.page.emit('pointerover',{target:h.target,buttons:0});
    locale.setLocale('zh-TW');t.mock.timers.tick(350);assert.equal(h.tip,null,'old pending timer is cancelled');
    h.page.emit('pointerover',{target:h.target,buttons:0});t.mock.timers.tick(350);assert.match(h.tip.textContent,/先制雷擊/);
  }finally{h.cleanup();locale.setLocale('zh-CN');}
});
