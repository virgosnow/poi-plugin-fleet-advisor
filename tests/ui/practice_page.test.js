'use strict';
require('../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture'),W=require('../../src/ui/workbench/workbench_model');
const {assessPracticeCombat,practiceForecastKey}=require('../../src/application/practice_combat');
// Run effects after render, with persistent references and cleanup on dependency
// changes. A no-op useEffect cannot exercise either dispatch or cancellation.
function forecastPage(t,store,overrides={}){
 const states=[],refs=[],effects=[],calls=[],dispatches=[];let si,ri,ei,queued,props={};
 t.mock.timers.enable({apis:['setTimeout','setInterval']});
 const React={Fragment:'fragment',createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
  useRef(initial){const i=ri++;return refs[i]||(refs[i]={current:initial});},
  useState(initial){const i=si++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;
   dispatches[i] ||= value=>{states[i]=typeof value==='function'?value(states[i]):value;};return [states[i],dispatches[i]];},
  useEffect(fn,deps){const i=ei++,old=effects[i];if(!old||deps.some((v,j)=>!Object.is(v,old.deps[j])))
   queued.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};
 React.useLayoutEffect=React.useEffect;
 const service={preview:()=>({}),...overrides,async assessPracticeCombat(input,isCurrent){
  calls.push({input,isCurrent});
  return overrides.assessPracticeCombat?overrides.assessPracticeCombat(input,isCurrent):assessPracticeCombat(input.store,input);
 }};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>service});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=next=>{props={...props,...next};si=ri=ei=0;queued=[];const tree=Page(props);for(const effect of queued)effect();return tree;};
 const flush=async()=>{t.mock.timers.tick(300);await new Promise(resolve=>setImmediate(resolve));return render();};
 const unmount=()=>{for(const e of effects.splice(0))e.cleanup?.();};t.after(unmount);
 return {states,dispatches,render,walk,flush,calls,unmount};
}
test('practice shows a manual slot gap and clears it after the draft is corrected',t=>{
 const store=fixture(),{states,walk,render}=forecastPage(t,store);
 store.info.ships[1].api_slot=[101,102];
 store.info.equips={101:{api_slotitem_id:1},102:{api_slotitem_id:1}};
 store.const.$equips[1]={api_name:'主砲',api_type:[0,0,1,1]};
 store.const.$shipTypes[3]={api_equip_type:{1:1}};
 states[0]=[W.entry(store,1),null,null,null,null,null];states[3]={1:true};
 const clear=slot=>{
  walk(render()).filter(n=>n.props.className==='paa-wb-gear')[slot].props.onClick();
  walk(render()).find(n=>n.type==='button'&&n.children.includes('清空此槽')).props.onClick();
 };
 clear(0);
 assert.match(walk(render()).find(n=>n.props.role==='alert').children[0],/「测试舰1」第 1 槽为空，第 2 槽已有装备/);
 assert.deepEqual(states[0][0].slots,[-1,102]);
 clear(1);assert.equal(walk(render()).find(n=>n.props.role==='alert'),undefined);
});
test('practice supply action follows observed draft state, controls and execution state',t=>{
 const store=fixture(),states=[],refs=[],effects=[],intervals=[];let si,ri,ei,pending,props={},tree,stopped=0,applied;
 t.mock.method(global,'setInterval',(fn,ms)=>{const timer={fn,ms,active:true};intervals.push(timer);return timer;});
 t.mock.method(global,'clearInterval',timer=>{if(timer)timer.active=false;});
 const React={Fragment:'fragment',createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
  useRef(initial){const i=ri++;return refs[i]||(refs[i]={current:initial});},
  useState(initial){const i=si++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;return [states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value;}];},
  useEffect(fn,deps){const i=ei++,old=effects[i];if(!old||deps.some((v,j)=>!Object.is(v,old.deps[j])))pending.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};
 React.useLayoutEffect=React.useEffect;
 let mode='controls';const service={preview:()=>({}),getExperimentalSettings:()=>({recognitionMode:mode})};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>service});
 const walk=n=>n&&typeof n==='object'?[n,...(n.children||[]).flatMap(walk)]:[];
 const render=next=>{props={...props,...next};si=ri=ei=0;pending=[];tree=Page(props);for(const effect of pending)effect();return tree;};
 const button=()=>walk(tree).find(n=>n.props.className==='paa-primary paa-wb-apply');
 const label=()=>button().children.join('');
 const poll=()=>{const timer=intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));assert(timer);timer.fn();render();};
 t.after(()=>effects.forEach(effect=>effect?.cleanup?.()));
 render({automaticOperations:true,onStop:()=>stopped++,onApply:scheme=>{applied=scheme;}});
 states[0]=[W.entry(store,1),null,null,null,null,null];render();const draft=states[0];
 assert.equal(label(),'应用编成');assert.equal(button().props.disabled,false);
 store.info.ships[1].api_fuel=0;poll();assert.equal(label(),'应用并补给');assert.match(button().props['data-tooltip'],/自动补给/);
 button().props.onClick({});assert.equal(applied.ships[0].id,1);assert.equal(states[0],draft);
 mode='image';render();assert.equal(label(),'应用编成');assert.equal(button().props.disabled,false);
 mode='controls';store.info.fleets[0].api_mission=[1];poll();assert.equal(button().props.disabled,true);assert.equal(label(),'应用编成');
 store.info.fleets[0].api_mission=[0];poll();assert.equal(label(),'应用并补给');
 const snapshot=refs.find(ref=>ref.current?.state==='low');assert(snapshot,'supply observation is retained separately from the mutable store');
 render({busy:true});assert.equal(label(),'停止操作');button().props.onClick({});assert.equal(stopped,1);
 store.info.ships[1].api_fuel=store.const.$ships[1].api_fuel_max;
 render({stopping:true});assert.equal(snapshot.current.state,'low','in-place updates do not change the running observation');
 assert.equal(label(),'正在停止…');assert.equal(button().props.disabled,true);button().props.onClick({});assert.equal(stopped,1);
 render({busy:false,stopping:false,hidden:true});assert.equal(snapshot.current.state,'low','hidden page retains its last observation');
 render({hidden:false});assert.equal(snapshot.current.state,'full');assert.equal(label(),'应用编成');
 delete store.info.ships[1].api_bull;poll();assert.equal(label(),'应用编成');assert.equal(button().props['data-tooltip'],'配装后补给需求待确认');
 store.info.ships[1].api_bull=store.const.$ships[1].api_bull_max;poll();assert.equal(button().props['data-tooltip'],undefined);
 store.const.$ships[1].api_maxeq=[18,0];store.const.$equips[501]={api_id:501,api_name:'舰载机',api_type:[0,0,6,6]};
 store.info.equips[101]={api_id:101,api_slotitem_id:501};store.info.ships[1].api_slot=[101,-1];store.info.ships[1].api_onslot=[10,0];
 poll();assert.equal(label(),'应用编成');assert.equal(button().props['data-tooltip'],'配装后补给需求待确认');
 states[0]=[{...draft[0],slots:[101,-1]},null,null,null,null,null];render();assert.equal(label(),'应用并补给');
 store.info.ships[1].api_onslot[0]=18;poll();assert.equal(label(),'应用编成');
 render({automaticOperations:false});assert.equal(button(),undefined);assert.equal(draft[0].slots[0],-1);
});

