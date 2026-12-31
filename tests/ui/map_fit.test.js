'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const createMapFit=require('../../src/ui/components/map_fit');

function harness({natural=300,room=261,hasMap=true,portrait={width:76,height:43}}={}){
  let frame,resize,cleanup,height=235,questHeight=52,contentHeight=260,expanded='',transition='';
  const vars=new Map(),visible=()=>[{}],styles={getPropertyValue:key=>vars.get(key)||'',setProperty:(key,value)=>vars.set(key,value)};
  const svg={viewBox:{baseVal:{width:500,height:natural}},getClientRects:visible,getBoundingClientRect:()=>({width:500,height})};
  const map={querySelector:()=>hasMap?svg:null};
  let forecastFill=0;
  const headingSpace=()=>parseFloat(styles.getPropertyValue('--paa-forecast-heading-space'))||0;
  const forecastBody={parentElement:{},getBoundingClientRect:()=>({bottom:50+contentHeight-9})};
  const content={children:[forecastBody.parentElement],querySelector:()=>forecastBody,
    getBoundingClientRect:()=>({top:50,height:contentHeight+forecastFill})};
  const quest={getClientRects:visible,getBoundingClientRect:()=>({height:questHeight})};
  const calculation={getClientRects:visible,getBoundingClientRect:()=>({top:100+(hasMap?height:0)}),querySelector:()=>content};
  const win={getComputedStyle:()=>({paddingBottom:'8px',borderBottomWidth:'1px',rowGap:'12px'}),
    requestAnimationFrame(fn){frame=fn;return 1;}, cancelAnimationFrame(){frame=null;},addEventListener(){},removeEventListener(){},
    ResizeObserver:class{constructor(fn){resize=fn;}observe(){}disconnect(){}}};
  const workbench={querySelector:selector=>selector.endsWith('>.paa-wb-portrait')&&portrait?{getBoundingClientRect:()=>portrait}:null};
  const left={ownerDocument:{defaultView:win},closest:()=>workbench,getBoundingClientRect:()=>({bottom:100+260+52+12+9+room}),
    hasAttribute:key=>key===transition,style:styles,querySelector:selector=>({
      '.paa-wb-map-section':map,'.paa-wb-calculation-region':calculation,'.paa-quest-section':quest
    })[selector]||(expanded&&selector.split(',').includes(expanded)?{}:null)};
  function flush(){
    const callback=frame;frame=null;callback();
    if(hasMap)height=Math.min(natural,parseFloat(styles.getPropertyValue('--paa-map-adaptive-height'))||235);
  }
  createMapFit({useEffect:fn=>{cleanup=fn();}})({current:left},{kind:'normal'});
  return {left,flush,resize:()=>{resize();flush();},height:()=>height,headingSpace,cleanup:()=>cleanup(),setPortrait:value=>{portrait=value;},
    setRoom:value=>{room=value;},setQuest:value=>{questHeight=value;},setContent:value=>{contentHeight=value;},setForecastFill:value=>{forecastFill=value;},
    setExpanded:value=>{expanded=value;},setTransition:value=>{transition=value;}};
}

test('the map adapts to task and route height without reserving threat rows',()=>{
  const h=harness({room:261.75});h.flush();assert.equal(h.height(),261);
  h.setQuest(65);h.resize();assert.equal(h.height(),248);
  h.setContent(290);h.resize();assert.equal(h.height(),218);
  h.setContent(988);h.resize();assert.equal(h.height(),116);
  h.cleanup();
});

test('stretching the forecast card to the task footer does not shrink the map on subsequent fits',()=>{
  const h=harness({room:280});h.flush();
  const initialMap=h.height();
  for(const fill of [175,360,0]){
    h.setForecastFill(fill);h.resize();assert.equal(h.height(),initialMap);
  }
  h.setForecastFill(175);h.setContent(295);h.resize();assert.equal(h.height(),initialMap-35);
  h.cleanup();
});

test('before simulation no threat heading uses spare height, even while the map is loading',()=>{
  for(const hasMap of [false,true]){
    const h=harness({hasMap,room:800});h.flush();h.resize();
    assert.equal(h.headingSpace(),0);assert.equal(h.left.style.getPropertyValue('--paa-threat-preview-width'),'');h.cleanup();
  }
});

