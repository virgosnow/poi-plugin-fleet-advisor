'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {pageActivity,usePageActive}=require('../../src/ui/components/page_activity');
const walk=n=>n&&typeof n==='object'?[n,...(n.children||[]).flatMap(walk)]:[];
const find=(n,p)=>walk(n).find(p);
const text=n=>typeof n==='object'?(n?.children||[]).map(text).join(''):String(n??'');

// Retained children keep their props and hook slots. Render only the instance
// whose state changed; context changes can also reach it through a cached tree.
function host(t){
  let current;
  const changed=(prev,deps)=>!prev||deps.some((v,i)=>!Object.is(v,prev.deps[i]));
  const React={
    createContext:initial=>({Provider:{},initial}),useContext:context=>current.active??context.initial,
    createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useState(initial){const owner=current,i=owner.index++,hooks=owner.hooks;
      if(!hooks[i])hooks[i]={value:typeof initial==='function'?initial():initial};
      return [hooks[i].value,next=>{const value=typeof next==='function'?next(hooks[i].value):next;
        if(!Object.is(hooks[i].value,value)){hooks[i].value=value;owner.dirty=true;}}];},
    useRef(initial){const i=current.index++;return current.hooks[i]??={current:initial};},
    useMemo(compute,deps){const i=current.index++;if(changed(current.hooks[i],deps))current.hooks[i]={value:compute(),deps};return current.hooks[i].value;},
    useEffect(fn,deps){const owner=current,i=owner.index++,prev=owner.hooks[i];
      if(changed(prev,deps))owner.pending.push(()=>{prev?.cleanup?.();owner.hooks[i]={deps,cleanup:fn()};});}
  };
  function mount(type,props={},node){
    const owner={hooks:[],active:true,renders:0,render(next=props,active=owner.active){
      current=owner;owner.active=active;props=next;
      for(let turn=0;turn<6;turn++){
        owner.dirty=false;owner.index=0;owner.pending=[];owner.renders++;owner.tree=type(props);
        if(node)owner.tree.props.ref.current=node;
        const dialog=find(owner.tree,n=>n.type==='dialog'&&n.props.className==='paa-quest-progress-editor');
        if(dialog&&owner.dialog)dialog.props.ref.current=owner.dialog;
        for(const fn of owner.pending)fn();
        if(!owner.dirty)return owner.tree;
      }
      assert.fail('render did not settle');
    },flush(){if(owner.dirty)owner.render();return owner.tree;}};
    owner.render();t.after(()=>{for(const hook of owner.hooks)hook?.cleanup?.();});return owner;
  }
  return {React,mount};
}
function timers(t){
  let now=1000;const active=new Set();
  t.mock.method(Date,'now',()=>now);
  t.mock.method(global,'setInterval',fn=>{active.add(fn);return fn;});t.mock.method(global,'clearInterval',fn=>active.delete(fn));
  return {active,tick(time){now=time;for(const fn of [...active])fn();}};
}