test('practice morale badges show every state and retain their value during application',()=>{
 const store=fixture(),states=[],refs=[];let i=0,j=0;
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=n=>n&&typeof n==='object'?[n,...(n.children||[]).flatMap(walk)]:[];
 const render=busy=>{i=0;j=0;return Page({kind:'practice',busy,automaticOperations:false});};
 states[0]=[W.entry(store,1),W.entry(store,2),W.entry(store,3),W.entry(store,4),null,null];
 [19,20,40,50].forEach((value,index)=>{store.info.ships[index+1].api_cond=value;});
 const labels=tree=>walk(tree).filter(n=>n.props['data-mechanism']==='expedition-morale').map(n=>n.children.find(c=>typeof c==='string'));
 const sparkle=tree=>walk(tree).filter(n=>n.props.className==='paa-wb-portrait paa-fleet-portrait-toggle').map(n=>!!n.props['data-sparkled']);
 let tree=render(false);assert.deepEqual(labels(tree),['红脸 19','疲劳 20','士气 40','✦ 有闪 50']);assert.deepEqual(sparkle(tree),[false,false,false,true]);
 store.info.ships[1].api_cond=50;tree=render(true);assert.deepEqual(labels(tree),['红脸 19','疲劳 20','士气 40','✦ 有闪 50']);assert.deepEqual(sparkle(tree),[false,false,false,true]);
 store.info.ships[1].api_cond=49;
 store.info.ships[3].api_cond=null;
 assert.deepEqual(labels(render(false)),['士气 49','疲劳 20','士气','✦ 有闪 50']);
});
test('forecast remains visible while opponent details change',async t=>{
  const store=fixture();
  store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:50}]}],revision:1};
  const {states,walk,render,flush,calls}=forecastPage(t,store,{assessPracticeCombat:({scheme,opponent})=>({
    fingerprint:practiceForecastKey(store,scheme.ships,opponent),
    forecast:{status:'estimated',samples:100,rows:[{label:'S',count:80,percent:80},{label:'A',count:20,percent:20}]}})});
  let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();
  states[0]=[W.entry(store,1),null,null,null,null,null];tree=render();
  assert(walk(tree).some(n=>n.children.includes('计算中…')));assert.equal(calls.length,0);tree=await flush();
  let details=walk(tree).find(n=>n.props.className==='paa-practice-forecast-detail');assert(details);
  assert.equal(details.type,'div');assert(walk(details).some(n=>n.props.className==='paa-practice-forecast'));
  assert.deepEqual(walk(details).filter(n=>n.props.className==='paa-practice-forecast-bar-fill').map(n=>n.props.style.width),['80%','20%']);
  assert.equal(walk(tree).find(n=>n.props.className==='paa-practice-opponent-layout').props['data-open'],true);
  assert(!walk(details).some(n=>n.type==='summary'));
  const compact=walk(tree).find(n=>n.props['data-quest-focus-key']==='forecast');
  const summary=walk(compact).find(n=>n.props.className==='paa-practice-forecast-summary');
  assert.deepEqual(summary.children.map(n=>typeof n==='string'?n:n.children[0]),['S胜 80%',' · ','A胜 20%']);
  assert.deepEqual(walk(summary).filter(n=>n.props['data-rank']).map(n=>n.props.style['--paa-practice-rank-color']),['#e3bc65','#7bc8a6']);
  assert.equal(compact.props['aria-label'],undefined);
  assert.equal(walk(compact).filter(n=>n.props.className==='paa-quest-sr-only').length,1);
  walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
  walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
  assert.equal(walk(tree).find(n=>n.props.className==='paa-practice-opponent-layout').props['data-open'],true);
  assert(walk(tree).some(n=>n.props.className==='paa-practice-forecast'));
  await flush();assert.equal(calls.length,1);
});
test('practice focus forecast colors each displayed rank and preserves unknown, rounding and interaction',async t=>{
 const styles=require('../../src/ui/practice/practice_styles');
 assert.match(styles,/\.paa-practice-forecast-summary-rank\{[^}]*font-weight:400/);
 const palette={S:'#e3bc65',A:'#7bc8a6',B:'#6aa6d8',C:'#d39b69',D:'#d87e80'};
 for(const [rank,color] of Object.entries(palette)){
  await t.test(rank,async t=>{
   const store=fixture();store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:50}]}],revision:1};
   const {states,walk,render,flush}=forecastPage(t,store,{assessPracticeCombat:({scheme,opponent})=>({
    fingerprint:practiceForecastKey(store,scheme.ships,opponent),forecast:{status:'estimated',samples:1000,rows:[{label:rank,count:1,percent:0}]}})});
   let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();
   states[0]=[W.entry(store,1),null,null,null,null,null];tree=render();
   let compact=walk(tree).find(n=>n.props['data-quest-focus-key']==='forecast');
   assert.equal(walk(compact).find(n=>n.props.className==='paa-quest-focus-value').children[0],'—');
   tree=await flush();walk(tree).find(n=>n.type?.name==='QuestSection').props.onOpenChange(true);tree=render();
   compact=walk(tree).find(n=>n.props['data-quest-focus-key']==='forecast');
   const segment=walk(compact).find(n=>n.props['data-rank']===rank);
   assert.equal(segment.props.style['--paa-practice-rank-color'],color);
   assert.equal(segment.children[0],`${rank}${['S','A','B'].includes(rank)?'胜':'败'} 少于 1%`);
   assert.equal(compact.type,'button');assert.equal(compact.props['aria-label'],undefined);
   assert.equal(walk(compact).filter(n=>n.props.className==='paa-quest-sr-only').length,1);
   compact.props.onClick();tree=render();assert.equal(walk(tree).find(n=>n.props.className==='paa-wb-left').props['data-quest-focus'],undefined);
  });
 }
});
test('practice drag keeps attribute expansion on each ship',()=>{
 for(const firstOpen of [true,false]){
  const store=fixture(),states=[],refs=[],effects=[];let i=0,j=0;
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:fn=>effects.push(fn),
   useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
  const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
  states[0]=[W.entry(store,1),W.entry(store,2),W.entry(store,3),null,null,null];states[3]={1:firstOpen,2:true,3:!firstOpen};
  const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
  const tree=Page({automaticOperations:false}),grid=require('../helpers/ship_drag_grid')([1,2,3]);
  walk(tree).find(node=>node.props.className==='paa-wb-ships').props.ref.current=grid.root;
  const effect=effects.find(fn=>String(fn).includes('drag(grid.current'));const dispose=effect();grid.swap(0,2);dispose();
  assert.deepEqual(states[0].filter(Boolean).map(slot=>slot.id),[3,2,1]);
  assert.deepEqual(states[3],{1:firstOpen,2:true,3:!firstOpen});
 }
});
test('practice ship cards expand independently and clear their state when removed',()=>{
 const store=fixture(),states=[],refs=[];let i=0,j=0;
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[],render=()=>{i=0;j=0;return Page({automaticOperations:false});};
 const button=(tree,id)=>walk(tree).find(n=>n.props['aria-controls']===`paa-practice-stats-${id}`),click=(tree,id)=>button(tree,id).props.onClick({currentTarget:{closest:()=>null}});
 states[0]=[W.entry(store,1),W.entry(store,2),null,null,null,null];let tree=render();click(tree,1);tree=render();
 assert.equal(button(tree,1).props['aria-expanded'],true);assert.equal(button(tree,2).props['aria-expanded'],false);
 click(tree,2);tree=render();const first=walk(tree).find(n=>n.type==='article'&&n.props['data-ship-id']===1);
 walk(first).find(n=>n.props.className==='paa-wb-remove').props.onClick();tree=render();
 assert.equal(button(tree,2).props['aria-expanded'],true);assert.equal(states[3][1],undefined);
 states[0]=[W.entry(store,1),W.entry(store,2),null,null,null,null];tree=render();assert.equal(button(tree,1).props['aria-expanded'],false);
 walk(tree).find(n=>n.props.className==='paa-wb-quiet'&&n.children.includes('一键清空')).props.onClick();assert.deepEqual(states[3],{});
 states[0]=[W.entry(store,2),null,null,null,null,null];assert.equal(button(render(),2).props['aria-expanded'],false);
});
test('practice ship attributes follow the draft equipment in every supported language',()=>{
 const {setLocale}=require('../../src/shared/i18n'),store=fixture(),states=[],refs=[];let i=0,j=0;
 Object.assign(store.const.$ships[2],{api_ctype:1,api_aftershipid:'0'});
 store.const.$equips[1]={api_id:1,api_name:'测试炮',api_type:[0,0,1,1],api_houg:5};
 store.info.equips[101]={api_id:101,api_slotitem_id:1,api_level:0};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=()=>{i=0;j=0;return Page({automaticOperations:false});};
 try{
  states[0]=[W.entry(store,2),null,null,null,null,null];let tree=render();
  walk(tree).find(n=>n.props['aria-controls']==='paa-practice-stats-2').props.onClick({currentTarget:{closest:()=>null}});
  const fire=(tree,label)=>walk(walk(tree).find(n=>n.props['aria-label']===label)).find(n=>n.type==='div'&&n.children[0]?.type==='dt'&&n.children[0].children.includes('火力')).children[1].children[0];
  tree=render();assert.equal(fire(tree,'草稿配装属性'),20);
  states[0]=[{...W.entry(store,2),slots:[101,-1]},null,null,null,null,null];
  for(const [locale,label] of [['zh-CN','草稿配装属性'],['zh-TW','草稿配裝屬性'],['ja-JP','装備案の能力値']]){
   setLocale(locale);const localized=render();assert.equal(fire(localized,label),25);
   assert.equal(walk(localized).find(n=>n.props['aria-label']===label).props['data-tooltip'],undefined);
  }
  setLocale('zh-CN');tree=render();
  walk(tree).find(n=>n.props['aria-controls']==='paa-practice-stats-2').props.onClick({currentTarget:{closest:()=>null}});
  assert.equal(fire(render(),'草稿配装属性'),25,'closing retains the last visible draft value');
  states[0]=[W.entry(store,2),null,null,null,null,null];tree=render();assert.equal(fire(tree,'草稿配装属性'),25);
  walk(tree).find(n=>n.props['aria-controls']==='paa-practice-stats-2').props.onClick({currentTarget:{closest:()=>null}});
  assert.equal(fire(render(),'草稿配装属性'),20,'reopening uses the latest draft');
  assert.deepEqual(store.info.ships[2].api_slot,[-1,-1]);
 }finally{setLocale('zh-CN');}
});
test('practice application retains an equivalent current equipment instance',()=>{
 const store=fixture(),states=[],refs=[];let i=0,j=0,applied;
 store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:50}]}],revision:1};
 for(const id of [101,102])store.info.equips[id]={api_id:id,api_slotitem_id:501,api_level:0,api_alv:0};
 store.const.$equips[501]={api_id:501,api_name:'测试炮',api_type:[0,0,1,1]};store.info.ships[2].api_slot=[101,-1];
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=()=>{i=0;j=0;return Page({kind:'practice',automaticOperations:true,onApply:scheme=>{applied=scheme;}});};
 let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();
 states[0]=[{...W.entry(store,2),slots:[102,-1]},null,null,null,null,null];tree=render();
 const button=walk(tree).find(n=>n.props.className==='paa-primary paa-wb-apply');assert(!button.props.disabled);button.props.onClick();
 assert.equal(applied.ships[0].slots[0],101);assert.equal(states[0][0].slots[0],102);
});
async function appliedPractice(t,{early=false,recommend=false,success=true,change=()=>{},supplyOnly=false}={}){
 const store=fixture(),opponent={id:10,index:1,level:100,ships:[{masterId:1,level:55}]};
 store.info.basic.api_member_id=1;store.practiceState={known:true,opponents:[opponent]};
 Object.assign(store.const.$ships[1],{api_ctype:1,api_aftershipid:'0',api_taik:[30,40],api_houg:[10,40],api_raig:[10,70],api_souk:[10,30],api_leng:1});
 store.const.$shipTypes[3]={api_equip_type:{2:1}};
 store.const.$equips[340]={api_id:340,api_name:'测试主炮',api_type:[0,0,2,2],api_houg:8,api_souk:1,api_leng:2};
 for(const id of [101,102,103])store.info.equips[id]={api_id:id,api_slotitem_id:340,api_level:id===103?2:0,api_alv:0};
 const ship=store.info.ships[1];
 Object.assign(ship,{api_nowhp:30,api_maxhp:30,api_kyouka:[0,0,0,0,0],api_lucky:[20,99],api_fuel:0,api_slot:[101,-1]});
 if(supplyOnly){ship.api_slot=[101,103];ship.api_karyoku=[26,40];store.info.fleets[0].api_ship=[1];}
 const draft={...W.entry(store,1),slots:[102,103]},scheme=W.scheme([draft],1);
 const controller=new (require('../../src/application/controller').Controller)({getStore:()=>store});
 const {states,render,walk,flush,calls}=forecastPage(t,store,{preview:(...args)=>controller.preview(...args),
  createSnapshot:()=>({snapshotId:'s'}),recommendPracticeFleet:async()=>({scheme,enemyKnown:true,
   practiceCombat:assessPracticeCombat(store,{scheme,opponent})})});
 let finish,submitted;
 states[2]=10;render({automaticOperations:true,onApply:value=>{submitted=value;return new Promise(resolve=>finish=resolve);}});
 if(recommend){
  const job=walk(render()).find(n=>n.props.className==='paa-wb-complete').props.onClick();
  render();t.mock.timers.tick(20);await job;
 }else states[0]=[draft,null,null,null,null,null];
 render();const tree=await flush(),original=states[0];
 const reading=tree=>walk(tree).filter(n=>['paa-practice-pie','paa-wb-metric speed','paa-wb-metric air'].includes(n.props.className)).map(n=>n.props['aria-label']);
 const before=reading(tree);assert.equal(before.length,3);assert.equal(calls.length,recommend?0:1);
 const pending=walk(tree).find(n=>n.props.className==='paa-primary paa-wb-apply').props.onClick();
 assert.deepEqual(submitted.ships[0].slots,[101,103]);render({busy:true});
 store.info.fleets[0].api_ship=[1];ship.api_slot=[101,103];ship.api_karyoku=[26,40];ship.api_fuel=10;
 if(recommend)store.info=structuredClone(store.info);
 assert.deepEqual(reading(render()),before);change(store,opponent,states);
 finish(success);
 if(early){const first=reading(render({busy:false}));if(recommend)assert.deepEqual(first,before);}
 await pending;
 const after=reading(render({busy:false}));assert.equal(states[0],original);assert.deepEqual(original[0].slots,[102,103]);
 const poll=async()=>{t.mock.timers.tick(1000);return reading(await flush());};
 return {before,after,store,opponent,poll,calls,show:hidden=>reading(render({hidden}))};
}

for(const recommend of [false,true])test(`practice keeps ${recommend?'recommended':'manually fitted'} results, XP and air through a verified application`,async t=>{
 const a=await appliedPractice(t,{recommend,early:recommend});
 assert.deepEqual(a.after,a.before);assert.deepEqual(await a.poll(),a.before);
 a.show(true);assert.deepEqual(a.show(false),a.before);
 assert.equal(a.calls.length,recommend?0:1);
 Object.assign(a.store.info.ships[1],{api_fuel:1,api_exp:[200,100],api_cond:46});
 assert.deepEqual(await a.poll(),a.before);
 a.store.info.ships[1].api_cond=19;assert.notDeepEqual(await a.poll(),a.before);
 assert.equal(a.calls.length,recommend?0:1);
});

test('practice resupply alone preserves the forecast until the selected opponent changes',async t=>{
 const a=await appliedPractice(t,{supplyOnly:true,early:true});
 assert.deepEqual(a.after,a.before);a.opponent.comment='updated';assert.deepEqual(await a.poll(),a.before);
 a.opponent.ships[0].level++;assert.equal((await a.poll()).length,2);assert.equal(a.calls.length,1);
});

for(const [reason,change] of Object.entries({
 'failed run':()=>{},'wrong live instance':s=>s.info.ships[1].api_slot[0]=102,'extra ship':s=>s.info.fleets[0].api_ship.push(2),
 'changed formation':(_s,_o,states)=>states[17]='doubleLine','changed result':(_,o)=>o.rank='S',
 'away fleet':s=>s.info.fleets[0].api_mission[0]=1,'sortie':s=>s.sortie={sortieStatus:[true]},
 'new account':s=>s.info.basic.api_member_id++,'damage':s=>s.info.ships[1].api_nowhp--,'morale':s=>s.info.ships[1].api_cond--,
 'changed equipment':s=>s.info.equips[103].api_level++,'new opponent fleet':(_,o)=>o.ships[0].level++,
 'changed reference data':s=>s.const.$shipTypes[3].api_equip_type[2]=0
}))test(`practice does not transfer results after ${reason}`,async t=>{
 const a=await appliedPractice(t,{early:true,success:reason!=='failed run',change});
 assert.equal(a.after.length,2);assert.equal((await a.poll()).length,2);assert.equal(a.calls.length,1);
});

test('practice imports a live fleet as a draft and schedules a new forecast without refitting',async t=>{
 const store=fixture();let calls=0;
 store.info.fleets[2].api_ship=[2,3];store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:50}]}],revision:1};
 store.const.$equips[501]={api_id:501,api_name:'测试炮',api_type:[0,0,1,1]};store.const.$shipTypes[2]={api_equip_type:{1:1}};
 store.info.equips[101]={api_id:101,api_slotitem_id:501};store.info.ships[2].api_slot=[101,-1];
 const {Controller}=require('../../src/application/controller'),controller=new Controller({getStore:()=>store});
 const service={preview:(...args)=>{calls++;return controller.preview(...args);},recommendPracticeFleet:()=>assert.fail('import must not recommend or refit')};
 const {states,render,walk,flush,calls:forecasts}=forecastPage(t,store,service);
 let tree=render({automaticOperations:true});walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
 const before=JSON.stringify(store),picker=walk(tree).find(n=>n.type?.name==='FleetImportPicker');assert(picker);
 picker.props.onImport(3);render();assert.equal(forecasts.length,0);tree=await flush();
 assert.deepEqual(states[0].filter(Boolean).map(s=>s.id),[2,3]);assert(states[0].filter(Boolean).every(s=>s.pin));
 assert.deepEqual(states[0][0].slots,[101,-1]);assert.equal(forecasts.length,1);
 assert.deepEqual(forecasts[0].input.scheme,W.scheme(states[0],1));assert.equal(forecasts[0].input.opponent.id,10);
 assert.equal(states[1],1);assert(calls>0);assert.equal(JSON.stringify(store),before);
 assert(walk(tree).some(n=>n.props['data-ship-id']===2));
});
test('practice forecast becomes stale without recalculation when draft equipment changes in place',async t=>{
 const store=fixture();
 store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:50}]}],revision:1};
 store.const.$equips[501]={api_id:501,api_name:'测试炮',api_type:[0,0,1,1],api_houg:1};
 store.info.equips[101]={api_id:101,api_slotitem_id:501,api_level:0};store.info.ships[2].api_slot=[101,-1];
 const {states,walk,render,flush,calls}=forecastPage(t,store);
 const tree=render();walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();
 states[0]=[W.entry(store,2),null,null,null,null,null];render();await flush();assert.equal(calls.length,1);
 render();await flush();assert.equal(calls.length,1,'unchanged data keeps the forecast cache');
 store.const.$equips[501].api_houg=2;const stale=render();await flush();assert.equal(calls.length,1,'in-place equipment changes do not recalculate');
 assert(walk(stale).some(n=>n.children.includes('对手或舰娘资料已变化，请重新补全或调整编成。')));
 states[0]=states[0].slice();render();await flush();assert.equal(calls.length,2,'an explicit draft edit recalculates');
 assert.equal(states[0][0].id,2,'the draft remains selected');
});
test('practice poll detects an in-place fleet change without clearing its draft',()=>{
 const store=fixture(),states=[],refs=[],effects=[];let i=0,j=0,tick;
 store.practiceState={known:true,opponents:[],revision:1};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:fn=>effects.push(fn),
  useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const oldSet=global.setInterval,oldClear=global.clearInterval;
 global.setInterval=fn=>{tick=fn;return 1;};global.clearInterval=()=>{};
 try{
  const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
  states[0]=[{...W.entry(store,2)},null,null,null,null,null];Page({kind:'practice',automaticOperations:false});
  const effect=effects.find(fn=>String(fn).includes('nextSignature'));assert(effect);const cleanup=effect();assert(tick);
  const revision=states[6];tick();assert.equal(states[6],revision,'unchanged state does not refresh');
  store.info.ships[2].api_nowhp--;tick();assert.equal(states[6],revision+1);
  assert.equal(states[0][0].id,2);cleanup();
 }finally{global.setInterval=oldSet;global.clearInterval=oldClear;}
});