test('the compact forecast fits key rows, then ship risks, then node results, never threats',()=>{
  const h=harness(),flags=new Set(),shown=new Set();
  const footer=h.left.getBoundingClientRect().bottom-9-52-12-9;
  let height=129,wrapped=0,tableWidth=320,writing=false;
  const top=()=>footer-height;
  const rect=bottom=>({top:top(),height:bottom-top(),bottom,right:370});
  const block=height=>({getBoundingClientRect:()=>rect(top()+height+2*h.headingSpace())});
  const rows=[45,64,83,102,138,158,178,198,218,238].map((end,index)=>({
    getBoundingClientRect(){
      assert(!writing,'measure the preview before writing any visibility flags');
      return block(end+(index?wrapped:0)).getBoundingClientRect();
    },
    toggleAttribute(name,on){writing=true;assert.equal(name,'data-visible');if(on)shown.add(index);else shown.delete(index);}
  }));
  const preview={getBoundingClientRect:()=>rect(Math.max(footer,top())),
    querySelector:selector=>{
      assert.notEqual(selector,'.paa-threat-cards');
      if(selector==='.paa-balance-summary')return block(238+wrapped);
      if(selector==='table')return {getBoundingClientRect:()=>({...rect(top()+350+wrapped+4*h.headingSpace()),right:tableWidth})};
      return selector.endsWith('summary-head')?block(26):null;
    },
    querySelectorAll:selector=>selector==='.paa-balance-summary-row'?rows.slice(0,4):
      selector==='.paa-balance-summary-row,.paa-balance-ship-row'?rows:[],
    toggleAttribute(name,on){writing=true;if(on)flags.add(name);else flags.delete(name);}};
  const find=h.left.querySelector;h.left.querySelector=s=>s==='.paa-forecast-preview'?preview:find(s);
  h.flush();
  for(const [space,wrap,count,gap,width=320] of [[129,0,4,6],[800,0,4,6],[350,0,4,0],[349,0,4,6],
    [800,0,4,6,480],[238,0,4,0],[237,0,9,6],[218,0,9,0],[198,0,8,0],[178,0,7,0],
    [158,0,6,0],[157.9,0,5,6],[138,0,5,0],[137.9,0,4,6],[177,17,6,1],[102,0,4,0],[101,0,3,6],
    [80,17,1,6],[81,17,2,0],[44,0,0,0],[45,0,1,0],[104,0,4,1],[65,0,2,0]]){
    height=space;wrapped=wrap;tableWidth=width;
    const full=space>=238+wrap,nodes=space>=350+wrap&&width<=370;
    for(let i=0;i<3;i++){
      writing=false;
      h.resize();assert.equal(h.height(),261-102-wrap,'only the key rows reserve height');assert.equal(h.headingSpace(),gap,`spacing at ${space}`);
      assert.deepEqual([...flags],nodes?['data-summary','data-nodes']:full?['data-summary']:count?['data-partial']:[]);
      if(!full)assert.deepEqual([...shown],rows.slice(0,count).map((_,index)=>index));
    }
  }
  h.cleanup();
});

test('opening the forecast lays out details and threats together without a second spacing pass',()=>{
  const styles=require('../../src/ui/shell/styles');
  assert.match(styles,/\.paa-workbench\[data-kind=normal\]>\.paa-wb-columns\s*\{\s*grid-template-rows:var\(--paa-workspace-height,auto\)/,
    'forecast motion should not size the shared grid row from the fleet cards');
  assert.match(styles,/\.paa-wb-threat>\.paa-wb-section-head:has\(\.paa-balance-toggle\[aria-expanded=true\]\)\s*\{[^}]*flex-shrink:0;/,
    'the expanded header must keep its full height while the scrollport is fixed');
  assert.match(styles,/\.paa-wb-threat > \.paa-balance-scroll > \.paa-collapse\s*\{\s*transition:none/);
  assert.match(styles,/\.paa-balance-scroll\[data-open=true\]\s*\{[^}]*--paa-forecast-heading-space:[^;]*var\(--paa-workspace-height,/);
  const h=harness(),find=h.left.querySelector;
  h.left.style.setProperty('--paa-forecast-heading-space','5px');
  h.left.querySelector=selector=>{
    assert(!selector.includes('.paa-balance-scroll'),'the animated scrollport cannot determine heading spacing');
    return find(selector);
  };
  h.setExpanded('.paa-balance-toggle[aria-expanded=true]');
  h.setTransition('data-map-transition');h.flush();
  h.setTransition('');h.resize();
  assert.equal(h.headingSpace(),5,'preserve the compact spacing for the next close');
  h.cleanup();
});

test('expanded details and transitions preserve the settled compact dimensions',()=>{
  const h=harness();h.flush();assert.equal(h.height(),261);
  h.setRoom(400);
  for(const open of ['.paa-wb-route-requirements[data-open=true]','.paa-balance-toggle[aria-expanded=true]','.paa-airbase-disclosure[data-open=true]']){
    h.setExpanded(open);h.resize();assert.equal(h.height(),261);assert.equal(createMapFit.fitNow(h.left),false);
  }
  h.setExpanded('');
  for(const transition of ['data-quest-focus','data-map-transition','data-result-transition']){
    h.setTransition(transition);h.resize();assert.equal(h.height(),261);
  }
  h.setTransition('');assert.equal(createMapFit.fitNow(h.left),true);
  assert.equal(h.left.style.getPropertyValue('--paa-map-adaptive-height'),'335px');h.cleanup();
});

test('one portrait limit follows the fleet width and height even while the forecast is expanded',()=>{
  const h=harness({room:800});
  const limit=()=>parseFloat(h.left.style.getPropertyValue('--paa-threat-portrait-max-width'));
  h.flush();assert.equal(limit(),74);
  h.setExpanded('.paa-balance-toggle[aria-expanded=true]');
  h.setPortrait({width:64,height:28});h.resize();assert.equal(limit(),48);
  h.setPortrait({width:48,height:37});h.resize();assert.equal(limit(),48);
  h.setPortrait({width:64,height:37});h.resize();assert.equal(limit(),64);
  h.setPortrait({width:0,height:0});h.resize();assert.equal(limit(),48);
  h.setExpanded('');h.setPortrait(null);h.resize();assert.equal(limit(),48);
  h.cleanup();
});
