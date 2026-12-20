'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {choose,naturalHeight,measureReward,normalConditionHeight,listen}=require('../../src/ui/expedition/reward_fit');

test('reward compression keeps original font size when spacing alone fits',()=>{
  assert.equal(choose('space',120,120,230,190),'space');
  assert.equal(choose('space',120,121,230,190),'space');
  assert.equal(choose('space',120,122,230,190),'tight');
  assert.equal(choose('tight',160,120,230,190),'tight','a small amount of spare room cannot yet restore spacing');
  assert.equal(choose('tight',163,120,230,190),'space');
  assert.equal(choose('tight',120,120,230,190,43),'space','unused reward-card height also permits restoration');
  assert.equal(choose('tight',NaN,120,230,190),'tight');
});

test('condition height includes overflow and remains correct after scrolling',()=>{
  const child=(bottom,margin='0px')=>({getClientRects:()=>[1],getBoundingClientRect:()=>({bottom}),margin});
  const first=child(145),last=child(205,'3px');
  const content={children:[first,last],clientTop:1,scrollTop:20,getBoundingClientRect:()=>({top:100})};
  const win={getComputedStyle:node=>node===content?{paddingBottom:'4px'}:{marginBottom:node.margin}};
  assert.equal(naturalHeight(content,win),131);
});

test('offscreen reward measurement restores the DOM even if layout fails',()=>{
  const attrs={},copy={style:{},setAttribute:(key,value)=>{attrs[key]=value;},getBoundingClientRect:()=>({height:attrs['data-exp-reward-compact']==='space'?220:184}),remove(){this.removed=true}};
  const parent={appendChild(node){assert.equal(node,copy);}},income={ownerDocument:{},parentElement:parent,cloneNode:()=>copy,getBoundingClientRect:()=>({width:400})};
  assert.deepEqual(measureReward(income),{space:220,tight:184});assert(copy.removed);assert.equal(attrs['aria-hidden'],'true');
  copy.removed=false;copy.getBoundingClientRect=()=>{throw Error('layout failed')};assert.throws(()=>measureReward(income),/layout failed/);assert(copy.removed);
});

test('a compact condition list is measured at its normal size without changing the visible list',()=>{
  const attributes={'data-exp-condition-compact':''};
  const child={getClientRects:()=>[1],getBoundingClientRect:()=>({bottom:180})};
  const copy={style:{},children:[child],clientTop:0,scrollTop:0,
    removeAttribute:key=>delete attributes[key],setAttribute:(key,value)=>{attributes[key]=value},
    getBoundingClientRect:()=>({top:100}),remove(){this.removed=true}};
  const content={hasAttribute:()=>true,cloneNode:()=>copy,parentElement:{appendChild:node=>assert.equal(node,copy)},getBoundingClientRect:()=>({width:350})};
  const win={getComputedStyle:node=>node===copy?{paddingBottom:'0px'}:{marginBottom:'0px'}};
  assert.equal(normalConditionHeight(content,win),80);
  assert.equal(attributes['data-exp-condition-compact'],undefined);
  assert.equal(attributes['data-exp-condition-probe'],'');
  assert.equal(copy.style.width,'350px');assert(copy.removed);
});

test('the most readable scale that fits is measured at the rendered width',()=>{
  let scale=1;
  const copy={style:{setProperty:(_,n)=>{scale=Number(n);},removeProperty:()=>{scale=1;}},
    setAttribute(){},removeAttribute(){},remove(){},getBoundingClientRect:()=>({height:12+200*scale})};
  const income={ownerDocument:{},parentElement:{appendChild(){}},cloneNode:()=>copy,getBoundingClientRect:()=>({width:420})};
  const fitted=measureReward(income,true,180);
  assert(fitted.scale>.83&&fitted.scale<=.84);
  assert(fitted.scaledHeight<=180);
  const short=measureReward(income,true,140);
  assert.equal(short.scale,.75);
  assert(short.scaledHeight>140);
  assert.equal(measureReward(income,true,240).scale,undefined);
});