test('practice refresh keeps its forecast for unrelated changes and identical opponent sync',async t=>{
 const store=fixture();
 store.practiceState={known:true,revision:1,opponents:[{id:10,name:'对手',ships:[{masterId:1,level:50}]}]};
 const {states,walk,render,flush,calls}=forecastPage(t,store);
 let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();
 states[0]=[W.entry(store,2),null,null,null,null,null];render();await flush();assert.equal(calls.length,1);
 store.info.ships={...store.info.ships,3:{...store.info.ships[3],api_lv:99}};store.info.equips={...store.info.equips,999:{api_slotitem_id:9}};
 store.info.resources=[1,2,3,4];store.practiceState={...store.practiceState,revision:2,opponents:structuredClone(store.practiceState.opponents)};
 render();await flush();assert.equal(calls.length,1,'unrelated inventory and an identical sync do not repeat the forecast');
 store.practiceState.opponents[0].ships[0].level++;tree=render();await flush();assert.equal(calls.length,1,'a changed opponent marks the forecast stale');
 assert(walk(tree).some(n=>n.children.includes('对手或舰娘资料已变化，请重新补全或调整编成。')));
 assert.equal(states[0][0].id,2);states[0]=states[0].slice();render();await flush();assert.equal(calls.length,2,'a manual edit calculates using the current opponent');
});

test('practice edits coalesce, late results lose to the current draft, and passive changes invalidate before the poll',async t=>{
 const store=fixture(),finish=[],cancelled=[];
 store.practiceState={known:true,opponents:[{id:10,ships:[{masterId:1,level:50}]}]};
 const {states,render,walk,flush,calls}=forecastPage(t,store,{
  assessPracticeCombat:({scheme,opponent})=>new Promise(resolve=>{
   const fingerprint=practiceForecastKey(store,scheme.ships,opponent);
   finish.push(reason=>resolve({fingerprint,forecast:{status:'unknown',reason}}));
  }),cancelStaleWorkbenchRecommendation:request=>cancelled.push(request)
 });
 states[2]=10;
 for(const id of [1,2,3]){states[0]=[W.entry(store,id),null,null,null,null,null];render();t.mock.timers.tick(30);}
 assert.equal(calls.length,0);await flush();assert.equal(calls.length,1);assert.equal(calls[0].input.scheme.ships[0].id,3);
 states[0]=[W.entry(store,4),null,null,null,null,null];render();await flush();
 assert.equal(calls[0].isCurrent(),false);assert.equal(calls[1].isCurrent(),true);assert.deepEqual(cancelled,[calls[0].isCurrent]);
 finish[1]('new');await flush();finish[0]('old');const tree=await flush();
 assert(walk(tree).some(n=>n.children.includes('new')));assert(!walk(tree).some(n=>n.children.includes('old')));
 states[17]='doubleLine';render();await flush();assert.equal(calls[2].input.ownFormation,'doubleLine');
 store.practiceState.opponents[0].ships[0].level++;
 assert.equal(calls[2].isCurrent(),false);finish[2]('late');const stale=await flush();
 assert(walk(stale).some(n=>n.children.includes('对手或舰娘资料已变化，请重新补全或调整编成。')));
 await flush();assert.equal(calls.length,3);
});

test('switching opponents, hiding, applying or unmounting discards practice work, including delayed callbacks',async t=>{
 const store=fixture(),finish=[],activity=[];
 store.practiceState={known:true,opponents:[10,20].map(id=>({id,ships:[{masterId:1,level:50}]}))};
 const {states,render,walk,flush,calls,unmount}=forecastPage(t,store,{
  setRecommendationPageActive:(kind,active)=>activity.push([kind,active]),
  assessPracticeCombat:({scheme,opponent})=>new Promise(resolve=>{
   const fingerprint=practiceForecastKey(store,scheme.ships,opponent);
   finish.push(()=>resolve({fingerprint,forecast:{status:'unknown',reason:'late'}}));
  })
 });
 states[2]=10;states[0]=[W.entry(store,1),null,null,null,null,null];render();render({hidden:true});await flush();
 assert.equal(calls.length,0);assert.deepEqual(activity,[['practice',true],['practice',false]]);
 render({hidden:false});await flush();render({hidden:true});assert(!calls[0].isCurrent());
 render({hidden:false});finish[0]();const visible=await flush();assert(!walk(visible).some(n=>n.children.includes('late')));
 render({busy:true});assert(!calls[1].isCurrent());finish[1]();await flush();assert.equal(calls.length,2);
 render({busy:false});const current=await flush();assert.equal(calls.length,3);
 walk(current).filter(n=>n.props.className==='paa-practice-opponent-select')[1].props.onClick();render();
 assert(!calls[2].isCurrent());finish[2]();await flush();assert.equal(calls.length,3);
 states[0]=[W.entry(store,2),null,null,null,null,null];render();await flush();assert.equal(calls[3].input.opponent.id,20);
 unmount();assert(!calls[3].isCurrent());const before=states.slice();finish[3]();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(states,before,'no state updates after disposal');
});

test('a combined practice forecast is reused once, stays stale across passive edits and never falls back to a renderer simulation',async t=>{
 const store=fixture(),opponent={id:10,ships:[{masterId:1,level:50}]};store.practiceState={known:true,opponents:[opponent]};
 const estimate=t.mock.method(require('../../src/domain/combat/practice_forecast'),'estimate');
 const {states,walk,render,flush,calls}=forecastPage(t,store,{
  createSnapshot:()=>({snapshotId:'fixture'}),recommendPracticeFleet:async request=>{
   assert.equal(request.includeForecast,true);
   const scheme={fleet:1,ships:[W.entry(store,1)]};
   return {scheme,enemyKnown:true,practiceCombat:{fingerprint:practiceForecastKey(store,scheme.ships,opponent),ownFormation:'lineAhead',
     forecast:{status:'estimated',samples:1024,rows:[{label:'S',count:1024,percent:100}]},
     experience:{status:'estimated',sOnly:true,ships:[{id:1,flagship:true,normal:{min:30,max:32},representativeNormal:31}]}}};
  },assessPracticeCombat:()=>{throw Error('no worker');}
 });
 states[2]=10;const job=walk(render()).find(n=>n.props.className==='paa-wb-complete').props.onClick();
 render();t.mock.timers.tick(20);await job;render();const tree=await flush();
 assert(walk(tree).some(n=>n.props.className==='paa-practice-forecast'));assert(walk(tree).some(n=>n.children.includes('旗舰经验 约 31')));
 assert.equal(calls.length,0);render({hidden:true});store.info.ships[1].api_cond=46;render({hidden:false});
 assert(walk(await flush()).some(n=>n.props.className==='paa-practice-forecast'));
 render({hidden:true});store.info.ships[1].api_cond=29;render({hidden:false});
 const stale=await flush();assert.equal(calls.length,0);assert(!walk(stale).some(n=>n.props.className==='paa-practice-forecast'));
 assert(walk(stale).some(n=>n.children.includes('对手或舰娘资料已变化，请重新补全或调整编成。')));
 store.info.basic.api_member_id=123;render();await flush();assert.equal(states[17],'auto');
 await flush();assert.equal(calls.length,0,'account rotation must not resubmit when it resets formation');
 states[0]=states[0].slice();render();const failed=await flush();assert.equal(calls.length,1);
 assert(walk(failed).some(n=>n.children.includes('战斗资料不足')));assert.equal(estimate.mock.callCount(),0);
});

test('practice can inspect an away fleet but warns that it cannot be applied, in every language',()=>{
 const {setLocale}=require('../../src/shared/i18n'),store=fixture(),states=[],refs=[];let i=0,j=0;
 store.info.fleets[2].api_ship=[2,3];store.info.fleets[2].api_mission=[1,1];
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>{throw Error('away')}})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[],render=()=>{i=0;j=0;return Page({automaticOperations:true});};
 try{
  walk(render()).find(n=>n.type?.name==='FleetImportPicker').props.onImport(3);
  for(const [locale,text] of [['zh-CN','导入舰队当前仅供参考，暂不可应用'],['zh-TW','匯入艦隊目前僅供參考，暫時無法套用'],['ja','読込んだ艦隊は参考表示です。現在は反映できません']]){
   setLocale(locale);const nodes=walk(render());assert(nodes.some(n=>n.props.className==='paa-fleet-warning'&&n.children.includes(text)));
   assert.equal(nodes.find(n=>n.props.className==='paa-primary paa-wb-apply').props.disabled,true);
  }
  assert.deepEqual(states[0].filter(Boolean).map(s=>s.id),[2,3]);
 }finally{setLocale('zh-CN');}
});