function progressEditor(t,kind,save,{code=({normal:'Bd7',manual:'Bd7',expedition:'D39',practice:'P317'})[kind],status=2,values=[]}={}){
  const {React,mount}=host(t),state=fixture(),overview=kind==='manual';
  const q=require('../../data/quests/requirements.json').quests.find(row=>row.code===code);
  state.questState={known:true,tasks:[{api_no:q.ids[0],api_title:q.title,api_state:status,api_category:{B:2,C:3,D:4}[q.category]}]};
  const service={beginQuestProgressEdit(task,view){
    assert.equal(task.code,code);assert.equal(view,state);
    return {counts:new Map(task.goals.map((g,i)=>[task.id+':'+g.key,values[i]??0])),save};
  }};
  const Component=require(overview?'../../src/ui/fleet/overview_quests':'../../src/ui/components/quest_section')(React,{getController:()=>service});
  const props={kind,state,mapId:code==='Bq8'?'7-2':'2-2',missionId:kind==='expedition'?30:undefined,defaultOpen:true,
    onToggleQuest:()=>assert.fail('unexpected preselection'),onNavigateQuest:()=>assert.fail('unexpected jump'),
    listTasks:kind==='practice'?require('../../src/domain/quests/practice_quests').listPracticeQuests:undefined};
  const ui=mount(Component,props),anchor={isConnected:true,closest:()=>null,focus(){this.focused=true;},getBoundingClientRect:()=>({left:10,top:20,width:100,height:60})};
  const input={focus(){this.focused=true;},select(){this.selected=true;}};
  ui.dialog={open:false,showModal(){this.open=true;},close(){this.open=false;},querySelector:()=>input};
  const event={currentTarget:anchor,clientX:35,clientY:51,preventDefault(){},stopPropagation(){}};
  const menu=keyboard=>{
    const card=find(ui.tree,n=>n.type==='article');
    if(keyboard)card.props.onKeyDown({...event,shiftKey:true,key:'F10',target:anchor});else card.props.onContextMenu(event);
    ui.flush();assert(!ui.dialog.open);assert.equal(walk(ui.tree).filter(n=>n.type==='a'&&n.props.role==='menuitem').length,2);
    return find(ui.tree,n=>n.type==='button'&&n.props.role==='menuitem');
  };
  const open=keyboard=>{menu(keyboard).props.onClick();ui.flush();assert(!find(ui.tree,n=>n.props.role==='menu'));assert(ui.dialog.open);};
  const inputs=()=>walk(ui.tree).filter(n=>n.type==='input');
  const submit=async values=>{
    const elements=Object.fromEntries(inputs().map((n,i)=>[n.props.name,{...input,value:values[i]??n.props.defaultValue}]));
    await find(ui.tree,n=>n.type==='form').props.onSubmit({...event,currentTarget:{elements}});ui.flush();return elements;
  };
  return {ui,props,menu,open,submit,inputs,event,anchor,input};
}
for(const kind of ['manual','normal','expedition','practice'])test(kind+' edits progress only through the task menu',async t=>{
  const saved=[],{ui,open,submit,inputs,input,anchor}=progressEditor(t,kind,async changes=>{saved.push([...changes.values()]);return true;});
  const status=find(ui.tree,n=>['paa-quest-goal-progress','paa-overview-goal-status'].includes(n.props.className));
  for(const attr of ['title','data-tooltip','onPointerDown','onPointerUp','onClick','onContextMenu'])assert.equal(status.props[attr],undefined);
  open();assert(input.focused&&input.selected);assert.equal(inputs()[0].props.defaultValue,'0');
  assert.equal(inputs().length,kind==='practice'?5:1,'shared map targets use one field, separate goals use individual fields');
  for(const value of ['','-1','1.5','1e0','999']){await submit([value]);assert(find(ui.tree,n=>n.props.role==='alert'));assert(ui.dialog.open);}
  assert.deepEqual(saved,[]);await submit(['2']);assert.deepEqual(saved,[[2]]);assert(!ui.dialog.open&&anchor.focused);
});
test('Bq8 keeps both 7-2 phases and edits only changed fields in all three languages',async t=>{
  const i18n=require('../../src/shared/i18n');t.after(()=>i18n.setLocale('zh-CN'));
  for(const locale of i18n.SUPPORTED)for(const kind of ['manual','normal']){
    i18n.setLocale(locale);const saves=[];
    const {ui,menu,inputs,submit}=progressEditor(t,kind,async changes=>{saves.push(changes);return true;},{code:'Bq8',values:[3,1,0,2]});
    const item=menu(true);assert.equal(text(item),i18n.t('quest.progressMenu'));item.props.onClick();ui.flush();
    assert.deepEqual(inputs().map(n=>n.props.defaultValue),['3','1','0','2']);
    const labels=walk(ui.tree).filter(n=>n.type==='label').map(text);assert.equal(labels.length,4);
    for(const [i,part] of ['1-5','7-1','7-2 G','7-2 M'].entries())assert(labels[i].includes(part),labels[i]);
    const keys=inputs().map(n=>n.props.name.slice(5));assert.equal(new Set(keys).size,4);
    const fields=await submit(['1','1','4','3']);assert.equal(saves.length,0);assert(fields['goal-'+keys[2]].focused);
    assert(inputs()[2].props['aria-invalid']);assert(!inputs()[0].props['aria-invalid']);
    await submit(['1','1','2','3']);assert.equal(saves.length,1);assert.deepEqual([...saves[0]],[[keys[0],1],[keys[2],2],[keys[3],3]]);
  }
});
test('task menu omits read-only counts; cancel, no changes and hidden pages never write',async t=>{
  const noSave=()=>assert.fail('unexpected save');
  for(const status of [1,3])assert.equal(progressEditor(t,'normal',noSave,{status}).menu(),undefined);
  const {ui,props,open,submit,event}=progressEditor(t,'practice',noSave,{code:'P318'});
  open();assert.equal(walk(ui.tree).filter(n=>n.type==='input').length,1,'equipped inventory stays read-only');
  find(ui.tree,n=>n.type==='dialog').props.onCancel(event);ui.flush();assert(!ui.dialog.open);
  open();await submit(['0']);assert(!ui.dialog.open);
  open();ui.render(props,false);assert(!ui.dialog.open);ui.render(props,true);assert(!ui.dialog.open);
});
test('the progress editor reports stale edits and failed writes in each interface language',async t=>{
  const i18n=require('../../src/shared/i18n');t.after(()=>i18n.setLocale('zh-CN'));
  for(const [locale,title] of [['zh-CN','修改本地进度'],['zh-TW','修改本機進度'],['ja-JP','ローカル進捗を編集']]){
    i18n.setLocale(locale);let attempt=0;
    const {ui,open,submit}=progressEditor(t,'normal',async()=>{if(!attempt++)throw Error('write');return false;});
    open();assert.equal(find(ui.tree,n=>n.type==='dialog').props['aria-label'],title);
    await submit(['2']);assert.equal(text(find(ui.tree,n=>n.props.role==='alert')),i18n.t('quest.progressFailed'));
    await submit(['1']);assert.equal(text(find(ui.tree,n=>n.props.role==='alert')),i18n.t('quest.progressStale'));
    assert(find(ui.tree,n=>n.props.type==='submit').props.disabled);
  }
});