test('reopening conditions fits base rewards and net income independently of the previous layout',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const preview of ['true','false']){
    let mutate,resize,stage=null,compact=false,scale=null,required=80,probes=0;
    const style=()=>({setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];}});
    const cloneLayout=()=>{
      const section={name:'paa-expedition-detail',style:{...style(),'--paa-exp-target-height':'5px'},removeAttribute(k){delete this[k];}};
      const reward={style:{...style(),'--paa-exp-reward-scale':'0.75'},setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];}};
      const list={setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];},
        get scrollHeight(){return required-('data-exp-condition-compact' in this?20:0);},
        get clientHeight(){
          const size=reward['data-exp-reward-compact']==='space'?230:190;
          return 330-size*Number(reward.style['--paa-exp-reward-scale']||1);
        }};
      return {style:{},clientHeight:330,scrollHeight:330,setAttribute(){},remove(){probes--;},
        querySelector:s=>({'.paa-exp-requirements':section,'.paa-exp-income':reward,'.paa-exp-requirements-content':list})[s]};
    };
    const table={dataset:{preview}},copy={style:{},setAttribute(key,value){this[key]=value},removeAttribute(key){delete this[key];},
      getBoundingClientRect(){return {height:({space:230,tight:190})[this['data-exp-reward-compact']]??275}},remove(){}};
    const win={setTimeout,clearTimeout,CSS:{supports:()=>false},getComputedStyle:()=>({paddingBottom:'0',marginBottom:'0'}),
      ResizeObserver:class{constructor(callback){resize=callback}observe(){}disconnect(){}},MutationObserver:class{constructor(callback){mutate=callback}observe(){}disconnect(){}}};
    const detail={open:true,matches:s=>s==='.paa-exp-requirements'},content={toggleAttribute(k,on){compact=on;},removeAttribute(){compact=false;}};
    const income={ownerDocument:{},style:{removeProperty(){scale=null;},setProperty(k,v){scale=Number(v);}},
      parentElement:{appendChild(){},clientWidth:400,cloneNode:cloneLayout},getClientRects:()=>[1],getBoundingClientRect:()=>({width:400,height:230,top:20}),cloneNode:()=>copy,
      querySelector:selector=>selector==='.paa-exp-income-table'?table:null,getAttribute:()=>stage,hasAttribute:()=>false,toggleAttribute(){},
      setAttribute:(key,value)=>{if(key==='data-exp-reward-compact')stage=value;},removeAttribute:key=>{if(key==='data-exp-reward-compact')stage=null;}};
    let bottom=260;const region={clientHeight:330,getBoundingClientRect:()=>({bottom}),appendChild(probe){
      probes++;
      const section=probe.querySelector('.paa-exp-requirements');
      assert.equal(section.name,undefined);assert.equal(section.style['--paa-exp-target-height'],undefined);
    }};
    const node={ownerDocument:{defaultView:win},querySelector:s=>({'.paa-exp-requirements':detail,'.paa-exp-income':income,'.paa-exp-requirements-content':content,'.paa-wb-calculation-region':region})[s],hasAttribute:()=>false};
    const stop=listen(node);mutate([{type:'attributes',attributeName:'open',target:detail}]);assert.equal(stage,'space',`preview=${preview}`);
    detail.open=false;mutate([{type:'attributes',attributeName:'open',target:detail}]);
    t.mock.timers.tick(500);assert.equal(stage,'space','closed conditions still fit the reward card');
    bottom=220;resize();t.mock.timers.tick(500);assert.equal(stage,'tight');
    bottom=340;resize();t.mock.timers.tick(500);assert.equal(stage,null,'larger windows restore normal text');
    const toggle=open=>{detail.open=open;mutate([{type:'attributes',attributeName:'open',target:detail}]);};
    required=185;
    toggle(true);assert.equal(stage,'tight');assert(compact);assert(scale>.85&&scale<.9);
    const first=scale;
    for(const delay of [0,100,500]){
      toggle(false);assert.equal(scale,null);assert(!compact);
      t.mock.timers.tick(delay);
      toggle(true);resize();t.mock.timers.tick(600);
      assert.deepEqual([stage,compact,scale],['tight',true,first]);
    }
    required=80;resize();t.mock.timers.tick(600);
    assert.deepEqual([stage,compact,scale],['space',false,null]);
    assert.equal(probes,0);
    stop();
  }
});