test('practice renders recommendation errors in the currently selected language',async()=>{
 const {setLocale}=require('../../src/shared/i18n'),store=fixture(),states=[],refs=[];let i=0,j=0;
 store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:50}]}],revision:1};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const service={preview:()=>({}),createSnapshot:()=>({snapshotId:'test'}),recommendPracticeFleet:async()=>{throw Object.assign(Error('legacy'),{code:'PRACTICE_TARGETS_OVER_CAPACITY',details:{count:7,capacity:6}});}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>service});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[],render=()=>{i=0;j=0;return Page({automaticOperations:false});};
 try{
  walk(render()).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();
  await walk(render()).find(n=>n.props.className==='paa-wb-complete').props.onClick();
  for(const [locale,expected] of [['ja',/計7隻で、6隻/],['zh-TW',/共 7 艘，超過 6 艘/],['zh-CN',/共 7 艘，超过 6 艘/]]){
   setLocale(locale);const warning=walk(render()).find(n=>n.props['data-state']==='error');assert.match(warning.children.join(''),expected);
  }
  const firstErrorKey=walk(render()).find(n=>n.props.className==='paa-error-toast').props.key;
  await walk(render()).find(n=>n.props.className==='paa-wb-complete').props.onClick();
  assert.notEqual(walk(render()).find(n=>n.props.className==='paa-error-toast').props.key,firstErrorKey);
 }finally{setLocale('zh-CN');}
});
test('practice error panel fixes the diagnosed ship in the draft without changing game fleets',async()=>{
 const store=fixture(),states=[],refs=[],requests=[];let i=0,j=0,applied=0;
 store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:50}]}],revision:1};
 store.info.fleets[1].api_ship=[2];store.info.fleets[1].api_mission=[0,0];
 const before=JSON.stringify(store),diagnosed={id:2,masterId:2,name:store.const.$ships[2].api_name,level:store.info.ships[2].api_lv,fleet:2};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const service={preview:()=>({}),createSnapshot:()=>({snapshotId:'test'}),recommendPracticeFleet:async args=>{
  requests.push(args);if(requests.length===1)throw Object.assign(Error('no fleet'),{code:'PRACTICE_QUEST_NO_FLEET',details:{excludedFleetShips:[diagnosed]}});
  return {scheme:{ships:args.slots.filter(Boolean)},enemyKnown:true};}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>service});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[],render=()=>{i=0;j=0;return Page({automaticOperations:false,onApply:()=>applied++});};
 let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();
 states[0]=[{...W.entry(store,1),pin:true,keep:{0:true}},null,null,null,null,null];
 await walk(render()).find(n=>n.props.className==='paa-wb-complete').props.onClick();tree=render();
 const panel=walk(tree).find(n=>n.props.className==='paa-error-toast');assert(panel);
 const button=walk(panel).find(n=>n.props['data-practice-pin-ship']===2);assert(button);
 const held=states[0][0];states[0]=[held,...[3,4,5,6,7].map(id=>W.entry(store,id))];
 walk(render()).find(n=>n.props['data-practice-pin-ship']===2).props.onClick();tree=render();
 assert.match(walk(tree).find(n=>n.props.className==='paa-practice-error-action-status').children.join(''),/草稿已满/);
 assert.deepEqual(states[0].map(slot=>slot.id),[1,3,4,5,6,7]);
 states[0]=[held,null,null,null,null,null];walk(render()).find(n=>n.props['data-practice-pin-ship']===2).props.onClick();
 tree=render();assert.equal(states[0][0].id,1);assert.deepEqual(states[0][0].keep,{0:true});
 assert.equal(states[0][1].id,2);assert.equal(states[0][1].pin,true);assert(!walk(tree).some(n=>n.props.className==='paa-error-toast'));
 await walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();
 assert.equal(requests[1].slots[1].id,2);assert.equal(requests[1].slots[1].pin,true);
 assert.equal(applied,0);assert.equal(JSON.stringify(store),before);
});
test('pinning from a real quest error lets the next recommendation use an excluded fleet ship',async()=>{
 const store=fixture(),states=[],refs=[];let i=0,j=0;
 for(const [index,name] of ['磯波','浦波','綾波改二','敷波'].entries()){
  const id=index+1;store.const.$ships[id].api_name=name;store.const.$ships[id].api_yomi=name;
  store.info.ships[id].api_lv=60;store.info.ships[id].api_locked=1;
 }
 store.info.fleets[0].api_ship=[];store.info.fleets[1].api_ship=[3];store.info.fleets[1].api_mission=[0,0];
 store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:50}]}]};
 store.questState={known:true,complete:true,tasks:[{api_no:339,api_category:3,api_state:2,api_title:'「十九駆」演習!'}]};
 const before=JSON.stringify(store);
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const service={preview:()=>({}),createSnapshot:()=>({snapshotId:'test'}),recommendPracticeFleet:async args=>require('../../src/recommendation/practice').recommendPractice(store,args)};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>service});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[],render=()=>{i=0;j=0;return Page({automaticOperations:false});};
 let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
 walk(tree).find(n=>n.type?.name==='QuestSection').props.onToggleQuest('P339');tree=render();
 await walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();tree=render();
 const button=walk(tree).find(n=>n.props['data-practice-pin-ship']===3);assert(button,'the real task error exposes a pin button');
 button.props.onClick();tree=render();assert.equal(states[0][0].id,3);assert.equal(states[0][0].pin,true);
 await walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();tree=render();
 assert(!walk(tree).some(n=>n.props.className==='paa-error-toast'));
 assert(states[0].some(slot=>slot?.id===3&&slot.pin));assert.equal(JSON.stringify(store),before);
});
test('overview navigation selects an active practice quest without clearing the existing draft',()=>{
 const store=fixture(),states=[],refs=[],effects=[];let i=0,j=0;
 store.questState={known:true,complete:true,tasks:[{api_no:371,api_category:3,api_state:2,api_title:'春です！「春雨」、演習しますっ！'}]};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:fn=>effects.push(fn),
  useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},
  useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({})});
 const intent={id:1,kind:'practice',code:'P371'},walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=(props={})=>{i=0;j=0;effects.length=0;return Page({navigationIntent:intent,...props});};
 const consume=props=>{render(props);effects.find(fn=>String(fn).includes('handledNavigation.current===intent.id'))();return render(props);};
 let tree=render();states[0]=[W.entry(store,1),null,null,null,null,null];
 walk(tree).find(n=>n.type?.name==='QuestSection').props.onOpenChange(true);
 for(const props of [{hidden:true},{busy:true}]){
  consume(props);tree=render();assert.equal(walk(tree).find(n=>n.type?.name==='QuestSection').props.open,true);
  assert.deepEqual(walk(tree).find(n=>n.type?.name==='QuestSection').props.selectedQuests,[]);
 }
 tree=consume();let section=walk(tree).find(n=>n.type?.name==='QuestSection');
 assert.deepEqual(section.props.selectedQuests,['P371']);assert.equal(section.props.open,false);assert.equal(states[0][0].id,1);
 section.props.onOpenChange(true);tree=consume();section=walk(tree).find(n=>n.type?.name==='QuestSection');
 assert.equal(section.props.open,true,'repeated intent leaves manually reopened focus alone');
 store.questState={known:true,complete:true,tasks:[]};tree=consume({navigationIntent:{...intent,id:2}});
 section=walk(tree).find(n=>n.type?.name==='QuestSection');
 assert.equal(section.props.open,true);assert.deepEqual(section.props.selectedQuests,['P371']);assert.equal(states[0][0].id,1);
 assert(walk(tree).some(n=>n.props.className==='paa-error-toast'),'failed navigation reports an error');
});
test('turning off the fishing display preserves selected practice tasks',t=>{
 const {render,walk}=forecastPage(t,fixture());
 const section=props=>walk(render(props)).find(n=>n.type?.name==='QuestSection').props;
 const tasks=['2611C2','2611C3','P371'];
 for(const code of tasks)section({sauryUiEnabled:true}).onToggleQuest(code);
 section({sauryUiEnabled:false});
 assert.deepEqual(section().selectedQuests,tasks);
});
test('practice task focus compresses the upper sections and keeps the fleet draft',()=>{
 const store=fixture(),states=[],refs=[];let i=0,j=0;
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(initial){const at=j++;return refs[at]||(refs[at]={current:initial});},useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[],render=()=>{i=0;j=0;return Page({automaticOperations:false});};
 let tree=render();states[0]=[W.entry(store,1),null,null,null,null,null];tree=render();
 walk(tree).find(n=>n.type?.name==='QuestSection').props.onOpenChange(true);tree=render();
 assert.equal(walk(tree).find(n=>n.props.className==='paa-wb-left').props['data-quest-focus'],true);
 const compact=walk(tree).find(n=>n.props.className==='paa-quest-focus-rows');assert.equal(compact.children.length,3);
 compact.children[0].props.onClick();tree=render();assert.equal(walk(tree).find(n=>n.props.className==='paa-wb-left').props['data-quest-focus'],undefined);
 assert.equal(states[0][0].id,1);
});
test('practice completes an empty fleet without specifying training ships',async()=>{
 const store=fixture(),states=[],requests=[];let i=0;
 store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:50}]}],revision:1};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
  useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const service={preview:()=>({}),createSnapshot:()=>({snapshotId:'test'}),recommendPracticeFleet:async args=>{
  requests.push(args);return require('../../src/recommendation/practice').recommendPractice(store,args);
 }};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>service});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[],render=()=>{i=0;return Page({kind:'practice',automaticOperations:false});};
 let tree=render();
 assert.equal(walk(tree).find(n=>n.props.className==='paa-practice-training-empty-hint').children[0],'无特别指定');
 assert.equal(walk(tree).find(n=>n.props.className==='paa-practice-training-trigger').props['aria-label'],'优先培养舰娘：无特别指定');
 walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
 const complete=walk(tree).find(n=>n.props.className==='paa-wb-complete');assert.equal(complete.props.disabled,false);
 await complete.props.onClick();tree=render();
 assert.equal(requests.length,1);assert.deepEqual(requests[0].trainingShipIds,[]);assert(requests[0].slots.every(slot=>slot===null));
 assert.equal(states[0].filter(Boolean).length,6);assert.equal(new Set(states[0].map(slot=>slot.id)).size,6);
 assert.equal(walk(tree).find(n=>n.props.className==='paa-practice-training-empty-hint').children[0],'无特别指定');
 assert(!walk(tree).some(n=>n.props.className==='paa-fleet-warning'));
});
test('practice hides special attack badges while retaining ordinary combat mechanisms',()=>{
 const mechanism=require('../../src/domain/combat/ship_mechanisms');
 const cases=[['special-shelling',[['大和改二重',10],['武蔵改二',9]]],
   ['special-night',[['金剛改二丙',8],['比叡改二丙',8]]],
   ['special-submarine',[['迅鯨改',20],['伊58改',14],['伊168改',13]]]];
 for(const [special,names] of cases){
   const store=fixture(),states=[];let i=0;
   names.forEach(([name,type],index)=>Object.assign(store.const.$ships[index+1],{api_name:name,api_stype:type}));
   for(const ship of Object.values(store.info.ships))Object.assign(ship,{api_nowhp:100,api_maxhp:100});
   store.info.useitems={95:{api_id:95,api_count:2}};
   Object.assign(store.const.$ships[4],{api_slot_num:3,api_maxeq:[0,0,0]});
   Object.assign(store.info.ships[4],{api_slot:[600,601,602],api_onslot:[0,0,0]});
   Object.assign(store.info.ships[5],{api_slot:[603,604],api_lucky:[40,99]});
   Object.assign(store.const.$ships[6],{api_maxeq:[0,2]});
   Object.assign(store.info.ships[6],{api_slot:[605,606],api_onslot:[0,2]});
   [['高角炮',1,10,16],['高角炮',1,10,16],['电探',12,4,11],['鱼雷',5,0,5],['鱼雷',5,0,5],
     ['発煙装置(煙幕)',93,0,54],['九八式水上偵察機(夜偵)',10,0,50]].forEach(([name,type,aa,icon],index)=>{
     const id=600+index;store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,icon],api_tyku:aa,api_raig:type===5?8:0};
     store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
   });
   const slots=[1,2,3,4,5,6].map(id=>W.entry(store,id));states[0]=slots;
   const actual=mechanism.fleetMechanisms(store,slots,mechanism.fleetSpeed(store,slots));
   assert(actual.get(1).some(b=>b.key===special),`${special} exists outside practice`);
   assert(actual.get(4).some(b=>b.key==='aaci'));assert(actual.get(5).some(b=>b.key==='night'&&b.label.includes('CI')));
   assert(actual.get(6).some(b=>b.key==='smoke'),'smoke remains visible outside practice');
   assert.match(actual.get(6).find(b=>b.key==='night-contact').detail,/均衡与空丧不可/);
   const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
     useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],()=>{}];}};
   const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
   const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
   const nodes=walk(Page({kind:'practice',automaticOperations:false}));
   assert(!nodes.some(n=>['special-shelling','special-night','special-submarine','smoke'].includes(n.props['data-mechanism'])));
   for(const key of ['speed','aaci','night','night-contact'])assert(nodes.some(n=>n.props['data-mechanism']===key),`${key} remains visible`);
   assert.match(nodes.find(n=>n.props['data-mechanism']==='night-contact').props['data-tooltip'],/均衡时条件待确认/);
 }
});
test('practice opponent list reserves five noninteractive rows until data arrives',()=>{
 const store=fixture(),states=[];let i=0;
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
   useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=()=>{i=0;return Page({kind:'practice',automaticOperations:false});};
 const rows=count=>Array.from({length:count},(_,index)=>({id:100+index,index:index+1,name:`对手${index+1}`}));
 for(const [known,count,shown,placeholders] of [[false,2,0,5],[true,0,0,5],[true,2,2,3],[true,5,5,0],[true,6,6,0]]){
   store.practiceState={known,opponents:rows(count),revision:count};const nodes=walk(render());
   assert.equal(nodes.filter(n=>n.props.className==='paa-practice-opponent-select').length,shown);
   const empty=nodes.filter(n=>n.props.className==='paa-practice-opponent-placeholder');assert.equal(empty.length,placeholders);
   assert(empty.every(n=>n.props['aria-hidden']===true&&!n.props.onClick&&n.children.length===0));
   if(!known){assert(nodes.some(n=>n.props.className==='paa-practice-cache-note paa-muted'||n.props.className==='paa-muted paa-practice-cache-note'));
     assert.equal(nodes.find(n=>n.props.className==='paa-wb-complete').props.disabled,true);}
 }
});

