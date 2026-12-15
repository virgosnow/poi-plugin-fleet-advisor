'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createQuestFocus,rows}=require('../../src/ui/components/quest_focus');
const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});

test('all workbenches keep folded tasks at the bottom and switch directly to the focus layout',()=>{
  const styles=require('../../src/ui/components/panel_layout_styles'),focus=require('../../src/ui/components/quest_section_styles');
  assert.match(styles,/\.paa-workbench\[data-kind=normal\] \.paa-wb-left:not\(\[data-quest-focus=true\]\)>\.paa-quest-section\s*\{[^}]*margin-top:auto/);
  assert.match(styles,/\.paa-workbench:is\(\[data-kind=expedition\],\[data-kind=practice\]\) \.paa-wb-left:not\(\[data-quest-focus=true\]\)>\.paa-quest-section\s*\{[^}]*margin-top:auto[^}]*overflow-y:auto/);
  assert.match(focus,/\.paa-wb-left\[data-quest-focus=true\]\{display:flex;flex-direction:column;align-self:stretch/);
  assert.match(focus,/\.paa-wb-left\[data-quest-focus=true\]>\.paa-quest-focus-rows\{display:flex/);
  assert.match(focus,/\.paa-wb-left\[data-quest-focus=true\]>\.paa-quest-section\{display:flex;flex:1;/);
  assert.match(focus,/\.paa-quest-list\{flex:1;max-height:none;min-height:0/);
  assert.doesNotMatch(focus+styles,/data-quest-(?:preparing|transition)|--paa-quest-(?:origin|collapsed|rows)-/);
  assert.doesNotMatch(focus,/transition:[^}]*\b(?:height|block-size|flex-grow|padding|gap)\b/);
});
test('only expanded route rules and battle details reduce the normal-map task footer and its selected list',()=>{
  const styles=require('../../src/ui/components/panel_layout_styles');
  const compressionRules=styles.match(/[^{}]*\.paa-wb-left[^{}]*\.paa-quest-(?:section|selected-compact)\s*\{[^{}]*(?:padding-block:6px|max-height:min\(72px,10vh\))[^{}]*\}/g);
  assert.equal(compressionRules?.length,2);
  for(const rule of compressionRules)assert.match(rule,/:has\(\.paa-wb-route-requirements\[data-open=true\],\.paa-balance-toggle\[aria-expanded=true\]\)/);
});

function fixture(kind='normal',reduced=false){
  let effect,cleanup,cursor=0,open=false,resize,observe;
  const refs=[],changes=[],styles={},events=[],animations=[],scrolls=[];
  const detail={open:true},measurements=[];
  const part=selector=>({selector,matches:group=>group.includes(selector),getBoundingClientRect:()=>({bottom:748}),
    animate(frames,options){const item={frames,options,selector,cancel(){this.cancelled=true;}};animations.push(item);return item;}});
  const headings=part('.paa-quest-focus-rows'),main=part('.paa-quest-main-content'),summary=part('.paa-quest-selected-compact');
  headings.children=[part('first-row'),part('second-row'),part('last-row')];
  const card={...part('.paa-quest-section'),currentCSSZoom:1,
    querySelector:selector=>selector===main.selector?main:selector===summary.selector?summary:null,
    getBoundingClientRect(){const rect=this.painted||{top:open?240:760,height:open?580:60};measurements.push(rect);return rect;}};
  const root={scrollTop:120,bottom:900,currentCSSZoom:1,
    scrollTo(options){scrolls.push(options);if(options.behavior==='auto')this.scrollTop=options.top;},
    getBoundingClientRect(){events.push('read bottom');return {bottom:this.bottom};}};
  const win={innerHeight:900,matchMedia:()=>({matches:reduced}),
    addEventListener(name,fn){if(name==='resize')resize=fn;},removeEventListener(name,fn){if(name==='resize'&&fn===resize)resize=null;},
    ResizeObserver:class{constructor(fn){this.fn=fn;}observe(node){assert.equal(node,root);observe=this.fn;}disconnect(){observe=null;}},
    getComputedStyle(){assert.fail('do not measure disappearing sections');},setTimeout(){assert.fail('no delayed layout cleanup');}};
  const node={top:100,currentCSSZoom:1,ownerDocument:{defaultView:win},
    closest:selector=>selector==='.paa'?root:{dataset:{kind}},
    get offsetHeight(){assert.fail('no forced layout checkpoint');},
    getBoundingClientRect(){events.push('read top');return {top:this.top-root.scrollTop*root.currentCSSZoom};},
    style:{setProperty(key,value){events.push('write height');styles[key]=value;},removeProperty:key=>delete styles[key]},
    children:[headings,part('.paa-wb-context-controls'),part('.paa-wb-calculation-region'),part('.paa-wb-shared-calculation'),card],
    querySelector(selector){
      if(selector==='.paa-exp-requirements')return detail;
      if(selector===':scope > .paa-quest-section')return card;
      assert.equal(selector,':scope > .paa-quest-focus-rows');return headings;
    }};
  const use=createQuestFocus({useRef(initial){const i=cursor++;return refs[i]||(refs[i]={current:initial});},useLayoutEffect:fn=>{effect=fn;}});
  const render=(next,hidden=false)=>{
    cursor=0;open=next;const focus=use(open,hidden,value=>changes.push(value));focus.ref.current=node;
    cleanup?.();cleanup=effect();return focus;
  };
  return {node,win,root,card,detail,styles,events,measurements,animations,scrolls,changes,render,resize:()=>resize?.(),observe:()=>observe?.(),dispose:()=>cleanup?.(),
    get listening(){return !!resize||!!observe;}};
}

test('one viewport measurement gives all three workbenches the same bottom, even mid-scroll',()=>{
  for(const [kind,top] of [['normal',100],['expedition',145],['practice',210]]){
    const f=fixture(kind);f.node.top=top;
    const closed=f.render(false);closed.change(true);
    assert.deepEqual(f.events,[]);assert.deepEqual(f.changes,[true]);assert.equal(f.detail.open,kind!=='expedition');
    const opened=f.render(true);assert.deepEqual(f.events,['read top','read bottom','write height']);
    assert.deepEqual(f.scrolls,[{top:0,behavior:'smooth'}]);assert.equal(top+parseInt(f.styles['--paa-quest-focus-height']),884);
    f.root.scrollTop=0;f.observe();assert.equal(f.events.filter(event=>event==='write height').length,1);
    f.win.innerHeight=800;f.resize();assert.equal(top+parseInt(f.styles['--paa-quest-focus-height']),784);
    f.root.bottom=740;f.observe();assert.equal(top+parseInt(f.styles['--paa-quest-focus-height']),724);
    f.events.length=0;opened.change(false);f.render(false);assert.deepEqual(f.events,[]);
    assert.deepEqual(f.styles,{});assert.equal(f.listening,false);assert.equal(f.detail.open,kind!=='expedition');
    f.dispose();
  }
});
test('zoom, pane resizing and a narrow-to-wide switch never reuse an old collapsed layout',()=>{
  const f=fixture('practice');f.root.currentCSSZoom=f.node.currentCSSZoom=1.25;
  f.render(true);assert.equal(f.styles['--paa-quest-focus-height'],'624px');
  f.node.top=140;f.root.bottom=500;f.observe();assert.equal(f.styles['--paa-quest-focus-height'],'280px');
  f.render(false);assert.deepEqual(f.styles,{});
  f.node.top=90;f.root.bottom=800;f.root.currentCSSZoom=f.node.currentCSSZoom=.8;
  f.render(true);assert.equal(f.styles['--paa-quest-focus-height'],'871px');f.dispose();
});
test('the task card travels between its actual positions in both directions without animating layout',()=>{
  for(const kind of ['normal','expedition','practice']){
    const f=fixture(kind);f.card.currentCSSZoom=1.25;
    let view=f.render(false);assert.equal(f.animations.length,0);
    for(const open of [true,false]){
      const count=f.animations.length;view.change(open);view=f.render(open);
      const playing=f.animations.slice(count),motion=playing.find(item=>item.selector==='.paa-quest-section');
      assert.equal(motion.frames[0].transform,`translateY(${open?416:-416}px)`);
      assert.equal(motion.frames.at(-1).transform,'translateY(0)');
      assert(motion.options.duration>=220&&motion.options.duration<=360);
      if(open){
        assert.match(motion.frames[0].clipPath,/416px/,'only the previous card height is exposed at the start');
        assert(playing.some(item=>item.selector==='.paa-quest-main-content'));
        const offsets=playing.filter(item=>item.selector.endsWith('-row')).map(item=>parseFloat(item.frames[0].transform.slice(11)));
        assert.equal(offsets[0],0);assert(offsets[1]>0&&offsets[1]<offsets[2]&&offsets[2]<416);
      }else{
        const region=playing.find(item=>item.selector==='.paa-wb-calculation-region');
        assert.equal(region.frames[0].clipPath,'inset(0 0 406.4px 0)');
        assert.equal(region.frames[1].clipPath,'inset(0 0 0px 0)');
      }
      assert(playing.every(item=>item.selector!=='.paa-wb-shared-calculation'));
      assert(playing.every(item=>item.frames.every(frame=>Object.keys(frame).every(key=>['opacity','transform','clipPath'].includes(key)))));
    }
    assert.equal(f.measurements.length,4,'one card read before and one after each layout change');f.dispose();
  }
});
test('rapid reversal starts at the visible position; hiding and returning do not replay a transition',()=>{
  const f=fixture();f.render(false).change(true);const view=f.render(true);
  const previous=f.animations.slice();f.card.painted={top:480,height:580};view.change(false);delete f.card.painted;
  const closed=f.render(false);assert(previous.every(item=>item.cancelled));
  const back=f.animations.slice(previous.length).find(item=>item.selector==='.paa-quest-section');
  assert.equal(back.frames[0].transform,'translateY(-280px)');
  closed.change(true);f.render(true);assert(back.cancelled);
  const count=f.animations.length;f.render(true,true);assert(f.animations.every(item=>item.cancelled));
  assert.deepEqual(f.styles,{});assert.equal(f.listening,false);
  f.render(true);assert.equal(f.animations.length,count);assert(f.listening);f.dispose();assert.equal(f.listening,false);
});
test('reduced motion keeps scrolling, resizing, the disclosure and repeat-event guards without animations',()=>{
  const f=fixture('expedition',true),closed=f.render(false);closed.change(false);assert.deepEqual(f.changes,[]);
  closed.change(true);const opened=f.render(true);opened.change(true);
  assert.deepEqual(f.changes,[true]);assert.equal(f.detail.open,false);assert.equal(f.root.scrollTop,0);
  assert.equal(f.scrolls[0].behavior,'auto');f.win.innerHeight=720;f.resize();assert.equal(f.styles['--paa-quest-focus-height'],'604px');
  opened.change(false);f.render(false);assert.deepEqual(f.changes,[true,false]);assert.deepEqual(f.animations,[]);f.dispose();
});
test('compact headings preserve key, order and value; folded controls are inert and each heading can close focus',()=>{
  const items=[{key:'training',label:'优先培养舰娘',value:'A'},{key:'opponent',label:'演习对手',value:'B'},{key:'forecast',label:'战况预测',value:'—'}];
  let closed=0;const close=()=>closed++,view=rows(h,items,close,true),hidden=rows(h,items,close,false);
  assert.equal(hidden.props.inert,'');assert.equal(hidden.props['aria-hidden'],true);
  assert.equal(view.props.inert,undefined);assert.equal(view.props['aria-hidden'],false);
  assert.deepEqual(view.children.map(button=>button.props['data-quest-focus-key']),items.map(item=>item.key));
  for(const [i,button] of view.children.entries()){
    assert.equal(button.children[0].children[0],items[i].label);assert.equal(button.children[1].children[0],items[i].value);
    assert.match(button.props['aria-label'],/关闭任务视图/);button.props.onClick();
  }
  assert.equal(closed,items.length);
});
test('summary tones apply only to values without changing names or interactions',()=>{
  const object=h('span',null,'剩余 00:05:00'),items=[
    {key:'arrival',label:'到达概率',value:'80%',tone:'warning'},
    {key:'combat',label:'战况预测',value:'明显优势',tier:'明显优势'},
    {key:'time',label:'远征时间',value:object},
    {key:'unknown',label:'未知',value:'—'}];
  let closed=0;const view=rows(h,items,()=>closed++,true);
  assert.equal(view.children[0].children[1].props['data-tone'],'warning');
  assert.equal(view.children[1].children[1].props['data-tier'],'明显优势');
  assert.equal(view.children[0].props['aria-label'],'到达概率 · 80% · 关闭任务视图');
  assert.equal(view.children[2].props['aria-label'],undefined);assert.equal(view.children[2].children[1].children[0],object);
  assert.equal(view.children[3].children[1].props['data-tone'],undefined);
  view.children.forEach(button=>button.props.onClick());assert.equal(closed,items.length);
  const css=require('../../src/ui/components/quest_section_styles');
  for(const expression of [/\.paa \.paa-quest-focus-row \.paa-quest-focus-value\{color:var\(--paa-text\);font-weight:400/,/data-tone=good.*data-tier=压倒性优势.*var\(--paa-good\)/,/data-tone=warning.*data-tier=明显劣势.*color-mix\(in srgb,#ce934c 70%,black\)/,/data-theme=dark.*data-tone=warning.*data-tier=明显劣势.*#ce934c/,/data-tone=bad.*data-tier=压倒性劣势.*var\(--paa-bad\)/,/data-tier=明显优势.*var\(--paa-accent\)/,/data-tier=势均力敌.*#566b7e/,/data-theme=dark.*data-tier=势均力敌.*#d3dde6/])assert.match(css,expression);
});
test('summary status icons retain text names, compact layout and independent chevrons',()=>{
  const icon=h('svg',{'aria-hidden':true,focusable:false},h('path',{d:'M0 0'}));
  const view=rows(h,[{key:'arrival',label:'到达概率',value:'80%',tone:'good',icon}],()=>{},true);
  const button=view.children[0],content=button.children[1].children[0],chevron=button.children[2];
  assert.equal(button.props['aria-label'],'到达概率 · 80% · 关闭任务视图');
  assert.equal(content.children[0],icon);assert.equal(content.children[1].children[0],'80%');
  assert.equal(chevron.props.className,'paa-quest-focus-chevron');assert.equal(chevron.props['aria-hidden'],true);
  assert.equal(chevron.props.focusable,false);
  const css=require('../../src/ui/components/quest_section_styles');
  assert.match(css,/\.paa-quest-focus-value-content\{display:inline-flex;[^}]*max-width:100%/);
  assert.match(css,/\.paa-quest-focus-value-text\{min-width:0;overflow:hidden;text-overflow:ellipsis/);
  assert.match(css,/@media \(forced-colors:active\)\{[^}]*stroke:ButtonText/);
  assert.doesNotMatch(css,/\.paa-quest-focus-row svg\{/);
  assert.doesNotMatch(css,/\.paa-quest-focus-row:hover \.paa-quest-focus-value/);
});
test('a live compact value remains part of the accessible button name',()=>{
  const value=h('span',null,'剩余 00:05:00'),view=rows(h,[{key:'time',label:'远征时间',value}],()=>{},true);
  const button=view.children[0];assert.equal(button.props['aria-label'],undefined);
  assert.equal(button.children[1].children[0],value);
  assert(button.children.some(child=>child?.props?.className==='paa-quest-sr-only'&&child.children[0]==='关闭任务视图'));
});
