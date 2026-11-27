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

test('opening conditions starts compression for both base rewards and net income',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const preview of ['true','false']){
    let mutate,stage=null;const table={dataset:{preview}},copy={style:{},setAttribute(key,value){this[key]=value},getBoundingClientRect(){return {height:this['data-exp-reward-compact']==='space'?230:190}},remove(){}};
    const win={setTimeout,clearTimeout,CSS:{supports:()=>false},getComputedStyle:()=>({paddingBottom:'0',marginBottom:'0'}),
      ResizeObserver:class{observe(){}disconnect(){}},MutationObserver:class{constructor(callback){mutate=callback}observe(){}disconnect(){}}};
    const detail={open:true,matches:s=>s==='.paa-exp-requirements'},content={clientHeight:100,scrollTop:0,clientTop:0,hasAttribute:()=>false,removeAttribute(){},
      getBoundingClientRect:()=>({top:100}),children:[{getClientRects:()=>[1],getBoundingClientRect:()=>({bottom:180})}]};
    const income={ownerDocument:{},parentElement:{appendChild(){}},getClientRects:()=>[1],getBoundingClientRect:()=>({width:400,height:230}),cloneNode:()=>copy,
      querySelector:selector=>selector==='.paa-exp-income-table'?table:null,getAttribute:()=>stage,setAttribute:(key,value)=>{stage=value},removeAttribute:()=>{stage=null}};
    const node={ownerDocument:{defaultView:win},querySelector:s=>({'.paa-exp-requirements':detail,'.paa-exp-income':income,'.paa-exp-requirements-content':content,'.paa-wb-calculation-region':{}})[s],hasAttribute:()=>false};
    const stop=listen(node);mutate([{type:'attributes',attributeName:'open',target:detail}]);assert.equal(stage,'space',`preview=${preview}`);
    detail.open=false;mutate([{type:'attributes',attributeName:'open',target:detail}]);assert.equal(stage,null);stop();
  }
});