test('practice page displays observed opponents, preserves manual drafts and keeps unknowns explicit',async t=>{
 const store=fixture();
 store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',level:100,ships:[{masterId:1,level:55}]}],revision:1};
 store.questState={known:true,tasks:[{api_no:1,api_category:3,api_state:2,api_title:'演習任務',api_detail:'<b>演習で勝利</b>'},{api_no:2,api_category:4,api_state:2,api_title:'远征任务'}]};
 const {states,walk,render,flush}=forecastPage(t,store);
 let tree=render();assert.equal(walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props['aria-pressed'],false);
 assert.equal(walk(tree).find(n=>n.props.className==='paa-wb-complete').props.disabled,true);
 walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
 const complete=walk(tree).find(n=>n.props.className==='paa-wb-complete');
 assert(walk(complete).some(n=>n.type==='svg'&&n.props.width===15));assert(complete.children.includes('一键补全'));
 const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(' ');
 const initialMetrics=walk(tree).find(n=>n.props['aria-label']==='经验、制空与资源消耗');
 assert.match(text(initialMetrics),/旗舰经验 —/);assert.match(text(initialMetrics),/综合制空/);assert.match(text(initialMetrics),/预计消耗/);
 states[0]=[W.entry(store,1),null,null,null,null,null];tree=render();
 const noOpponentAir=walk(tree).find(n=>n.props.className==='paa-wb-metric air');
 assert.match(noOpponentAir.props['aria-label'],/综合制空 0/);assert.doesNotMatch(text(noOpponentAir),/选择对手后/);
 states[0]=Array(6).fill(null);tree=render();
 const quests=walk(tree).find(n=>n.type?.name==='QuestSection');
 assert.equal(quests.props.readOnly,undefined);assert.equal(quests.props.kind,'practice');assert.equal(typeof quests.props.onToggleQuest,'function');
 const practiceTask=quests.props.listTasks({state:store,questState:store.questState}).tasks[0];assert.equal(practiceTask.id,1);assert.equal(practiceTask.status,'unknown');assert.equal(practiceTask.supported,false);assert.equal(practiceTask.goals[0].label,'目标条件待确认');
 assert.equal(quests.props.listTasks({questState:{known:false}}).status,'unknown');
 walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
 const opponentSection=walk(tree).find(n=>n.type==='section'&&walk(n).some(c=>c?.type==='h3'&&c.children.includes('演习对手')));
 assert(walk(opponentSection).some(n=>n.props['aria-label']==='对手编成'));assert.match(text(opponentSection),/Lv\.55/);
 assert(!text(tree).includes('演习记录'));
 assert(!text(tree).includes('火力'));assert(!text(tree).includes('装甲'));
 assert(!text(tree).includes('历史配装'));
 states[0]=[W.entry(store,1),null,null,null,null,null];tree=render();assert(walk(tree).some(n=>n.props['data-ship-id']===1));
 tree=await flush();assert.match(text(tree),/参考装备主数据缺失/);
 assert(!walk(tree).some(n=>n.children.includes('应用编成')),'automation switch hides apply');
 Object.assign(store.const.$ships[1],{api_taik:[30,40],api_houg:[10,40],api_raig:[10,70],api_souk:[10,30],api_leng:1});
 store.const.$shipTypes[3]={api_equip_type:{2:1}};
 store.const.$equips[340]={api_id:340,api_name:'测试主炮',api_type:[0,0,2,2],api_houg:8,api_souk:1,api_leng:2};
 Object.assign(store.info.ships[1],{api_nowhp:30,api_maxhp:30,api_kyouka:[0,0,0,0,0],api_lucky:[20,99]});
 assert.match(text(render()),/资料已变化/);states[0]=states[0].slice();render();
 tree=await flush();assert(walk(tree).some(n=>n.props.role==='img'&&/胜|败/.test(n.props['aria-label'])));
 assert(!walk(tree).some(n=>n.props.className==='paa-practice-forecast-note'));
 assert(walk(tree).some(n=>n.props['aria-label']==='燃料 2'));assert(walk(tree).some(n=>n.props['aria-label']==='弹药 2–3'));
 assert(walk(tree).some(n=>n.props['aria-label']==='铝土 0'));assert.match(text(tree),/假设对手配装/);
 const xp=walk(tree).find(n=>n.props.className==='paa-wb-metric speed');
 assert.match(text(xp),/旗舰经验/);assert.match(xp.props['aria-label'],/旗舰/);assert.match(xp.props['data-tooltip'],/MVP/);
 assert(!walk(tree).some(n=>n.props.className==='paa-practice-experience'));
 const air=walk(tree).find(n=>n.props.className==='paa-wb-metric air');assert.match(air.props['data-tooltip'],/我方制空：.*满载/);assert.match(air.props['data-tooltip'],/敌方制空：.*假设可开发装备/);
 assert.match(air.props['data-tooltip'],/预计：/);assert.match(air.props['aria-label'],/预计/);assert.match(text(air),/预计/);assert.doesNotMatch(text(air),/参考/);
 const resources=walk(tree).find(n=>n.props.className==='paa-wb-metric los paa-practice-resources');assert.equal(resources.props['aria-label'],'预计资源消耗');
 assert.match(resources.props['data-tooltip'],/满补给、满载/);assert.match(resources.props['data-tooltip'],/假设配装/);assert.doesNotMatch(resources.props['data-tooltip'],/每架飞机|空确时/);
 const table=JSON.parse(xp.props['data-tooltip-content']);assert.deepEqual(table.sections[0].columns,['舰娘','普通','MVP']);assert(table.notes.join('').length<100);
 const running=render({busy:true,onStop:()=>{}});
 assert(walk(running).some(n=>n.props.className==='paa-primary paa-wb-apply'&&n.children.includes('停止操作')));
});

test('opponent rows keep result alignment and distinguish known wins, losses and unknown ranks',()=>{
 const store=fixture(),states=[];let i=0;
 const ranks=[null,'S','SS','A','B','C','D','E','unrecognized'];
 store.practiceState={known:true,opponents:ranks.map((rank,index)=>({id:index+10,index:index+1,name:`对手${index+1}`,level:100,rank})),revision:1};
 store.questState={known:true,tasks:[]};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
   useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],()=>{}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const tree=Page({kind:'practice',automaticOperations:false}),list=walk(tree).find(node=>node.props.className==='paa-practice-opponents');
 const buttons=walk(list).filter(node=>node.type==='button'&&node.props.className==='paa-practice-opponent-select');assert.equal(buttons.length,ranks.length);
 for(let index=0;index<ranks.length;index++){
   const rank=ranks[index],result=walk(buttons[index]).find(node=>node.props.className==='paa-practice-rank');assert(result);
   if(!rank||rank==='unrecognized'){
     assert.equal(result.props['data-outcome'],undefined);assert.equal(result.children.filter(Boolean).length,0);
     assert.doesNotMatch(buttons[index].props['aria-label'],/胜|败|未演习/);
   }else{
     const win=['SS','S','A','B'].includes(rank);
     assert.equal(result.props['data-outcome'],win?'win':'loss');
     assert.match(buttons[index].props['aria-label'],new RegExp(`${rank}${win?'胜':'败'}`));
     assert.equal(result.children[0].children[0],win?'胜利':'败北');assert.equal(result.children[1].children[0],rank);
   }
 }
});

test('opponent card places the portrait before the name, rank and signature',()=>{
 const store=fixture(),states=[];let i=0;
 store.practiceState={known:true,opponents:[{id:10,index:1,name:'甲',level:100,admiralRank:'大将',comment:'测试签名',flagship:1}],revision:1};
 store.questState={known:true,tasks:[]};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
  useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],()=>{}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const button=walk(Page({kind:'practice',automaticOperations:false})).find(node=>node.props.className==='paa-practice-opponent-select');
 assert.deepEqual(button.children.slice(0,2).map(node=>node.props.className),['paa-practice-opponent-portrait','paa-practice-opponent-body']);
 const body=button.children[1];assert.equal(body.children[0].children[1].children[0],'大将');assert.equal(body.children[1].children[0],'测试签名');
 assert.match(button.props['aria-label'],/大将.*测试签名/);
});

test('practice preserves restored formation until an observed opponent list actually changes',()=>{
 const store=fixture(),refs=[],calls=[];let stateIndex=0,refIndex=0,effects=[];
 store.practiceState={known:false,opponents:[],revision:1};store.questState={known:true,tasks:[]};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
  useState(initial){const at=stateIndex++;return [at===2?10:typeof initial==='function'?initial():initial,value=>calls.push([at,value])];},
  useRef(value){const at=refIndex++;return refs[at]||(refs[at]={current:value});},useEffect(fn){effects.push(fn);}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const update=()=>{stateIndex=0;refIndex=0;effects=[];Page({kind:'practice',hidden:true});const effect=effects.find(fn=>String(fn).includes('lastOpponentList.current'));assert(effect);effect();};
 update();store.practiceState={known:true,opponents:[{id:10}],revision:2};update();assert.deepEqual(calls,[]);
 store.practiceState={known:true,opponents:[{id:20},{id:10}],revision:3};update();assert.deepEqual(calls,[[16,{}]],'a different opponent does not change our formation');
 calls.length=0;
 store.practiceState={known:true,opponents:[{id:20}],revision:4};update();assert.deepEqual(calls,[[16,{}],[17,'auto'],[4,null],[8,'']],'background opponent rotation retains the draft');
});

test('selecting another practice opponent keeps the connected panel open and updates it immediately',()=>{
 const store=fixture(),states=[],refs=[];let i=0,r=0;
 store.practiceState={known:true,opponents:[
   {id:10,index:1,name:'甲',level:100,ships:[{masterId:1,level:55}]},
   {id:20,index:2,name:'乙',level:90,ships:null}
 ],revision:1};
 store.questState={known:true,tasks:[]};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef(value){const at=r++;return refs[at]||(refs[at]={current:value});},
   useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=()=>{i=0;r=0;return Page({kind:'practice',automaticOperations:false});};
 const items=tree=>walk(tree).filter(node=>node.props.className==='paa-practice-opponent-item');
 const toggle=item=>walk(item).find(node=>node.props.className==='paa-practice-opponent-toggle');
 const select=item=>walk(item).find(node=>node.props.className==='paa-practice-opponent-select');
 const expanded=item=>select(item).props['aria-pressed']?select(item).props['aria-expanded']:toggle(item).props['aria-expanded'];
 const panel=tree=>walk(tree).find(node=>node.props.className==='paa-practice-enemy-detail');
 let tree=render(),rows=items(tree);
 assert.equal(rows.length,2);assert.equal(expanded(rows[0]),false);assert.equal(expanded(rows[1]),false);
 assert(toggle(rows[0]),'unselected opponents retain their fleet count button');
 assert.equal(walk(toggle(rows[1])).find(node=>node.props.className==='paa-practice-opponent-count').children[0],'—');
 assert.match(toggle(rows[1]).props['aria-label'],/舰船数量待同步/);
 assert.equal(panel(tree).props['aria-hidden'],true);assert.equal(panel(tree).props.inert,'');
 rows[0].props.onClick();tree=render();rows=items(tree);
 assert.equal(expanded(rows[0]),true);assert.equal(expanded(rows[1]),false);
 assert.equal(select(rows[0]).props['aria-pressed'],true);assert.equal(select(rows[1]).props['aria-pressed'],false);
 assert.equal(panel(tree).props['aria-hidden'],false);assert(walk(panel(tree)).some(node=>node.props['aria-label']==='对手编成'));
 assert(walk(panel(tree)).some(node=>node.type==='small'&&node.children.includes('轻巡 · Lv.55')));
 rows[1].props.onClick();tree=render();rows=items(tree);
 assert.equal(select(rows[1]).props['aria-pressed'],true,'the selection changes immediately');
 assert.equal(panel(tree).props['data-open'],true,'the frame stays open without a fading phase');
 assert.equal(expanded(rows[0]),false);assert.equal(expanded(rows[1]),true);
 assert(walk(panel(tree)).some(node=>node.children?.includes('对手舰队资料待同步。')));
 select(rows[1]).props.onClick();tree=render();rows=items(tree);
 assert.equal(select(rows[1]).props['aria-pressed'],true);assert.equal(expanded(rows[1]),false);
 assert.equal(walk(toggle(rows[1])).find(node=>node.props.className==='paa-practice-opponent-count').children[0],'—');
 toggle(rows[0]).props.onClick();tree=render();rows=items(tree);
 assert.equal(panel(tree).props['data-open'],true);
 assert.equal(expanded(rows[0]),true);assert.equal(expanded(rows[1]),false);
 assert.equal(select(rows[0]).props['aria-pressed'],true);
 rows[1].props.onClick();tree=render();rows=items(tree);assert.equal(select(rows[1]).props['aria-pressed'],true);
 assert.equal(expanded(rows[0]),false,'selecting a closed opponent also collapses the previous lineup');
 assert.equal(expanded(rows[1]),true,'selecting an opponent opens its lineup');
 assert.equal(toggle(rows[1]),undefined,'selected opponent is connected directly to the detail panel');
 rows[0].props.onClick();tree=render();rows=items(tree);
 assert.equal(panel(tree).props['data-open'],true,'rapid switches keep the panel open');
 rows[1].props.onClick();tree=render();rows=items(tree);
 assert.equal(select(rows[1]).props['aria-pressed'],true,'a newer choice cancels the previous transition');
 rows[0].props.onClick();tree=render();rows=items(tree);
 states[0]=[{id:1,slots:[-1,-1],ex:-1},null,null,null,null,null];tree=render();
 assert(!walk(tree).some(node=>node.props.className==='paa-practice-lineup-toggle'));
 select(items(tree)[0]).props.onClick();tree=render();
 assert.equal(panel(tree).props['data-open'],false);
 assert.equal(select(items(tree)[0]).props['aria-pressed'],true);
 assert.equal(walk(toggle(items(tree)[0])).find(node=>node.props.className==='paa-practice-opponent-count').children[0],'1艘');
 assert.equal(states[0][0].id,1);
 toggle(items(tree)[0]).props.onClick();tree=render();
 assert.equal(panel(tree).props['data-open'],true);
 assert.equal(states[0][0].id,1,'reopening the same opponent preserves the draft');
 const card=walk(tree).find(node=>node.props.className==='paa-practice-block paa-practice-opponent-section');
 assert.equal(card.props.onClick,undefined,'opponent background has no cancellation handler');
 const clear=walk(tree).find(node=>node.props['aria-label']==='取消选择演习对手');
 assert.equal(clear.props.disabled,false);clear.props.onClick();tree=render();rows=items(tree);
 assert(rows.every(row=>select(row).props['aria-pressed']===false),'all opponents remain unselected');
 assert.equal(walk(tree).find(node=>node.props['aria-label']==='取消选择演习对手').props.disabled,true);
 assert.equal(panel(tree).props['aria-hidden'],true);assert.equal(states[0][0].id,1,'clearing selection preserves the fleet draft');
 assert(walk(panel(tree)).some(node=>node.props['aria-label']==='对手编成'),'closing animation retains the previous lineup');
 assert.equal(walk(tree).find(node=>node.props.className==='paa-wb-complete').props.disabled,true,'clearing the opponent disables completion');
 rows[1].props.onClick();tree=render();rows=items(tree);
 assert.equal(expanded(rows[1]),true);assert.deepEqual(states[0],Array(6).fill(null),'selecting a new opponent clears the old draft');
 i=0;r=0;const busy=Page({kind:'practice',automaticOperations:false,busy:true});const busyRows=items(busy);busyRows[0].props.onClick();tree=render();rows=items(tree);
 assert.equal(select(rows[1]).props['aria-pressed'],true,'disabled cards do not change selection');
});

