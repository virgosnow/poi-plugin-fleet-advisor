'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture'),W=require('../../src/ui/workbench/workbench_model');
const {createCalculationProgress}=require('../../src/ui/components/calculation_progress');
test('late sortie progress displays actual work and advances only when the worker reports it',()=>{
 const progress=createCalculationProgress({sortie:true});
 for(const done of [0,20,90]){
   assert.match(progress.update({stage:'boss-final',completed:done,total:90}),new RegExp('终选模拟批次 '+done+'/90'));
   assert.equal(progress.snapshot().completed,done);assert.equal(progress.snapshot().total,90);
   assert.equal(progress.tick(),null);
 }
 progress.update({stage:'routes'});assert.equal(progress.snapshot().completed,undefined);
});
test('sortie progress distinguishes the final fleet search from follow-up comparisons',()=>{
 const progress=createCalculationProgress({sortie:true});
 let previous=0;
 for(const [stage,label] of [['boss-pilot','初选模拟批次'],['boss-final','终选模拟批次'],['boss-aircraft','复核舰载机配装'],['boss-dispatch','复核陆航方案'],['assessment','复核反潜与烟幕']]){
   for(const completed of [0,24,64]){
     assert(progress.update({stage,completed,total:64}).startsWith(label+' '+completed+'/64'));
     const {percent}=progress.snapshot();assert(percent>=previous);previous=percent;
   }
 }
 assert.equal(previous,88);
});
test('shared calculation progress identifies practice stages and remains an estimate',()=>{
 const progress=createCalculationProgress();
 assert.match(progress.update({stage:'prepare'}),/准备舰队资料与计算环境 · 预计总进度 1%/);
 assert.match(progress.update({stage:'practice'}),/筛选演习编成与配装 · 预计总进度 5%/);
 assert.match(progress.tick(),/筛选演习编成与配装 · 预计总进度 [0-9]+%/);
 assert.match(progress.update({stage:'finalize'}),/核对结果 · 预计总进度 95%/);
});
test('structured progress renders the same percentage independently of source wording and language',()=>{
 const {setLocale}=require('../../src/shared/i18n');
 const {createProgressComponent}=require('../../src/ui/components/calculation_progress');
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
   useState:value=>[value,()=>{}],useEffect:()=>{}};
 const progress=createCalculationProgress();progress.update({stage:'practice'});
 const channel={value:'計算中の別の表示形式',progress:progress.snapshot(),listeners:new Set()};
 const view=createProgressComponent(React);
 try{
  setLocale('ja-JP');let tree=view({channel});
  assert.equal(tree.children.find(n=>n.type==='strong').children[0],'5%');
  assert.equal(tree.children.find(n=>n.type==='small').children[0],'演習編成と装備を選定中');
  setLocale('zh-TW');tree=view({channel});
  assert.equal(tree.children.find(n=>n.type==='strong').children[0],'5%');
  assert.equal(tree.children.find(n=>n.type==='small').children[0],'篩選演習編成與配裝');
  assert.deepEqual(progress.snapshot(),{stage:'practice',percent:5});
 }finally{setLocale('zh-CN');}
});
test('retained progress detaches while hidden and catches up without animating layout width',()=>{
 const {createProgressComponent}=require('../../src/ui/components/calculation_progress');
 let active=true,effect,value='准备 · 预计总进度 4%';
 const channel={value,listeners:new Set()};
 const View=createProgressComponent({createContext:()=>({}),useContext:()=>active,
  createElement:(type,props,...children)=>({type,props,children:children.flat()}),
  useState:()=>[value,next=>{value=next;}],useEffect:fn=>{effect=fn;}});
 View({channel});let off=effect();assert.equal(channel.listeners.size,1);
 off();active=false;assert.equal(View({channel}),null);effect();assert.equal(channel.listeners.size,0);
 channel.value='计算 · 预计总进度 85%';active=true;View({channel});off=effect();
 const bar=View({channel}).children[1].children[0];assert.deepEqual(bar.props.style,{transform:'scaleX(0.85)'});
 off();assert.equal(channel.listeners.size,0);
});

test('practice recommendation blocks the retained cards with shared progress until it completes',async()=>{
 const store=fixture(),states=[],refs=[];let si=0,ri=0,resolve,reject,report;
 store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:10}]}],revision:1};store.questState={known:true,tasks:[]};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef:value=>refs[ri++]||(refs[ri-1]={current:value}),
  useState(initial){const at=si++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const service={preview:()=>({}),createSnapshot:()=>({snapshotId:'test'}),recommendPracticeFleet:(args,onProgress)=>{report=onProgress;return new Promise((yes,no)=>{resolve=yes;reject=no;});}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>service});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=()=>{si=0;ri=0;return Page({kind:'practice',automaticOperations:false});};
 let tree=render();assert.equal(walk(tree).find(n=>n.props.className==='paa-wb-complete').props.disabled,true);
 await walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();assert.equal(report,undefined);
 walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
 assert.equal(walk(tree).find(n=>n.props.className==='paa-wb-complete').props.disabled,false);
 const run=walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();
 tree=render();let result=walk(tree).find(n=>n.props.className==='paa-wb-fleet-results');
 assert.equal(tree.props['data-calculating'],true);const left=walk(tree).find(n=>n.props.className==='paa-wb-left');
 assert.equal(left.props['aria-busy'],true);assert.equal(left.props.inert,'');
 assert.equal(result.props['aria-busy'],true);assert.equal(walk(result).find(n=>n.props.className==='paa-wb-fleet-results-content').props.inert,'');
 assert(walk(result).some(n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay'));
 assert(walk(result).some(n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay paa-practice-narrow-overlay'),
   'the narrow layout has a calculation overlay anchored to the fleet cards');
 assert.equal(walk(result).filter(n=>n.props.className==='paa-wb-empty').length,6);
 await new Promise(done=>setTimeout(done,35));assert.equal(typeof report,'function');
 report({stage:'practice'});tree=render();let progress=walk(tree).find(n=>n.type?.name==='CalculationProgress');
 assert.match(progress.props.channel.value,/筛选演习编成与配装 · 预计总进度 5%/);
 report({stage:'finalize'});assert.match(progress.props.channel.value,/核对结果 · 预计总进度 95%/);
 resolve({scheme:{ships:[W.entry(store,1)]},enemyKnown:true});await run;tree=render();
 assert(!walk(tree).some(n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay'));
 assert.equal(tree.props['data-calculating'],false);assert.equal(walk(tree).find(n=>n.props.className==='paa-wb-left').props.inert,undefined);
 assert(walk(tree).some(n=>n.props['data-ship-id']===1));
 const second=walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();await new Promise(done=>setTimeout(done,35));reject(new Error('测试异常'));await second;
 tree=render();assert(!walk(tree).some(n=>n.props.className==='paa-wb-calculating paa-wb-fleet-overlay'));
 assert(walk(tree).some(n=>n.children?.includes('测试异常')));
});