test('page activity reaches only the visible idle subtree without changing page keys',()=>{
  const states=[];let cursor=0;
  const React={createContext:()=>({Provider:{}}),useContext:()=>true,
    createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useState(initial){const i=cursor++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;
      return [states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v;}];},useRef:v=>({current:v}),useEffect(){}};
  const Panel=require('../../src/ui/shell/panel')(React,{getController:()=>({}),getStore:fixture});
  const context=pageActivity(React),providers=tree=>walk(tree).filter(n=>n.type===context.Provider);
  assert.equal(usePageActive({}),true,'older test React implementations do not require context');
  const render=()=>{cursor=0;return Panel();},tree=render(),pages=providers(tree);
  const active=tree=>providers(tree).filter(n=>n.props.value).map(n=>n.children[0].props.kind);
  assert.equal(pages.length,4);assert.deepEqual(active(tree),['manual']);
  find(tree,n=>n.type==='button'&&n.children.includes('常规海域')).props.onClick();const next=render();
  assert.deepEqual(active(next),['normal']);
  const identity=n=>[n.props.key,n.children[0].type,n.children[0].props.key];
  assert.deepEqual(providers(next).map(identity),pages.map(identity));
  states[1]=true;assert.deepEqual(active(render()),[]);
  states[1]=false;find(next,n=>n.props['aria-label']==='设置').props.onClick();assert.deepEqual(active(render()),[]);
});