test('practice training list shows unavailable ships and allows removing stale selections',()=>{
 const store=fixture(),states=[];let i=0;
 store.practiceState={known:true,opponents:[],revision:1};store.questState={known:true,tasks:[]};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
   useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const renderTraining=require('../helpers/training_picker_react')(React);
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const render=()=>{i=0;return renderTraining(()=>Page({kind:'practice'}));};
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const option=(tree,id)=>walk(tree).find(n=>n.props.className==='paa-practice-training-option'&&n.props.key===id);
 const checkbox=row=>walk(row).find(n=>n.type==='input');
 const text=node=>walk(node).flatMap(n=>n.children||[]).filter(x=>typeof x==='string').join(' ');
 let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-training-trigger').props.onClick();tree=render();
 checkbox(option(tree,1)).props.onChange();
 store.info.fleets[2].api_ship=[1,2];store.info.fleets[2].api_mission=[1,38];store.info.repairs=[{api_ship_id:3}];store.info.ships[4].api_situation=2;
 tree=render();assert.match(text(option(tree,1)),/远征中/);assert.equal(checkbox(option(tree,1)).props.disabled,false);
 assert.match(text(option(tree,2)),/远征中/);assert.equal(checkbox(option(tree,2)).props.disabled,true);
 for(const id of [3,4]){assert.match(text(option(tree,id)),/修理中/);assert.equal(checkbox(option(tree,id)).props.disabled,true);}
 checkbox(option(tree,2)).props.onChange();tree=render();assert.equal(checkbox(option(tree,2)).props.checked,false);
 checkbox(option(tree,1)).props.onChange();tree=render();assert.equal(checkbox(option(tree,1)).props.checked,false);assert.equal(checkbox(option(tree,1)).props.disabled,true);
 store.info.fleets[2].api_mission=[0,0];store.info.repairs=[];store.info.ships[4].api_situation=0;tree=render();
 for(const id of [1,2,3,4])assert.equal(checkbox(option(tree,id)).props.disabled,false);
});

test('practice training targets can be searched and selected without altering the draft',async()=>{
 const store=fixture(),states=[],requests=[];let i=0;
 store.practiceState={known:true,opponents:[
   {id:10,index:1,name:'甲',level:100,ships:[{masterId:1,level:55}]},
   {id:20,index:2,name:'乙',level:90,ships:[{masterId:1,level:50}]}
 ],revision:1};store.questState={known:true,tasks:[]};
 store.const.$ships[1].api_aftershipid='2';store.const.$ships[1].api_afterlv=60;
 store.const.$ships[2].api_aftershipid='0';
 store.const.$ships[3].api_aftershipid='4';store.const.$ships[3].api_afterlv=40;
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
   useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const ship=W.entry(store,1),service={preview:()=>({}),createSnapshot:()=>({snapshotId:'test'}),recommendPracticeFleet:async args=>{requests.push(args);return {scheme:{ships:[ship]},enemyKnown:true};}};
  const renderTraining=require('../helpers/training_picker_react')(React);
 const forecast=require('../../src/domain/combat/practice_forecast'),originalRecommend=forecast.recommendFormation;
 forecast.recommendFormation=(s,scheme,enemy)=>enemy.known?'lineAbreast':null;
 try{
   const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>service});
   const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
   const render=()=>{i=0;return renderTraining(()=>Page({kind:'practice',automaticOperations:false}));};
   const trigger=tree=>walk(tree).find(n=>n.props.className==='paa-practice-training-trigger');
   const option=(tree,id)=>walk(tree).find(n=>n.type==='label'&&n.props.key===id);
   const opponents=tree=>walk(tree).filter(n=>n.type==='button'&&n.props.className==='paa-practice-opponent-select');
   let tree=render();
   opponents(tree)[0].props.onClick();tree=render();
   assert(!walk(tree).some(n=>['演习目标','演习阵形','舰队规模'].includes(n.props['aria-label'])));
   states[0]=[{...ship,pin:true},null,null,null,null,null];
   trigger(tree).props.onClick();tree=render();
   walk(tree).find(n=>n.type==='input'&&n.props['aria-label']==='已锁定').props.onChange({target:{checked:false}});tree=render();
   const text=node=>walk(node).flatMap(n=>n.children||[]).filter(x=>typeof x==='string').join(' ');
   assert.match(text(option(tree,1)),/下一改造 Lv\.60/);assert.doesNotMatch(text(option(tree,1)),/已达/);
   assert.match(text(option(tree,2)),/无后续改造/);assert.match(text(option(tree,3)),/下一改造 Lv\.40（已达）/);assert.match(text(option(tree,4)),/改造等级待确认/);
   store.info.ships[1].api_exp=[122500,5000,0];
   store.const.$ships[8].api_aftershipid='9';store.const.$ships[8].api_afterlv=55;store.info.ships[8].api_exp=[123000,4500,10];
   walk(tree).find(n=>n.type?.name==='Dropdown'&&n.props['aria-label']==='排序方式').props.onChange('remodel-exp');tree=render();
   assert.deepEqual(walk(tree).filter(n=>n.props.className==='paa-practice-training-option').slice(0,2).map(n=>n.props.key),[8,1]);
   assert.match(text(option(tree,1)),/还需 59,000 经验/);
   walk(tree).find(n=>n.type?.name==='Dropdown'&&n.props['aria-label']==='排序方式').props.onChange('remodel-exp-desc');tree=render();
   assert.deepEqual(walk(tree).filter(n=>n.props.className==='paa-practice-training-option').slice(0,2).map(n=>n.props.key),[1,8]);
   assert.match(text(option(tree,8)),/还需 26,500 经验/);
   store.const.$ships[1].api_sort_id=1026;store.const.$ships[8].api_sort_id=1016;
   walk(tree).find(n=>n.type?.name==='Dropdown'&&n.props['aria-label']==='排序方式').props.onChange('name');tree=render();
   assert.deepEqual(walk(tree).filter(n=>n.props.className==='paa-practice-training-option').slice(0,2).map(n=>n.props.key),[8,1]);
   walk(tree).find(n=>n.type?.name==='Dropdown'&&n.props['aria-label']==='排序方式').props.onChange('level-asc');tree=render();
   walk(option(tree,2)).find(n=>n.type==='input').props.onChange();tree=render();
   assert.equal(walk(option(tree,2)).find(n=>n.type==='input').props.checked,true);
   assert.match(text(trigger(tree)),/测试舰2/);assert.equal(states[0][0].id,ship.id);assert.equal(requests.length,0);
   states[0][1]={...W.entry(store,8),keep:{0:true}};tree=render();
   for(const id of [3,4,5]){walk(option(tree,id)).find(n=>n.type==='input').props.onChange();tree=render();}
   assert.notEqual(walk(option(tree,7)).find(n=>n.type==='input').props.disabled,true,'固定舰和目标数不限制培养名单');
   assert.notEqual(walk(option(tree,1)).find(n=>n.type==='input').props.disabled,true,'已固定舰可同时设为练级目标');
   assert.notEqual(walk(option(tree,8)).find(n=>n.type==='input').props.disabled,true,'手动固定装备的舰可同时设为练级目标');
   walk(option(tree,1)).find(n=>n.type==='input').props.onChange();tree=render();
   walk(option(tree,8)).find(n=>n.type==='input').props.onChange();tree=render();
   assert.equal(walk(trigger(tree)).filter(n=>n.props.className==='paa-practice-training-portrait').length,6);
   assert.match(trigger(tree).props['aria-label'],/测试舰1/);
   for(const id of [6,7]){walk(option(tree,id)).find(n=>n.type==='input').props.onChange();tree=render();}
   assert.equal(walk(trigger(tree)).filter(n=>n.props.className==='paa-practice-training-portrait').length,6);
   assert.equal(walk(trigger(tree)).find(n=>n.props.className==='paa-practice-training-more').children[0],'+2');
   for(const id of [1,2,3,4,5,6,7,8]){walk(option(tree,id)).find(n=>n.type==='input').props.onChange();tree=render();}
   assert(walk(tree).some(n=>n.props.className==='paa-practice-training-panel'),'取消选择后面板保持打开');
   assert.match(trigger(tree).props['aria-label'],/无特别指定/);assert.equal(states[0][0].id,ship.id);
   for(const id of [2,3,4,5]){walk(option(tree,id)).find(n=>n.type==='input').props.onChange();tree=render();}
   for(const id of [3,4,5]){walk(option(tree,id)).find(n=>n.type==='input').props.onChange();tree=render();}
   states[0][1]=null;tree=render();
   const search=walk(tree).find(n=>n.props['aria-label']==='搜索舰娘');search.props.onChange({target:{value:'测试舰3'}});tree=render();
   assert(option(tree,3));assert(!option(tree,2));
   await walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();
   tree=render();assert.deepEqual(requests[0].trainingShipIds,[2]);
   assert.equal(requests[0].capacity,6);assert.equal(requests[0].slots[0].id,1);
   opponents(tree)[0].props.onClick();tree=render();
   await walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();tree=render();
   assert.equal(states[17],'lineAbreast');assert.equal(requests.at(-1).includeForecast,true);
   opponents(tree)[0].props.onClick();tree=render();assert.equal(states[0][0].id,1,'重复选择当前对手保留草稿');
   opponents(tree)[1].props.onClick();tree=render();assert.equal(states[17],'auto');
   assert.deepEqual(states[0],Array(6).fill(null),'切换对手清空舰队草稿');
   assert.match(text(trigger(tree)),/测试舰2/,'切换对手保留练级目标');
   const clearTraining=walk(tree).find(n=>n.props.className==='paa-practice-training-clear');
   assert.equal(clearTraining.props.disabled,false);let stopped=false;
   clearTraining.props.onClick({stopPropagation(){stopped=true;}});tree=render();
   assert(stopped);assert.match(trigger(tree).props['aria-label'],/无特别指定/);
   assert.equal(walk(tree).find(n=>n.props.className==='paa-practice-training-clear').props.disabled,true);
 }finally{forecast.recommendFormation=originalRecommend;}
});

test('training picker supports hover on blank areas and filters and sorts without changing selections',()=>{
 const store=fixture(),states=[];let i=0;store.practiceState={known:true,opponents:[],revision:1};store.questState={known:true,tasks:[]};
 store.info.ships={1:store.info.ships[1],2:store.info.ships[2]};store.info.ships[1].api_lv=1;store.info.ships[2].api_lv=90;store.info.fleets[0].api_ship=[1,2,-1,-1,-1,-1];
 store.const.$ships[1].api_stype=1;
 Object.assign(store.const.$ships[2],{api_name:'翔鶴',api_yomi:'しょうかく'});store.info.ships[1].api_locked=1;store.info.ships[2].api_locked=0;
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
   useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const renderTraining=require('../helpers/training_picker_react')(React);
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=()=>{i=0;return renderTraining(()=>Page({kind:'practice',automaticOperations:false}));};
 let tree=render(),anchor=walk(tree).find(n=>n.props.className==='paa-practice-training');
 assert.equal(typeof anchor.props.onPointerMove,'function');assert.equal(typeof anchor.props.onPointerLeave,'function');
 walk(tree).find(n=>n.props.className==='paa-practice-training-trigger').props.onClick();tree=render();
 const options=()=>walk(tree).filter(n=>n.type==='label'&&n.props.className==='paa-practice-training-option');
 const filter=(label,checked)=>{walk(tree).find(n=>n.type==='input'&&n.props['aria-label']===label).props.onChange({target:{checked}});tree=render();};
 assert.equal(walk(tree).find(n=>n.type==='input'&&n.props['aria-label']==='已锁定').props.checked,true);
 assert.deepEqual(options().map(n=>n.props.key),[1]);
 filter('已锁定',false);walk(options()[1]).find(n=>n.type==='input').props.onChange();tree=render();
 filter('已锁定',true);assert.deepEqual(options().map(n=>n.props.key),[1]);
 assert(walk(tree).some(n=>n.props.className==='paa-practice-training-portrait'),'a filtered-out training target remains selected');
 filter('已锁定',false);assert.deepEqual(options().map(n=>n.props.key),[1,2]);
 assert.equal(walk(options()[1]).find(n=>n.type==='input').props.checked,true);walk(options()[1]).find(n=>n.type==='input').props.onChange();tree=render();
 assert(options().every(option=>walk(option).every(n=>!n.props['data-tooltip']&&!n.props.title)));
 assert.deepEqual(options().map(n=>n.props.key),[1,2],'default sort is level ascending');
 assert(!walk(tree).some(n=>n.props['aria-label']==='舰队筛选'),'only ship type is a primary filter');
 assert(options().every(option=>walk(option).some(n=>n.props.className==='paa-wb-portrait')),'list displays ship portraits');
 assert.deepEqual(options().map(option=>walk(option).find(n=>n.props.className==='paa-practice-training-lock')?.props['aria-label']),['已锁定',undefined]);
 filter('已锁定',true);
 assert.deepEqual(options().map(n=>n.props.key),[1]);
 filter('已锁定',false);
 let types=walk(tree).find(n=>n.props['aria-label']==='舰种筛选');walk(types).find(n=>n.type==='button'&&n.children.includes('驱逐')).props.onClick();tree=render();
 assert.deepEqual(options().map(n=>n.props.key),[2]);
 types=walk(tree).find(n=>n.props['aria-label']==='舰种筛选');walk(types).find(n=>n.type==='button'&&n.children.includes('海防')).props.onClick();tree=render();
 assert.deepEqual(options().map(n=>n.props.key),[1]);
 walk(tree).find(n=>n.props['aria-label']==='排序方式').props.onChange('level-desc');tree=render();
 types=walk(tree).find(n=>n.props['aria-label']==='舰种筛选');walk(types).find(n=>n.type==='button'&&n.children.includes('全部')).props.onClick();tree=render();
 assert.deepEqual(options().map(n=>n.props.key),[2,1],'manual sorting remains available');
 for(const value of ['翔鹤','翔鶴','xh','xianghe','shokaku']){
   walk(tree).find(n=>n.props['aria-label']==='搜索舰娘').props.onChange({target:{value}});tree=render();
   assert.deepEqual(options().map(n=>n.props.key),[2],value);
 }
 assert(options().every(n=>walk(n).some(x=>x.type==='input'&&x.props.type==='checkbox')));
 assert.match(walk(tree).find(n=>n.props.className==='paa-practice-training-trigger').props['aria-label'],/无特别指定/);
 walk(options()[0]).find(n=>n.type==='input').props.onChange();tree=render();
 let stopped=false;walk(tree).find(n=>n.props['aria-label']==='移除翔鶴').props.onClick({stopPropagation(){stopped=true;}});tree=render();
 assert(stopped);assert.match(walk(tree).find(n=>n.props.className==='paa-practice-training-trigger').props['aria-label'],/无特别指定/);
 assert(walk(tree).some(n=>n.props.className==='paa-practice-training-panel'),'removing a portrait does not toggle the picker');
});

