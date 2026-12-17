'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const createMapFit=require('../../src/ui/components/map_fit');

function harness({natural=300,rows=[],room=261,hasMap=true,portrait={width:76,height:43}}={}){
  let frame,resize,cleanup,height=235,questHeight=52,contentHeight=260,expanded='',transition='';
  const vars=new Map(),visible=()=>[{}],styles={getPropertyValue:key=>vars.get(key)||'',setProperty:(key,value)=>vars.set(key,value)};
  const width=()=>parseFloat(styles.getPropertyValue('--paa-threat-preview-width'))||34;
  const rowGrowth=()=>Math.max(0,width()/2-32);
  const svg={viewBox:{baseVal:{width:500,height:natural}},getClientRects:visible,getBoundingClientRect:()=>({width:500,height})};
  const map={querySelector:()=>hasMap?svg:null};
  let forecastFill=0;
  const headingSpace=()=>parseFloat(styles.getPropertyValue('--paa-forecast-heading-space'))||0;
  const naturalContentHeight=()=>contentHeight+new Set(rows).size*rowGrowth()+2*headingSpace();
  const forecastBody={parentElement:{},getBoundingClientRect:()=>({bottom:50+naturalContentHeight()-9})};
  const content={children:[forecastBody.parentElement],querySelector:()=>forecastBody,
    querySelectorAll:()=>rows.map(top=>({closest:()=>({getBoundingClientRect:()=>({top})})})),
    getBoundingClientRect:()=>({top:50,height:naturalContentHeight()+forecastFill})};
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
  return {left,flush,resize:()=>{resize();flush();},height:()=>height,width,rowGrowth,headingSpace,cleanup:()=>cleanup(),setPortrait:value=>{portrait=value;},
    setRoom:value=>{room=value;},setQuest:value=>{questHeight=value;},setContent:value=>{contentHeight=value;},setForecastFill:value=>{forecastFill=value;},
    setRows:value=>{rows=value;},setExpanded:value=>{expanded=value;},setTransition:value=>{transition=value;}};
}

test('compact forecast spends spare height on real enemy rows after fitting the map',()=>{
  const h=harness({natural:240,rows:[0,0]});h.flush();
  assert.equal(h.height(),240);assert.equal(h.width(),74);assert.equal(h.rowGrowth(),5);
  h.resize();assert.equal(h.width(),74,'resizing the portraits does not feed back into the budget');
  h.setRows([0,50]);h.resize();assert.equal(h.width(),55,'stacked cards share the available pixels');assert.equal(h.rowGrowth(),0);
  h.setRoom(800);h.resize();assert.equal(h.width(),74,'stop reserving space once the portrait reaches the fleet limit');
  h.setRows([]);h.resize();assert.equal(h.rowGrowth(),0,'no space is reserved for missing enemies');
  h.cleanup();
});

test('longer tasks and route summaries reclaim portrait height before shrinking the map',()=>{
  const h=harness({natural:240,rows:[0,0],room:261.75});h.flush();assert.equal(h.width(),74);
  h.setQuest(65);h.resize();assert.equal(h.width(),51);
  h.setContent(290);h.resize();assert.equal(h.height(),218);assert.equal(h.rowGrowth(),0);
  h.setContent(988);h.resize();assert.equal(h.height(),116);
  h.cleanup();
});

test('stretching the forecast card to the task footer does not shrink the map on subsequent fits',()=>{
  const h=harness({rows:[0],room:280});h.flush();
  const initialMap=h.height(),initialPortrait=h.width();
  for(const fill of [175,360,0]){
    h.setForecastFill(fill);h.resize();assert.equal(h.height(),initialMap);assert.equal(h.width(),initialPortrait);
  }
  h.setForecastFill(175);h.setContent(295);h.resize();assert.equal(h.height(),initialMap-35);
  h.cleanup();
});

test('a map still loading leaves available room for the enemies',()=>{
  const h=harness({hasMap:false,rows:[0],room:15.8});h.flush();assert.equal(h.width(),65);
  h.resize();assert.equal(h.width(),65);h.cleanup();
});

test('before simulation only the threat heading uses the height left after the map and portraits',()=>{
  const h=harness({natural:240,rows:[0,0],room:261});h.flush();h.resize();
  assert.equal(h.headingSpace(),6);assert.equal(h.height(),240);assert.equal(h.width(),74);
  h.setRoom(241);h.resize();assert.equal(h.headingSpace(),0);assert.equal(h.height(),240);h.cleanup();
});

test('the compact forecast reveals only whole summary and node blocks that fit the spare space',()=>{
  const h=harness({rows:[0,0]});let height=0,tableWidth=320;
  const flags=new Set(),rect=(bottom,right,top=0)=>({top,height:Math.max(0,bottom-top),bottom,right});
  const footer=h.left.getBoundingClientRect().bottom-9-52-12-9;
  const top=()=>footer-height+2*h.headingSpace();
  const preview={getBoundingClientRect:()=>rect(Math.max(footer,top()),400,top()),
    querySelectorAll:()=>[],
    querySelector:selector=>({getBoundingClientRect:()=>{
      const table=selector==='table';
      return rect(top()+(table?174:76)+(table?4:2)*h.headingSpace(),table?tableWidth:400,top());
    }}),
    toggleAttribute:(name,on)=>on?flags.add(name):flags.delete(name)};
  const find=h.left.querySelector;h.left.querySelector=s=>s==='.paa-forecast-preview'?preview:find(s);
  h.flush();const mapHeight=h.height();
  for(const [space,width,expected,gap] of [[75,320,[],6],[76,320,['data-summary'],0],[90,320,['data-summary'],3],
    [174,320,['data-summary','data-nodes'],0],[202,320,['data-summary','data-nodes'],4],[210,320,['data-summary','data-nodes'],6],
    [225,480,['data-summary'],6],[12,320,[],6],[4,320,[],2]]){
    height=space;tableWidth=width;h.resize();
    for(let i=0;i<2;i++){
      assert.deepEqual([...flags],expected);assert.equal(h.height(),mapHeight);assert.equal(h.headingSpace(),gap);h.resize();
    }
  }
  h.cleanup();
});