test('fleet countdown leaves reach arrival without rerendering the page, ship cards or metrics',t=>{
  const {React,mount}=host(t),clock=timers(t),store=fixture(),model=require('../../src/ui/fleet/current_fleet_model');
  const inspect=t.mock.method(model,'inspect'),headings=t.mock.method(model,'fleetHeading');
  store.info.fleets[0]={api_ship:[1,2],api_mission:[1,5,4000]};
  const page=mount(require('../../src/ui/fleet/current_fleet')(React,{getStore:()=>({...store})}));
  const leaves=walk(page.tree).filter(n=>n.type?.name==='FleetClock').map(n=>mount(n.type,n.props));
  const cards=walk(page.tree).filter(n=>n.props['data-ship-id']);
  assert.equal(cards.length,2);assert.equal(leaves.length,2);assert(leaves[1].tree.props['data-tooltip']);
  const before=[page.renders,inspect.mock.callCount(),headings.mock.callCount()];
  for(const [time,label] of [[2000,'00:00:02'],[3000,'00:00:01'],[4000,'等待归航']]){
    clock.tick(time);page.flush();assert.deepEqual(leaves.map(n=>text(n.flush())),[label,label]);
  }
  assert.deepEqual([page.renders,inspect.mock.callCount(),headings.mock.callCount()],before);
  assert(walk(page.tree).filter(n=>n.props['data-ship-id']).every((card,i)=>card===cards[i]));
  assert.equal(clock.active.size,1,'only the data poll remains');
  store.info.fleets=store.info.fleets.map((row,i)=>i?row:{api_ship:[2],api_mission:[0,0]});
  clock.tick(5000);page.flush();assert(!find(page.tree,n=>n.type?.name==='FleetClock'));
  assert.deepEqual(walk(page.tree).filter(n=>n.props['data-ship-id']).map(n=>n.props['data-ship-id']),[2]);
});

test('a repair with no expedition updates its own tooltip and stops at zero without claiming completion',t=>{
  const {React,mount}=host(t),clock=timers(t),store=fixture();
  store.info.fleets[0].api_ship=[1];store.info.repairs=[{api_ship_id:1,api_complete_time:4000}];
  const page=mount(require('../../src/ui/fleet/current_fleet')(React,{getStore:()=>store}));
  const leaf=find(page.tree,n=>n.type?.name==='RepairHealth'),badge=mount(leaf.type,leaf.props);
  assert.equal(badge.tree.props['data-tooltip-live'],true);
  assert.match(badge.tree.props['data-tooltip'],/入渠剩余：00:00:03/);
  clock.tick(2000);assert.match(badge.flush().props['data-tooltip'],/入渠剩余：00:00:02/);
  clock.tick(4000);assert.match(badge.flush().props['data-tooltip'],/入渠剩余：00:00:00/);
  assert.equal(text(badge.tree),'入渠中');assert(!page.dirty);assert.equal(clock.active.size,1);
});

test('resuming the current fleet reads hidden in-place changes immediately while preserving the selection',t=>{
  const {React,mount}=host(t),clock=timers(t),store=fixture();store.info.fleets[1].api_ship=[1];
  const page=mount(require('../../src/ui/fleet/current_fleet')(React,{getStore:()=>store}));
  find(page.tree,n=>n.props['data-source-fleet']===2).props.onClick();page.flush();
  find(page.tree,n=>n.props['aria-controls']==='paa-fleet-stats-1').props.onClick();page.flush();
  page.render({hidden:true});assert.equal(clock.active.size,0);
  store.info.fleets[1].api_ship.push(2);store.info.ships[1].api_fuel=0;store.questState={known:true,tasks:[]};
  page.render({hidden:false});
  assert(find(page.tree,n=>n.props['data-source-fleet']===2).props['aria-pressed']);
  assert(find(page.tree,n=>n.props['aria-controls']==='paa-fleet-stats-1').props['aria-expanded']);
  assert(find(page.tree,n=>n.props['data-ship-id']===2));assert.match(text(page.tree),/补给不足/);
  assert.equal(find(page.tree,n=>n.type?.name==='OverviewQuests').props.questState,store.questState);
});