test('practice replacement picker sorts by experience remaining for remodeling',()=>{
 const store=fixture(),states=[];let i=0;store.practiceState={known:true,opponents:[],revision:1};store.questState={known:true,tasks:[]};
 store.info.ships={1:store.info.ships[1],2:store.info.ships[2],3:store.info.ships[3]};
 for(const id of [1,2]){store.info.ships[id].api_lv=10;store.const.$ships[id].api_aftershipid='9';store.const.$ships[id].api_afterlv=20;}
 store.info.ships[1].api_exp=[4600,900,0];store.info.ships[2].api_exp=[5300,200,0];store.const.$ships[3].api_aftershipid='0';
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
  useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=n=>n&&typeof n==='object'?[n,...(n.children||[]).flatMap(walk)]:[],render=()=>{i=0;return Page({kind:'practice'});};
 let tree=render();walk(tree).find(n=>n.props.className==='paa-wb-empty').props.onClick();tree=render();
 walk(tree).find(n=>n.props['data-sort']==='remodel-exp').props.onClick();tree=render();
 const list=walk(tree).find(n=>typeof n.type==='function'&&n.type.name==='ShipPickerList');
 assert.deepEqual(list.props.rows.map(row=>row.id),[2,1,3]);
 assert.equal(list.props.rows[0].remodelExperience.remaining,13700);
 walk(tree).find(n=>n.props['data-sort']==='remodel-exp').props.onClick();tree=render();
 const descending=walk(tree).find(n=>typeof n.type==='function'&&n.type.name==='ShipPickerList');
 assert.deepEqual(descending.props.rows.map(row=>row.id),[1,2,3]);
 assert.equal(states[0].filter(Boolean).length,0,'sorting does not change the draft');
});

test('training portrait tooltips describe remodel progress and localize it',()=>{
 const store=fixture(),states=[];let i=0;store.practiceState={known:true,opponents:[],revision:1};store.questState={known:true,tasks:[]};
 Object.assign(store.info.ships[1],{api_lv:10,api_exp:[4600,0,0]});Object.assign(store.const.$ships[1],{api_aftershipid:'2',api_afterlv:20});
 Object.assign(store.info.ships[2],{api_lv:30,api_exp:[0,0,0]});Object.assign(store.const.$ships[2],{api_aftershipid:'3',api_afterlv:20});
 Object.assign(store.const.$ships[3],{api_aftershipid:'0'});states[18]=[1,2,3];
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
   useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=()=>{i=0;return walk(Page({kind:'practice'})).filter(n=>n.props.className==='paa-practice-training-portrait')};
 const locale=require('../../src/shared/i18n');
 try{
  locale.setLocale('zh-CN');let portraits=render();
  assert.match(portraits[0].props['data-tooltip'],/Lv\.10\n下一改造 Lv\.20\n还需 14,400 经验/);
  assert.match(portraits[1].props['data-tooltip'],/下一改造 Lv\.20（已达）\n还需 0 经验/);
  assert.match(portraits[2].props['data-tooltip'],/无后续改造/);
  assert(portraits[0].props['data-tooltip']);assert.equal(portraits[0].props['data-tooltip-anchor-self'],true);
  store.info.ships[1].api_exp=[];portraits=render();assert.match(portraits[0].props['data-tooltip'],/经验待确认/);
  locale.setLocale('ja-JP');portraits=render();assert.match(portraits[0].props['data-tooltip'],/次の改装 Lv\.20/);assert.match(portraits[0].props['data-tooltip'],/経験値は要確認/);
  locale.setLocale('zh-TW');portraits=render();assert.match(portraits[0].props['data-tooltip'],/經驗待確認/);
 }finally{locale.setLocale('zh-CN');}
});

test('training hint and title open on hover and returning to the title keeps the picker open',t=>{
 t.mock.timers.enable({apis:['setTimeout']});const store=fixture(),states=[],refs=[];let i=0,j=0;
 store.practiceState={known:true,opponents:[],revision:1};store.questState={known:true,tasks:[]};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(value){const at=j++;return refs[at]||(refs[at]={current:value});},
  useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=n=>n&&typeof n==='object'?[n,...(n.children||[]).flatMap(walk)]:[],render=()=>{i=0;j=0;return Page({kind:'practice'});};
 const find=(tree,cls)=>walk(tree).find(n=>n.props.className===cls),hint={classList:{contains:()=>false},closest:selector=>selector.includes('.paa-practice-training-empty-hint')?hint:null};
 const control={classList:{contains:()=>false},closest:()=>null},mouse=target=>({pointerType:'mouse',target});let tree=render();
 assert(find(tree,'paa-practice-training-empty-hint'));
 let anchor=find(tree,'paa-practice-training');anchor.props.onPointerEnter(mouse(hint));t.mock.timers.tick(300);
 anchor.props.onPointerMove(mouse(control));t.mock.timers.tick(500);tree=render();
 assert(!find(tree,'paa-practice-training-panel'),'moving to a control cancels the pending opening');
 anchor=find(tree,'paa-practice-training');anchor.props.onPointerMove(mouse(hint));t.mock.timers.tick(300);anchor.props.onPointerLeave(mouse(hint));t.mock.timers.tick(500);tree=render();
 assert(!find(tree,'paa-practice-training-panel'),'leaving the card cancels the pending opening');
 find(tree,'paa-practice-training').props.onPointerMove({pointerType:'touch',target:hint});t.mock.timers.tick(500);tree=render();
 assert(!find(tree,'paa-practice-training-panel'),'touch does not open the picker by hovering');
 find(tree,'paa-practice-training').props.onPointerMove(mouse(hint));t.mock.timers.tick(499);tree=render();assert(!find(tree,'paa-practice-training-panel'));
 t.mock.timers.tick(1);tree=render();assert(find(tree,'paa-practice-training-panel'),'the empty hint opens after the hover delay');
 const title={closest:selector=>selector.split(',').includes('.paa-practice-training-title')?title:null};
 anchor=find(tree,'paa-practice-training');anchor.props.onPointerLeave(mouse(hint));t.mock.timers.tick(200);
 anchor.props.onPointerMove(mouse(title));t.mock.timers.tick(600);tree=render();
 assert(find(tree,'paa-practice-training-panel'),'returning to the title cancels a pending close');
 find(tree,'paa-practice-training').props.onPointerMove(mouse(control));t.mock.timers.tick(500);tree=render();
 assert(!find(tree,'paa-practice-training-panel'),'hovering an independent control still dismisses the hover panel');
 find(tree,'paa-practice-training').props.onPointerMove(mouse(title));t.mock.timers.tick(499);tree=render();
 assert(!find(tree,'paa-practice-training-panel'));t.mock.timers.tick(1);tree=render();
 assert(find(tree,'paa-practice-training-panel'),'the title and its descendants open the picker after the same delay');
});

test('training picker opens from blank space but not portraits and resets its bounded window',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const store=fixture(),states=[];let i=0;store.practiceState={known:true,opponents:[],revision:1};store.questState={known:true,tasks:[]};
 const template=store.info.ships[1];store.info.ships={};for(let id=1;id<=100;id++)store.info.ships[id]={...template,api_id:id,api_lv:id,api_locked:id%2};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
   useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const renderTraining=require('../helpers/training_picker_react')(React);
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=n=>n&&typeof n==='object'?[n,...(n.children||[]).flatMap(walk)]:[],render=()=>{i=0;return renderTraining(()=>Page({kind:'practice'}));};
 let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-training-trigger').props.onClick();tree=render();
 walk(tree).find(n=>n.type==='input'&&n.props['aria-label']==='已锁定').props.onChange({target:{checked:false}});tree=render();
 let list=walk(tree).find(n=>n.props.className==='paa-practice-training-list'),options=()=>walk(tree).filter(n=>n.props.className==='paa-practice-training-option');
 assert.equal(options().length,16);assert.equal(options()[0].props['data-index'],0);
 assert.equal(walk(tree).find(n=>n.props.className==='paa-practice-training-window').props.style.height,5300);
 list.props.onScroll({currentTarget:{scrollTop:53*90}});tree=render();
 assert(options().length<=16);assert(options().some(n=>n.props['data-index']===90));
 walk(tree).find(n=>n.props.className==='paa-practice-training-trigger').props.onClick();tree=render();
 assert(!walk(tree).some(n=>n.props.className==='paa-practice-training-list'));
 walk(tree).find(n=>n.props.className==='paa-practice-training-trigger').props.onClick();tree=render();
 assert.equal(options()[0].props['data-index'],0,'a remounted list starts at scrollTop 0 and must render its first rows');
 list=walk(tree).find(n=>n.props.className==='paa-practice-training-list');
 list.props.onScroll({currentTarget:{scrollTop:53*70}});tree=render();
 walk(tree).find(n=>n.props.className==='paa-practice-training-trigger').props.onClick();tree=render();
 const anchor=walk(tree).find(n=>n.props.className==='paa-practice-training');
 const target=blank=>({classList:{contains:name=>blank&&name==='paa-practice-training-portraits'},closest:()=>null});
 anchor.props.onPointerMove({pointerType:'mouse',target:target(true)});t.mock.timers.tick(300);
 anchor.props.onPointerMove({pointerType:'mouse',target:target(false)});t.mock.timers.tick(600);tree=render();
 assert(!walk(tree).some(n=>n.props.className==='paa-practice-training-list'),'a portrait cancels pending hover opening');
 walk(tree).find(n=>n.props.className==='paa-practice-training').props.onPointerMove({pointerType:'mouse',target:target(true)});
 t.mock.timers.tick(500);tree=render();
 assert.equal(options()[0].props['data-index'],0,'hover opening resets the virtual window before rendering');
 assert.equal(options().length,16);
 list=walk(tree).find(n=>n.props.className==='paa-practice-training-list');list.props.onScroll({currentTarget:{scrollTop:0}});tree=render();
 walk(tree).find(n=>n.type==='input'&&n.props['aria-label']==='已锁定').props.onChange({target:{checked:true}});tree=render();
 assert.equal(walk(tree).find(n=>n.props.className==='paa-practice-training-window').props.style.height,2650);
 assert(options().every(n=>n.props.key%2===1));
});

test('training picker waits for label focus before dismissing on blur',t=>{
 t.mock.timers.enable({apis:['setTimeout']});const store=fixture(),states=[];let i=0;store.practiceState={known:true,opponents:[],revision:1};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
  useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=()=>{i=0;return Page({kind:'practice',automaticOperations:false});};
 let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-training-trigger').props.onClick();tree=render();
 const anchor=walk(tree).find(n=>n.props.className==='paa-practice-training'), checkbox={},outside={},doc={activeElement:outside};
 const element={isConnected:true,ownerDocument:doc,contains:x=>x===checkbox};
 anchor.props.onBlur({currentTarget:element,relatedTarget:null});doc.activeElement=checkbox;t.mock.timers.tick(0);tree=render();
 assert(walk(tree).some(n=>n.props.className==='paa-practice-training-panel'),'label click keeps panel open');
 anchor.props.onBlur({currentTarget:element,relatedTarget:null});doc.activeElement=outside;t.mock.timers.tick(0);tree=render();
 assert(!walk(tree).some(n=>n.props.className==='paa-practice-training-panel'),'focus leaving closes panel');
});

test('practice hot reload recognizes every draft state before the first ref',()=>{
 const React={createElement:()=>{},useEffect:()=>{},useRef:()=>{},useState:()=>{}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>({}),getController:()=>({})});
 const source=String(Page),leading=source.split('React.useRef')[0];
 const names=text=>[...text.matchAll(/\[\s*(\w+)\s*,\s*\w+\s*\]\s*=\s*React\.useState\(/g)].map(match=>match[1]);
 assert.deepEqual(names(leading),names(source),'all state hooks must precede the first ref');
 for(const name of ['slots','fleet','selectedQuests','completedQuests','opponentId','questsOpen','practiceFormation','trainingShipIds','openOpponents'])
  assert(names(leading).includes(name),`${name} must be available to hot reload`);
});