test('a long ship risk list yields to complete forecast rows without shrinking the map',()=>{
  const h=harness({rows:[0,0]}),flags=new Set(),shown=new Set();
  const footer=h.left.getBoundingClientRect().bottom-9-52-12-9;
  let height=129,wrapped=0;
  const top=()=>footer-height+2*h.headingSpace();
  const rect=bottom=>({top:top(),height:bottom-top(),bottom,right:370});
  const block=height=>({getBoundingClientRect:()=>rect(top()+height+2*h.headingSpace())});
  const rows=[45,64,83,102].map((end,index)=>({
    getBoundingClientRect:()=>block(end+(index?wrapped:0)+(index&&flags.has('data-summary')?136:0)).getBoundingClientRect(),
    toggleAttribute(name,on){assert.equal(name,'data-visible');if(on)shown.add(index);else shown.delete(index);}
  }));
  const preview={getBoundingClientRect:()=>rect(Math.max(footer,top())),
    querySelector:selector=>selector==='.paa-balance-summary'?block(238+wrapped):selector.endsWith('summary-head')?block(26):null,
    querySelectorAll:selector=>selector==='.paa-balance-summary-row'?rows:[],
    toggleAttribute(name,on){if(on)flags.add(name);else flags.delete(name);}};
  const find=h.left.querySelector;h.left.querySelector=s=>s==='.paa-forecast-preview'?preview:find(s);
  h.flush();const initial=h.height();
  for(const [space,wrap,mode,count,gap] of [[129,0,'partial',4,6],[238,0,'summary',4,0],[237,0,'partial',4,6],
    [102,0,'partial',4,0],[101,0,'partial',3,4],[80,17,'partial',1,6],[81,17,'partial',2,0],
    [44,0,'none',0,6],[45,0,'partial',1,0],[240,0,'summary',4,0],[65,0,'partial',2,0]]){
    height=space;wrapped=wrap;
    for(let i=0;i<3;i++){
      h.resize();assert.equal(h.height(),initial);assert.equal(h.headingSpace(),gap,`spacing at ${space}`);
      assert.deepEqual([...flags],mode==='none'?[]:['data-'+mode]);
      if(mode==='partial')assert.deepEqual([...shown],rows.slice(0,count).map((_,index)=>index));
    }
  }
  h.cleanup();
});

test('expanded forecast adds heading space only after the full scroll content fits',()=>{
  const h=harness();let available=228,scrollTop=0;
  const details={querySelector:()=>({}),getBoundingClientRect:()=>({bottom:250+4*h.headingSpace()-scrollTop})};
  const scroll={get clientHeight(){return available;},get scrollTop(){return scrollTop;},
    getBoundingClientRect:()=>({top:50}),querySelector:()=>details};
  const find=h.left.querySelector;
  h.left.querySelector=s=>s==='.paa-wb-threat > .paa-balance-scroll[data-open=true]'?scroll:find(s);
  h.setExpanded('.paa-balance-toggle[aria-expanded=true]');h.flush();assert.equal(h.headingSpace(),6);
  available=209;h.resize();assert.equal(h.headingSpace(),2);
  available=180;scrollTop=20;h.resize();assert.equal(h.headingSpace(),0);
  h.resize();assert.equal(h.headingSpace(),0);h.cleanup();
});

test('expanded details and transitions preserve the settled compact dimensions',()=>{
  const h=harness({rows:[0]});h.flush();assert.equal(h.height(),261);
  h.setRoom(400);
  for(const open of ['.paa-wb-route-requirements[data-open=true]','.paa-balance-toggle[aria-expanded=true]','.paa-airbase-disclosure[data-open=true]']){
    h.setExpanded(open);h.resize();assert.equal(h.height(),261);assert.equal(createMapFit.fitNow(h.left),false);
  }
  h.setExpanded('');
  for(const transition of ['data-quest-focus','data-map-transition','data-result-transition']){
    h.setTransition(transition);h.resize();assert.equal(h.rowGrowth(),0);assert.equal(h.height(),261);
  }
  h.setTransition('');assert.equal(createMapFit.fitNow(h.left),true);assert.equal(h.width(),74);
  h.cleanup();assert.equal(h.width(),74);
});

test('one portrait limit follows the fleet width and height even while the forecast is expanded',()=>{
  const h=harness({room:800,rows:[0]});
  const limit=()=>parseFloat(h.left.style.getPropertyValue('--paa-threat-portrait-max-width'));
  h.flush();assert.equal(limit(),74);
  h.setExpanded('.paa-balance-toggle[aria-expanded=true]');
  h.setPortrait({width:64,height:28});h.resize();assert.equal(limit(),48);
  h.setPortrait({width:48,height:37});h.resize();assert.equal(limit(),48);
  h.setPortrait({width:64,height:37});h.resize();assert.equal(limit(),64);
  h.setPortrait({width:0,height:0});h.resize();assert.equal(limit(),48);
  h.setExpanded('');h.setPortrait(null);h.resize();assert.equal(limit(),48);assert.equal(h.width(),48);
  h.cleanup();
});