test('expedition clocks unsubscribe while hidden and refresh on page, pane or document activation',t=>{
  const {React,mount}=host(t),clock=timers(t),Clock=require('../../src/ui/expedition/expedition_clock').createExpeditionClock(React);
  let resize,visibility,shown=true;
  const doc={defaultView:{ResizeObserver:class{constructor(fn){resize=fn;}observe(){}disconnect(){resize=null;}}},
    addEventListener(type,fn){assert.equal(type,'visibilitychange');visibility=fn;},removeEventListener(){visibility=null;}};
  const node={ownerDocument:doc,checkVisibility:()=>shown};
  const props={running:{number:2,end:8000}},leaf=mount(Clock,props,node);
  assert.equal(clock.active.size,1);
  leaf.render(props,false);assert.equal(clock.active.size,0);assert(!resize&&!visibility);
  clock.tick(3000);assert(!leaf.dirty);assert.match(text(leaf.render(props,true)),/00:00:05/);
  shown=false;resize();assert.equal(clock.active.size,0);clock.tick(5000);
  shown=true;resize();assert.match(text(leaf.flush()),/00:00:03/);
  doc.hidden=true;visibility();assert.equal(clock.active.size,0);clock.tick(7000);
  doc.hidden=false;visibility();assert.match(text(leaf.flush()),/00:00:01/);
  clock.tick(8300);assert.equal(text(leaf.flush()),'等待归航');assert.equal(clock.active.size,0);assert(!resize&&!visibility);
  for(const end of [NaN,0,7000]){leaf.render({running:{number:2,end}});assert.equal(clock.active.size,0);}
  leaf.render({running:{number:2,end:12000}});assert.equal(clock.active.size,1);
});

for(const kind of ['manual','normal','expedition','practice'])test(`${kind} task subscribers sleep with retained props and read current progress on resume`,t=>{
  const {React,mount}=host(t),listeners=new Set(),state=fixture();let observed=0,reads=0,lists=0;
  const q=require('../../data/quests/requirements.json').quests.find(row=>row.code==='D39');
  state.questState={known:true,tasks:[{api_no:q.ids[0],api_title:q.title,api_state:2}]};
  const options={subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},getController:()=>({
    getQuestGoalProgressForTasks(tasks){reads++;return new Map(tasks.flatMap(task=>task.goals.map(goal=>[`${task.id}:${goal.key}`,observed])));}})};
  const overview=kind==='manual',Component=require(overview?'../../src/ui/fleet/overview_quests':'../../src/ui/components/quest_section')(React,options);
  const props={kind,state,selectedQuests:['D39'],listTasks:()=>{lists++;return {status:'ready',tasks:[{id:443,code:'D39',state:2,title:q.title,goals:[{label:'目标',key:'g',count:2}]}]};}};
  const ui=mount(Component,props),emit=()=>{for(const fn of listeners)fn({type:'questProgress'});};
  if(overview)find(ui.tree,n=>n.type==='button'&&text(n).startsWith('远征')).props.onClick();
  else{
    assert.equal(listeners.size,0,'a folded list does not display progress');
    find(ui.tree,n=>n.type==='details').props.onToggle({currentTarget:{open:true}});ui.flush();
    assert.equal(find(ui.tree,n=>n.type==='input'&&n.props.type==='checkbox'),undefined,'related tasks no longer filter by active status');
  }
  ui.flush();assert.equal(listeners.size,1);observed=1;emit();assert(ui.dirty);assert.match(text(ui.flush()),/1 \/ 2/);
  const before=[reads,lists],visible=ui.tree;
  assert.equal(ui.render(props,false),visible);assert.equal(listeners.size,0);
  observed=2;emit();assert(!ui.dirty);ui.render(props,false);assert.deepEqual([reads,lists],before);
  assert.match(text(ui.render(props,true)),/2 \/ 2/);assert.equal(listeners.size,1);assert.equal(reads,before[0]+1);
  if(overview)assert(find(ui.tree,n=>n.type==='button'&&text(n).startsWith('远征')).props['aria-pressed']);
  else{assert(find(ui.tree,n=>n.type==='details').props.open);assert.equal(lists,before[1]+1);}
  ui.render({...props,paused:true});assert.equal(listeners.size,0);assert.equal(reads,before[0]+1);
});
