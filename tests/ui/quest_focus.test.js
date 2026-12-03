'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createQuestFocus,rows}=require('../../src/ui/components/quest_focus');
test('normal-map related tasks stay bottom aligned when folded and through focus transitions',()=>{
  const styles=require('../../src/ui/shell/styles');
  assert.match(styles,/\.paa-workbench\[data-kind=normal\] \.paa-wb-left:not\(\[data-quest-focus=true\]\)>\.paa-quest-section\s*\{[^}]*margin-top:auto/);
  assert.match(styles,/\.paa-workbench:is\([^)]*\[data-kind=normal\][^)]*\) \.paa-wb-left\[data-quest-transition\]>\.paa-quest-section\s*\{[^}]*margin-top:auto/);
});
test('only expanded route rules and battle details reduce the normal-map task footer and its selected list',()=>{
  const styles=require('../../src/ui/components/panel_layout_styles');
  const compressionRules=styles.match(/[^{}]*\.paa-wb-left[^{}]*\.paa-quest-(?:section|selected-compact)\s*\{[^{}]*(?:padding-block:6px|max-height:min\(72px,10vh\))[^{}]*\}/g);
  assert.equal(compressionRules?.length,2);
  for(const rule of compressionRules)assert.match(rule,/:has\(\.paa-wb-route-requirements\[data-open=true\],\.paa-balance-toggle\[aria-expanded=true\]\)/);
});
test('task focus uses one viewport bottom and updates when resized',()=>{
  for(const top of [100,145,210]){
    let effect,resize;const styles={},root={scrollTop:120,getBoundingClientRect:()=>({bottom:900})};
    const win={innerHeight:900,addEventListener:(event,fn)=>{if(event==='resize')resize=fn;},removeEventListener(){}};
    const node={closest:()=>root,ownerDocument:{defaultView:win},getBoundingClientRect:()=>({top}),style:{setProperty:(key,value)=>styles[key]=value,removeProperty:key=>delete styles[key]}};
    const use=createQuestFocus({useRef:()=>({current:node}),useLayoutEffect:fn=>{effect=fn;},useEffect:()=>{}});
    use(true,false,()=>{});const cleanup=effect();assert.equal(root.scrollTop,0);
    assert.equal(top+parseInt(styles['--paa-quest-focus-height']),884);
    win.innerHeight=800;resize();assert.equal(top+parseInt(styles['--paa-quest-focus-height']),784);
    cleanup();assert.equal(styles['--paa-quest-focus-height'],undefined);
  }
});
test('compact sections restore the original layout without changing the draft',()=>{
  const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});let closed=0;
  const draft=Object.freeze([{id:1}]),view=rows(h,[{key:'route',label:'路线',value:'—'}],()=>closed++,true);
  assert.equal(view.children.length,1);view.children[0].props.onClick();assert.equal(closed,1);assert.equal(draft[0].id,1);
});
test('a live compact value remains part of the accessible button name',()=>{
  const h=(type,props,...children)=>({type,props:props||{},children:children.flat()});
  const value=h('span',null,'剩余 00:05:00'),view=rows(h,[{key:'time',label:'远征时间',value}],()=>{},true);
  const button=view.children[0];assert.equal(button.props['aria-label'],undefined);
  assert.equal(button.children[1].children[0],value);
  assert(button.children.some(child=>child?.props?.className==='paa-quest-sr-only'&&child.children[0]==='关闭任务视图'));
});
test('a task toggle starts a bounded height transition and respects reduced motion',()=>{
  for(const reduced of [false,true]){
    let timer,changed,forced=0;const attrs={},styles={};
    const win={CSS:{supports:()=>true},matchMedia:()=>({matches:reduced}),setTimeout:fn=>(timer=fn,1),clearTimeout(){}};
    const node={ownerDocument:{defaultView:win},querySelector:()=>({getBoundingClientRect:()=>({height:74})}),
      style:{setProperty:(key,value)=>styles[key]=value,removeProperty:key=>delete styles[key]},
      setAttribute:(key,value)=>attrs[key]=value,removeAttribute:key=>delete attrs[key],get offsetHeight(){forced++;return 200;}};
    const use=createQuestFocus({useRef:()=>({current:node}),useLayoutEffect:()=>{},useEffect:()=>{}});
    const focus=use(false,false,value=>{changed=value;});focus.change(true);assert.equal(changed,true);
    if(reduced){assert.equal(timer,undefined);assert.equal(attrs['data-quest-transition'],undefined);}
    else{assert.equal(attrs['data-quest-transition'],'true');assert.equal(styles['--paa-quest-collapsed-height'],'74px');assert.ok(forced>=1);
      timer();assert.equal(attrs['data-quest-transition'],undefined);assert.equal(styles['--paa-quest-collapsed-height'],undefined);}
  }
});
test('compact headings start at their corresponding original sections',()=>{
  const offsets={},makeRow=(key,top)=>({dataset:{questFocusKey:key},getBoundingClientRect:()=>({top,height:32}),style:{
    setProperty:(name,value)=>{if(name==='--paa-quest-origin-offset')offsets[key]=value;},removeProperty(){}}});
  const rows=[makeRow('training',400),makeRow('opponent',440),makeRow('forecast',480)];
  rows[0].firstElementChild={getBoundingClientRect:()=>({top:126}),style:{setProperty(){},removeProperty(){}}};
  const top={'.paa-practice-training':120,'.paa-practice-training-title':135,'.paa-practice-opponent-section':230,'.paa-practice-forecast-section':320},properties={};
  const win={CSS:{supports:()=>true},matchMedia:()=>({matches:false}),getComputedStyle:()=>({paddingTop:'16px',paddingLeft:'16px',paddingRight:'16px',rowGap:'6px'}),setTimeout:()=>1,clearTimeout(){}};
  const node={ownerDocument:{defaultView:win},closest:()=>({dataset:{kind:'practice'}}),querySelectorAll:()=>rows,
    querySelector:selector=>selector in top?{getBoundingClientRect:()=>({top:top[selector]})}:{getBoundingClientRect:()=>({height:52})},
    style:{setProperty:(key,value)=>{properties[key]=value;},removeProperty:key=>delete properties[key]},setAttribute(){},removeAttribute(){},get offsetHeight(){return 200;}};
  const use=createQuestFocus({useRef:()=>({current:node}),useLayoutEffect:()=>{},useEffect:()=>{}});
  use(false,false,()=>{}).change(true);
  assert.deepEqual(offsets,{training:'-280px',opponent:'-210px',forecast:'-160px'});
  assert.equal(properties['--paa-quest-training-label-offset'],'9px');
});
test('closing preserves the summary height while the transition is initialized',()=>{
  const groupStyle={},group={getBoundingClientRect:()=>({height:112}),style:{setProperty:(key,value)=>groupStyle[key]=value,removeProperty:key=>delete groupStyle[key]}};
  let startingHeight,startingTransition,changed;
  const win={CSS:{supports:()=>true},matchMedia:()=>({matches:false}),setTimeout:()=>1,clearTimeout(){}};
  const node={ownerDocument:{defaultView:win},querySelector:selector=>selector==='.paa-quest-focus-rows'?group:null,
    style:{setProperty(){},removeProperty(){}},setAttribute(){startingHeight=groupStyle.height;startingTransition=groupStyle.transition;},
    removeAttribute(){},get offsetHeight(){return 200;}};
  const use=createQuestFocus({useRef:()=>({current:node}),useLayoutEffect:()=>{},useEffect:()=>{}});
  use(true,false,value=>{changed=value;}).change(false);
  assert.equal(startingHeight,'112px');assert.equal(startingTransition,'none');assert.equal(changed,false);
  assert.deepEqual(groupStyle,{});
});
test('opening freezes visible section heights before changing their flex layout',()=>{
  const values={},attributes={},events=[],nodeStyles={};
  const section={classList:{contains:()=>false},getClientRects:()=>[{}],getBoundingClientRect:()=>({height:216.25}),
    style:{setProperty:(key,value)=>{values[key]=value;events.push('measure');},removeProperty:key=>delete values[key]}};
  const ignored={classList:{contains:name=>name==='paa-quest-section'},getClientRects:()=>[{}],
    getBoundingClientRect:()=>{throw Error('task card must not be frozen');}};
  const win={CSS:{supports:()=>true},matchMedia:()=>({matches:false}),getComputedStyle:()=>({rowGap:'8px'}),setTimeout:()=>1,clearTimeout(){}};
  const node={children:[section,ignored],ownerDocument:{defaultView:win},querySelector:()=>({getBoundingClientRect:()=>({height:38})}),
    style:{setProperty:(name,value)=>{nodeStyles[name]=value;},removeProperty:name=>{delete nodeStyles[name];}},setAttribute:(name,value)=>{attributes[name]=value;events.push(name);},
    removeAttribute:name=>{delete attributes[name];events.push('remove '+name);},get offsetHeight(){return 200;}};
  const use=createQuestFocus({useRef:()=>({current:node}),useLayoutEffect:()=>{},useEffect:()=>{}});
  use(false,false,()=>{}).change(true);
  assert.equal(values['--paa-quest-origin-height'],'216.25px');
  assert.equal(nodeStyles['--paa-quest-origin-gap'],'8px');
  assert.equal(nodeStyles['--paa-quest-collapsed-height'],'38px');
  assert(events.indexOf('measure')<events.indexOf('data-quest-transition'));
  assert(events.indexOf('data-quest-preparing')<events.indexOf('data-quest-transition'));
  assert.equal(attributes['data-quest-preparing'],undefined);
});
test('rapidly reopening preserves the original section height until the animation finishes',()=>{
  const values={};let height=210;
  const section={classList:{contains:()=>false},getClientRects:()=>[{}],getBoundingClientRect:()=>({height}),
    style:{setProperty:(key,value)=>{values[key]=value;},removeProperty:key=>delete values[key]}};
  const win={CSS:{supports:()=>true},matchMedia:()=>({matches:false}),setTimeout:()=>1,clearTimeout(){}};
  const node={children:[section],ownerDocument:{defaultView:win},querySelector:selector=>selector.includes('quest-section')?{getBoundingClientRect:()=>({height:52})}:null,
    style:{setProperty(){},removeProperty(){}},setAttribute(){},removeAttribute(){},get offsetHeight(){return 200;}};
  const ref={current:node},use=createQuestFocus({useRef:()=>ref,useLayoutEffect:()=>{},useEffect:()=>{}});
  use(false,false,()=>{}).change(true);assert.equal(values['--paa-quest-origin-height'],'210px');
  height=90;use(true,false,()=>{}).change(false);use(false,false,()=>{}).change(true);
  assert.equal(values['--paa-quest-origin-height'],'210px');
});
test('practice opponent rows retain their measured height through both task transitions',()=>{
  const values={},attrs={};let timer,height=356.5;
  const layout={getBoundingClientRect:()=>({height})};
  const section={classList:{contains:()=>false},getClientRects:()=>[{}],getBoundingClientRect:()=>({height:452}),
    querySelector:s=>s==='.paa-practice-opponent-layout'?layout:null,
    style:{setProperty:(k,v)=>{values[k]=v;},removeProperty:k=>delete values[k]}};
  const win={CSS:{supports:()=>true},matchMedia:()=>({matches:false}),setTimeout:fn=>(timer=fn,1),clearTimeout(){}};
  const node={children:[section],ownerDocument:{defaultView:win},querySelector:s=>s.includes('quest-section')?{getBoundingClientRect:()=>({height:52})}:null,
    style:{setProperty(){},removeProperty(){}},setAttribute:(k,v)=>{attrs[k]=v;},removeAttribute:k=>delete attrs[k],get offsetHeight(){return 200;}};
  const ref={current:node},use=createQuestFocus({useRef:()=>ref,useLayoutEffect:()=>{},useEffect:()=>{}});
  use(false,false,()=>{}).change(true);assert.equal(values['--paa-quest-opponent-layout-height'],'356.5px');
  timer();height=200;use(true,false,()=>{}).change(false);assert.equal(values['--paa-quest-opponent-layout-height'],'356.5px');
  timer();assert.equal(values['--paa-quest-opponent-layout-height'],undefined);assert.equal(attrs['data-quest-transition'],undefined);
});
test('a changed viewport remeasures the collapsed layout before starting the closing animation',()=>{
  const values={},attrs={},styles={'--paa-quest-rows-height':'100px'},effects=[];let changed,timer,height=210,taskHeight=52,taskTop=280;
  const section={classList:{contains:()=>false},getClientRects:()=>[{}],getBoundingClientRect:()=>({height}),
    style:{setProperty:(key,value)=>{values[key]=value;},removeProperty:key=>delete values[key]}};
  const win={innerWidth:1200,innerHeight:900,CSS:{supports:()=>true},matchMedia:()=>({matches:false}),
    setTimeout:fn=>(timer=fn,1),clearTimeout(){}};
  const node={children:[section],ownerDocument:{defaultView:win},closest:()=>({dataset:{kind:'expedition'}}),
    getBoundingClientRect:()=>({height:600}),querySelector:()=>({getBoundingClientRect:()=>({height:taskHeight,top:taskTop})}),
    style:{setProperty:(key,value)=>{styles[key]=value;},getPropertyValue:key=>styles[key]||'',removeProperty:key=>delete styles[key]},
    setAttribute:(key,value)=>{attrs[key]=value;},removeAttribute:key=>delete attrs[key],get offsetHeight(){return 200;}};
  const ref={current:node},use=createQuestFocus({useRef:()=>ref,useLayoutEffect:fn=>effects.push(fn),useEffect:()=>{}});
  use(false,false,()=>{}).change(true);assert.equal(values['--paa-quest-origin-height'],'210px');
  win.innerHeight=700;use(true,false,value=>{changed=value;}).change(false);
  assert.equal(changed,false);assert.equal(values['--paa-quest-origin-height'],undefined);
  assert.equal(attrs['data-quest-transition'],undefined);assert.equal(attrs['data-quest-preparing'],'true');
  height=135;taskHeight=40;taskTop=276;use(false,false,()=>{});effects.at(-1)();
  assert.equal(values['--paa-quest-origin-height'],'135px');assert.equal(styles['--paa-quest-collapsed-height'],'40px');
  assert.equal(styles['--paa-quest-rows-height'],'104px','keep the task card at its original focused position');
  assert.equal(attrs['data-quest-transition'],'true');assert.equal(attrs['data-quest-preparing'],undefined);
  assert.equal(attrs['data-quest-focus'],undefined);timer();assert.equal(values['--paa-quest-origin-height'],undefined);
});