test('practice restores quest selections through dispatch without replaying historical claims',t=>{
 const store=fixture(),task=id=>({api_no:id,api_category:3,api_state:2,api_title:id===368?'「十六駆」演習！':'春です！「春雨」、演習しますっ！'});
 const evidence=(seq,events)=>({accountKey:'account',sessionId:'session',seq,events});
 store.questState={known:true,complete:true,tasks:[task(371)],claimEvents:evidence(1,[{seq:1,taskId:368}])};
 const page=forecastPage(t,store),section=()=>page.walk(page.render()).find(n=>n.type?.name==='QuestSection');
 section();
 // Same dispatch used by hot reload, without invoking the page's selection handler.
 page.dispatches[23](['P368']);
 assert.deepEqual(section().props.selectedQuests,['P368']);
 section().props.onToggleQuest('P371');
 assert.deepEqual(section().props.selectedQuests,['P368','P371'],'a later selection preserves the restored one');
 store.questState={...store.questState,claimEvents:evidence(2,[{seq:1,taskId:368},{seq:2,taskId:368}])};
 section();assert.deepEqual(section().props.selectedQuests,['P371'],'a subsequent fresh claim clears the restored task');
});

test('practice claim events remove only selections made before the claim',t=>{
 const store=fixture(),task=(id,state=2)=>({api_no:id,api_category:3,api_state:state,api_title:id===368?'「十六駆」演習！':'春です！「春雨」、演習しますっ！'});
 const evidence=(seq,events=[])=>({accountKey:'account',sessionId:'session',seq,events});
 store.questState={known:true,complete:true,tasks:[task(368),task(371)],claimEvents:evidence(0)};
 const page=forecastPage(t,store),section=()=>page.walk(page.render()).find(n=>n.type?.name==='QuestSection');
 const selected=()=>section().props.selectedQuests;
 section().props.onToggleQuest('P368');section().props.onToggleQuest('P371');
 assert.deepEqual(selected(),['P368','P371']);
 store.questState={...store.questState,tasks:[task(368,3),task(371)],claimEvents:evidence(0)};
 assert.deepEqual(selected(),['P368','P371'],'completion without a claim retains both');
 store.questState={...store.questState,tasks:[task(371)],claimEvents:evidence(1,[{seq:1,taskId:368}])};
 section();assert.deepEqual(selected(),['P371'],'the newly claimed selection is removed');
 store.questState={...store.questState,tasks:[task(368),task(371)]};section();
 section().props.onToggleQuest('P368');assert.deepEqual(selected(),['P368','P371'],'the old event cannot erase a reselection');
 section();assert.deepEqual(selected(),['P368','P371']);
 store.questState={...store.questState,tasks:[task(371)],claimEvents:evidence(2,[{seq:1,taskId:368},{seq:2,taskId:368}])};
 section();assert.deepEqual(selected(),['P371'],'a later claim removes the reselected task');
});

test('practice keeps a selection made after an earlier claim and after completion',t=>{
 const store=fixture(),event={seq:1,taskId:368};
 store.questState={known:true,complete:true,tasks:[{api_no:368,api_category:3,api_state:2,api_title:'「十六駆」演習！'}],
  claimEvents:{accountKey:'account',sessionId:'session',seq:1,events:[event]}};
 const page=forecastPage(t,store),section=()=>page.walk(page.render()).find(n=>n.type?.name==='QuestSection');
 section().props.onToggleQuest('P368');assert.deepEqual(section().props.selectedQuests,['P368']);
 store.questState={...store.questState,tasks:[{...store.questState.tasks[0],api_state:3}]};
 section();assert.deepEqual(section().props.selectedQuests,['P368']);
});

for(const pause of ['hidden','busy'])test(`practice processes claims after ${pause} resumes`,t=>{
 const store=fixture(),evidence=(seq,events=[])=>({accountKey:'account',sessionId:'session',seq,events});
 const task={api_no:368,api_category:3,api_state:2,api_title:'「十六駆」演習！'};
 store.questState={known:true,complete:true,tasks:[task],claimEvents:evidence(0)};
 const page=forecastPage(t,store),section=props=>page.walk(page.render(props)).find(n=>n.type?.name==='QuestSection');
 section().props.onToggleQuest('P368');assert.deepEqual(section().props.selectedQuests,['P368']);
 page.render({[pause]:true});
 store.questState={...store.questState,tasks:[],claimEvents:evidence(1,[{seq:1,taskId:368}])};
 page.render();page.render({[pause]:false});
 assert.deepEqual(section().props.selectedQuests,[],'a claim missed during the pause is processed after resuming');
 store.questState={...store.questState,tasks:[task]};section();
 section().props.onToggleQuest('P368');assert.deepEqual(section().props.selectedQuests,['P368'],'resume does not replay the event against a new selection');
});

test('practice quest preselection is passed into completion and unavailable task data is rejected',async()=>{
 const store=fixture(),states=[],requests=[];let i=0;store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:10}]}],revision:1};
 store.questState={known:true,complete:false,tasks:[{api_no:368,api_category:3,api_state:2,api_title:'「十六駆」演習！'}]};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},useRef:value=>({current:value}),
  useState(initial){const at=i++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return [states[at],value=>{states[at]=typeof value==='function'?value(states[at]):value;}];}};
 const service={preview:()=>({}),createSnapshot:()=>({snapshotId:'test'}),recommendPracticeFleet:async args=>{requests.push(args);return {scheme:{ships:[W.entry(store,1)]},enemyKnown:true};}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>service});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[],render=()=>{i=0;return Page({kind:'practice',automaticOperations:false});};
 let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
 let section=walk(tree).find(n=>n.type?.name==='QuestSection');section.props.onToggleQuest('P368');tree=render();
 section=walk(tree).find(n=>n.type?.name==='QuestSection');assert.deepEqual(section.props.selectedQuests,['P368']);
 await walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();assert.deepEqual(requests[0].questCodes,['P368']);
 store.questState={known:true,complete:false,tasks:[],claimedTaskIds:[368]};tree=render();
 await walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();
 assert.equal(requests.length,1,'a historical periodic claim is not evidence of a current claim');
 tree=render();assert.deepEqual(walk(tree).find(n=>n.type?.name==='QuestSection').props.selectedQuests,['P368']);
 assert.match(walk(tree).find(n=>n.props.role==='alert').children[0],/任务已变化或尚未同步/);
 walk(tree).find(n=>n.type?.name==='QuestSection').props.onToggleQuest('P368');tree=render();
 await walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();
 assert.equal(requests.length,2);assert.equal(requests[1].questCodes,undefined);
});

test('practice blocks applying a completed quest plan until the selected task is accepted',async()=>{
 const store=fixture(),states=[],refs=[];let i=0,j=0,applied=0;
 store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:10}]}],revision:1};
 store.questState={known:true,complete:true,tasks:[{api_no:368,api_category:3,api_state:1,api_title:'「十六駆」演習！'}]};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(value){const at=j++;return refs[at]||(refs[at]={current:value});},
  useState(value){const at=i++;if(!(at in states))states[at]=typeof value==='function'?value():value;return [states[at],next=>{states[at]=typeof next==='function'?next(states[at]):next;}];}};
 const service={preview:()=>({}),createSnapshot:()=>({snapshotId:'test'}),recommendPracticeFleet:async()=>({scheme:{ships:[W.entry(store,1)]},enemyKnown:true})};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>service});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const render=()=>{i=0;j=0;return Page({kind:'practice',automaticOperations:true,onApply:()=>applied++});};
 let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
 walk(tree).find(n=>n.type?.name==='QuestSection').props.onToggleQuest('P368');tree=render();
 await walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();tree=render();
 const apply=()=>walk(render()).find(n=>n.props.className==='paa-primary paa-wb-apply');
 assert.equal(apply().props.disabled,false);apply().props.onClick({});tree=render();
 assert.equal(applied,0);assert.match(walk(tree).find(n=>n.props.role==='alert').children[0],/还未接取预选任务【「十六駆」演習！】/);
 store.questState.tasks[0].api_state=2;apply().props.onClick({});assert.equal(applied,1);
});

test('practice guards selected quests for manual and imported drafts without completing a recommendation',()=>{
 for(const mode of ['manual','import']){
  const store=fixture(),states=[],refs=[];let i=0,j=0,applied=0;
  store.info.fleets[2].api_ship=[2,3,-1,-1,-1,-1];
  store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:10}]}],revision:1};
  store.questState={known:true,complete:true,tasks:[{api_no:368,api_category:3,api_state:1,api_title:'「十六駆」演習！'}]};
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
   useRef(value){const at=j++;return refs[at]||(refs[at]={current:value});},
   useState(value){const at=i++;if(!(at in states))states[at]=typeof value==='function'?value():value;return [states[at],next=>{states[at]=typeof next==='function'?next(states[at]):next;}];}};
  const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>({preview:()=>({})})});
  const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
  const render=()=>{i=0;j=0;return Page({kind:'practice',automaticOperations:true,onApply:()=>applied++});};
  const section=()=>walk(render()).find(n=>n.type?.name==='QuestSection');
  walk(render()).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();
  section().props.onToggleQuest('P368');
  if(mode==='import')walk(render()).find(n=>n.type?.name==='FleetImportPicker').props.onImport(3);
  else{
   walk(render()).find(n=>n.props.className==='paa-wb-empty').props.onClick();
   const list=walk(render()).find(n=>n.type?.name==='ShipPickerList');
   list.props.onPick(list.props.rows.find(row=>row.id===2));
  }
  assert(states[0].some(slot=>slot?.id===2),mode);
  const apply=()=>walk(render()).find(n=>n.props.className==='paa-primary paa-wb-apply');
  assert.equal(apply().props.disabled,false,mode);apply().props.onClick({});
  assert.equal(applied,0,mode);assert.match(walk(render()).find(n=>n.props.role==='alert').children[0],/还未接取预选任务/);
  store.questState.tasks[0].api_state=2;apply().props.onClick({});assert.equal(applied,1,mode);
  section().props.onToggleQuest('P368');section().props.onToggleQuest('P368');
  store.questState.tasks[0].api_state=1;apply().props.onClick({});assert.equal(applied,1,mode);
  assert.match(walk(render()).find(n=>n.props.role==='alert').children[0],/还未接取预选任务/);
  store.questState={known:true,complete:false,tasks:[]};apply().props.onClick({});assert.equal(applied,1,mode);
  assert.match(walk(render()).find(n=>n.props.role==='alert').children[0],/状态尚未同步/);
  store.questState={known:true,complete:true,tasks:[]};apply().props.onClick({});assert.equal(applied,1,mode);
  assert.match(walk(render()).find(n=>n.props.role==='alert').children[0],/状态尚未同步/);
  store.questState={known:true,complete:false,tasks:[],claimedTaskIds:[368]};apply().props.onClick({});assert.equal(applied,1,mode);
  assert.deepEqual(section().props.selectedQuests,['P368']);assert.match(walk(render()).find(n=>n.props.role==='alert').children[0],/状态尚未同步/);
  store.questState.tasks=[{api_no:368,api_category:3,api_state:2,api_title:'「十六駆」演習！'}];apply().props.onClick({});assert.equal(applied,2,mode);
 }
});

test('a historical periodic claim during practice calculation preserves selection and rejects the stale result',async()=>{
 const store=fixture(),states=[],refs=[];let i=0,j=0,finish,started;
 store.practiceState={known:true,opponents:[{id:10,index:1,name:'对手',ships:[{masterId:1,level:10}]}],revision:1};
 store.questState={known:true,complete:true,tasks:[{api_no:368,api_category:3,api_state:2,api_title:'「十六駆」演習！'}]};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),useEffect:()=>{},
  useRef(value){const at=j++;return refs[at]||(refs[at]={current:value});},
  useState(value){const at=i++;if(!(at in states))states[at]=typeof value==='function'?value():value;
   return [states[at],next=>{states[at]=typeof next==='function'?next(states[at]):next;}];}};
 const ready=new Promise(resolve=>{started=resolve;}),service={preview:()=>({}),createSnapshot:()=>({snapshotId:'test'}),
  recommendPracticeFleet:()=>{started();return new Promise(resolve=>{finish=resolve;});}};
 const Page=require('../../src/ui/practice/practice_page')(React,{getStore:()=>store,getController:()=>service});
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[],render=()=>{i=0;j=0;return Page({kind:'practice'});};
 let tree=render();walk(tree).find(n=>n.props.className==='paa-practice-opponent-select').props.onClick();tree=render();
 walk(tree).find(n=>n.type?.name==='QuestSection').props.onToggleQuest('P368');tree=render();
 const pending=walk(tree).find(n=>n.props.className==='paa-wb-complete').props.onClick();await ready;
 store.questState={known:true,complete:false,tasks:[],claimedTaskIds:[368]};
 finish({scheme:{ships:[W.entry(store,1)]},enemyKnown:true});await pending;tree=render();
 assert.deepEqual(walk(tree).find(n=>n.type?.name==='QuestSection').props.selectedQuests,['P368']);
 assert.match(walk(tree).find(n=>n.props.role==='alert').children[0],/所选任务已变化，请重新选择/);
 assert(states[0].every(ship=>ship===null),'do not apply a plan made for the old task');
});
