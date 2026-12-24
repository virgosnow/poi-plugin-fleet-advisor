'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {Controller}=require('../../src/application/controller');
const catalog=require('../../data/quests/requirements.json').quests;

// Persistent hooks and post-render effects exercise the actual workbench lifecycle,
// including its polling subscription, instead of calling a selection helper directly.
function workbench(t,kind,quest,{observed=false}={}){
 t.mock.timers.enable({apis:['setTimeout','setInterval']});
 const store=fixture(),states=[],dispatches=[],refs=[],effects=[];let si=0,ri=0,ei=0,queued=[],props={};
 const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
  useState(initial){const i=si++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;
   if(!dispatches[i])dispatches[i]=value=>{states[i]=typeof value==='function'?value(states[i]):value;};
   return [states[i],dispatches[i]];},
  useRef(initial){const i=ri++;return refs[i]||(refs[i]={current:initial});},
  useEffect(fn,deps){const i=ei++,old=effects[i];if(!old||!deps||!old.deps||deps.some((value,j)=>!Object.is(value,old.deps[j])))
   queued.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};
 React.useLayoutEffect=React.useEffect;
 const controller=new Controller({getStore:()=>store});
 const service={preview:(...args)=>controller.preview(...args),createSnapshot:()=>({snapshotId:'test-snapshot'})};
 const Page=require('../../src/ui/workbench/workbench')(React,{getStore:()=>store,getController:()=>service});
 const render=next=>{props={...props,...next};si=ri=ei=0;queued=[];const tree=Page({kind,automaticOperations:true,...props});
  for(const effect of queued)effect();return tree;};
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const section=()=>walk(render()).find(node=>node.type?.name==='QuestSection');
 const settle=()=>{render();render();return section();};
 const refresh=()=>{t.mock.timers.tick(1000);return settle();};
 t.after(()=>effects.forEach(effect=>effect?.cleanup?.()));
 const row=(q,state=2,title=q.title)=>({api_no:q.ids[0],api_category:kind==='normal'?2:4,api_state:state,api_title:title});
 let observer;
 if(observed){
  store.info.basic.api_member_id='fixture-account';
  observer=new (require('../../src/infrastructure/quests/quest_observer').QuestObserver)({getState:()=>store});
  observer.acceptComplete([row(quest)]);store.questState=observer.view();
  t.after(()=>observer.dispose());
 }else store.questState={known:true,complete:true,tasks:[row(quest)],
  claimEvents:{accountKey:'account',sessionId:'session',seq:0,events:[]}};
 const restoreSelectedQuests=codes=>{
  const selected=section().props.selectedQuests,indices=states.flatMap((value,index)=>value===selected?[index]:[]);
  assert.equal(indices.length,1,'selectedQuests has one corresponding React state hook');
  dispatches[indices[0]](codes);
 };
 settle();return {store,service,observer,row,render,section,settle,refresh,restoreSelectedQuests,
  setDraft:slots=>{states[0]=slots;},find:predicate=>walk(render()).find(predicate)};
}
const evidence=(seq,events=[])=>({accountKey:'account',sessionId:'session',seq,events});

// Drive the real observer with synthetic game responses, then expose its view to
// the same polling path used by the workbench. No real account or host is used.
function observedWorkbench(t,{byState=2}={}){
 const by=catalog.find(q=>q.code==='By15'),bq=catalog.find(q=>q.code==='Bq13');
 assert.deepEqual(by.ids,[1018]);assert.deepEqual(bq.ids,[903]);
 const h=workbench(t,'normal',by,{observed:true});
 const list=rows=>{
  h.observer.observe({path:'/kcsapi/api_get_member/questlist',postBody:{api_tab_id:0},
   body:{api_result:1,api_data:{api_count:rows.length,api_list:rows}}});
  h.store.questState=h.observer.view();return h.refresh();
 };
 const claim=(id,body={api_result:1,api_data:{}})=>{
  h.observer.observe({path:'/kcsapi/api_req_quest/clearitemget',postBody:`api_quest_id=${id}`,body});
  h.store.questState=h.observer.view();
 };
 list([h.row(by,byState),h.row(bq)]);
 const draft=[{...require('../../src/ui/workbench/workbench_model').entry(h.store,1),pin:true,keep:{0:true}},null,null,null,null,null];
 h.setDraft(draft);h.settle();
 h.section().props.onToggleQuest('By15');h.section().props.onToggleQuest('Bq13');
 assert.deepEqual(h.settle().props.selectedQuests,['Bq13','By15']);
 assert.deepEqual(h.section().props.slots,draft);
 return {...h,by,bq,list,claim,draft};
}

test('observed available By15 survives start without a list and its claim clears only By15',t=>{
 const h=observedWorkbench(t,{byState:1});
 assert.equal(h.store.questState.tasks.find(row=>row.api_no===1018).api_state,1);
 h.observer.observe({path:'/kcsapi/api_req_quest/start',postBody:'api_quest_id=1018',
  body:{api_result:1,api_data:{}}});
 h.store.questState=h.observer.view();
 const started=h.store.questState.tasks.find(row=>row.api_no===1018);
 assert.equal(started.api_state,2);assert.equal(started.api_title,h.by.title);
 assert.equal(started.api_category,2);assert.equal(h.store.questState.claimEvents.seq,0);
 assert.deepEqual(h.refresh().props.selectedQuests,['Bq13','By15']);
 // No list between the start and the claim: the observer must retain identity.
 h.claim(1018);
 assert.deepEqual(h.store.questState.claimEvents.events,[{seq:1,taskId:1018,questCode:'By15'}]);
 const after=h.refresh();
 assert.deepEqual(after.props.selectedQuests,['Bq13']);assert.deepEqual(after.props.slots,h.draft);
});

for(const sameTitle of [false,true])test(`duplicate observed By15 IDs (${sameTitle?'same':'different'} titles) cannot clear the selection`,t=>{
  const h=observedWorkbench(t);
  const duplicate=h.row(h.by,1,sameTitle?h.by.title:'another quest with the same ID');
  h.list([duplicate,h.row(h.by,1),h.row(h.bq)]);
  h.observer.observe({path:'/kcsapi/api_req_quest/start',postBody:{api_quest_id:1018},
   body:{api_result:1,api_data:{}}});
  h.store.questState=h.observer.view();
  assert.deepEqual(h.refresh().props.selectedQuests,['Bq13','By15']);
  h.claim(1018);
  assert.deepEqual(h.store.questState.claimEvents.events,[{seq:1,taskId:1018}]);
  const after=h.refresh();
  assert.deepEqual(after.props.selectedQuests,['Bq13','By15']);assert.deepEqual(after.props.slots,h.draft);
});

test('observed By15 claim removes only By15 and keeps Bq13 and the draft',t=>{
 const h=observedWorkbench(t);
 h.list([h.row(h.by,3),h.row(h.bq)]);
 assert.deepEqual(h.section().props.selectedQuests,['Bq13','By15'],'completion without claim keeps both');
 h.claim(1018);
 const after=h.refresh();
 assert.equal(h.store.questState.claimEvents.seq,1);
 assert.equal(h.store.questState.claimEvents.events[0].questCode,'By15','observer proves the claimed identity');
 assert.deepEqual(after.props.selectedQuests,['Bq13']);
 assert.deepEqual(after.props.slots,h.draft);
});

test('a successful By15 claim clears the selection even if the last observed row was still active',t=>{
 const h=observedWorkbench(t);
 h.claim(1018);
 assert.equal(h.store.questState.claimEvents.events[0].questCode,'By15');
 const after=h.refresh();
 assert.deepEqual(after.props.selectedQuests,['Bq13']);assert.deepEqual(after.props.slots,h.draft);
});

test('failed claim and successful claim of a wrong-title 1018 do not clear By15',t=>{
 const h=observedWorkbench(t);
 h.claim(1018,{api_result:0,api_data:{}});
 assert.equal(h.store.questState.claimEvents.seq,0);
 assert.deepEqual(h.refresh().props.selectedQuests,['Bq13','By15']);
 h.list([h.row(h.by,3,'not the By15 title'),h.row(h.bq)]);
 h.claim(1018);
 assert.equal(h.store.questState.claimEvents.seq,1,'the wrong-title response still reaches the observer');
 assert.notEqual(h.store.questState.claimEvents.events[0].questCode,'By15');
 const after=h.refresh();
 assert.deepEqual(after.props.selectedQuests,['Bq13','By15']);
 assert.deepEqual(after.props.slots,h.draft);
});

test('observed By15 claim while hidden is consumed on resume but not replayed on reselection',t=>{
 const h=observedWorkbench(t);
 h.list([h.row(h.by,3),h.row(h.bq)]);
 h.render({hidden:true});h.claim(1018);t.mock.timers.tick(1000);
 h.render({hidden:false});
 assert.deepEqual(h.refresh().props.selectedQuests,['Bq13']);
 assert.deepEqual(h.section().props.slots,h.draft);
 h.list([h.row(h.by),h.row(h.bq)]);
 h.section().props.onToggleQuest('By15');
 assert.deepEqual(h.settle().props.selectedQuests,['Bq13','By15']);
 assert.deepEqual(h.refresh().props.selectedQuests,['Bq13','By15'],'old claim cannot clear a new selection');
 h.list([h.row(h.by,3),h.row(h.bq)]);
 h.claim(1018);
 assert.deepEqual(h.refresh().props.selectedQuests,['Bq13'],'a later claim clears the new selection');
 assert.deepEqual(h.section().props.slots,h.draft);
});

test('expedition consumes a real observer claim without clearing another selection or draft',t=>{
 const quest=catalog.find(q=>q.code==='Dw2'),other=catalog.find(q=>q.code==='Dw3');
 const h=workbench(t,'expedition',quest,{observed:true});
 const list=rows=>{assert(h.observer.acceptComplete(rows));h.store.questState=h.observer.view();return h.refresh();};
 list([h.row(quest),h.row(other)]);
 const draft=[{...require('../../src/ui/workbench/workbench_model').entry(h.store,1),pin:true},null,null,null,null,null];
 h.setDraft(draft);h.settle();
 h.section().props.onToggleQuest(quest.code);h.section().props.onToggleQuest(other.code);h.settle();
 list([h.row(quest,3),h.row(other)]);
 assert.deepEqual(h.section().props.selectedQuests,[quest.code,other.code].sort());
 h.observer.observe({path:'/kcsapi/api_req_quest/clearitemget',postBody:{api_quest_id:quest.ids[0]},body:{api_result:1,api_data:{}}});
 h.store.questState=h.observer.view();const after=h.refresh();
 assert.deepEqual(after.props.selectedQuests,[other.code]);assert.deepEqual(after.props.slots,draft);
});

test('expedition discards an in-flight recommendation after its selected quest is claimed',async t=>{
 const quest=catalog.find(q=>q.code==='D1'),h=workbench(t,'expedition',quest);
 h.section().props.onToggleQuest(quest.code);h.settle();
 let finish,query;
 h.service.recommendExpeditionFleet=args=>{query=args;return new Promise(resolve=>{finish=resolve;});};
 const before=h.section().props.slots;
 const pending=h.find(node=>node.props.className==='paa-wb-complete').props.onClick();
 t.mock.timers.tick(20);await Promise.resolve();
 assert.equal(typeof finish,'function','search is waiting for the recommendation');
 assert.deepEqual(query.questCodes,[quest.code]);
 h.store.questState={...h.store.questState,tasks:[],claimEvents:evidence(1,[{seq:1,taskId:quest.ids[0]}])};
 finish({recommendations:[{scheme:{fleet:2,ships:[{id:2}]}}]});
 await pending;
 const after=h.settle();
 assert.deepEqual(after.props.selectedQuests,[],'the new claim removes the selected quest');
 assert.deepEqual(after.props.slots,before,'the stale recommendation must not replace the draft');
});

for(const [kind,code] of [['normal','Bd5'],['expedition','Dw2']]){
 const quest=catalog.find(q=>q.code===code);
 test(`${kind} preserves rapid toggles from the same render`,t=>{
  const h=workbench(t,kind,quest),other=catalog.find(q=>q.code===(kind==='normal'?'Bd6':'Dw3'));
  h.store.questState={...h.store.questState,tasks:[...h.store.questState.tasks,
   {api_no:other.ids[0],api_category:kind==='normal'?2:4,api_state:2,api_title:other.title}]};h.refresh();
  const toggle=h.section().props.onToggleQuest;
  toggle(code);toggle(other.code);
  assert.deepEqual(h.settle().props.selectedQuests,[code,other.code].sort(),'both clicks survive without an intervening render');
  const doubleClick=h.section().props.onToggleQuest;
  doubleClick(code);doubleClick(code);
  assert.deepEqual(h.settle().props.selectedQuests,[code,other.code].sort(),'double toggle restores the selection without losing the other quest');
  assert.deepEqual(h.refresh().props.selectedQuests,[code,other.code].sort(),'selection survives the next synchronization');
 });
 test(`${kind} synchronizes hot-reloaded selections and claim baselines`,t=>{
  const h=workbench(t,kind,quest),other=catalog.find(q=>q.code===(kind==='normal'?'Bd6':'Dw3'));
  const task=h.store.questState.tasks[0],otherTask={api_no:other.ids[0],api_category:kind==='normal'?2:4,api_state:2,api_title:other.title};
  h.store.questState={...h.store.questState,tasks:[task,otherTask],claimEvents:evidence(1,[{seq:1,taskId:quest.ids[0]}])};
  h.refresh();
  // Hot reload dispatches directly to React, bypassing the selection helper and its refs.
  h.restoreSelectedQuests([code]);
  assert.deepEqual(h.settle().props.selectedQuests,[code],'React dispatch restores the selection');
  h.section().props.onToggleQuest(other.code);
  assert.deepEqual(h.settle().props.selectedQuests,[code,other.code].sort(),'another selection preserves the restored quest');
  h.store.questState={...h.store.questState,tasks:[otherTask]};
  assert.deepEqual(h.refresh().props.selectedQuests,[code,other.code].sort(),'the historical claim does not erase the restored selection');
  h.store.questState={...h.store.questState,claimEvents:evidence(2,[{seq:1,taskId:quest.ids[0]},{seq:2,taskId:quest.ids[0]}])};
  assert.deepEqual(h.refresh().props.selectedQuests,[other.code],'a later claim clears only the restored quest');
  h.store.questState={...h.store.questState,tasks:[],claimEvents:evidence(3,[{seq:1,taskId:quest.ids[0]},{seq:2,taskId:quest.ids[0]},{seq:3,taskId:other.ids[0]}])};
  assert.deepEqual(h.refresh().props.selectedQuests,[],'a later claim also clears the newly selected quest');
 });
 test(`${kind} removes a selected recurring quest only for a later claim`,t=>{
  const h=workbench(t,kind,quest),id=quest.ids[0],task=h.store.questState.tasks[0];
  h.section().props.onToggleQuest(code);assert.deepEqual(h.settle().props.selectedQuests,[code]);
  h.store.questState={...h.store.questState,tasks:[{...task,api_state:3}]};
  assert.deepEqual(h.refresh().props.selectedQuests,[code],'complete but unclaimed remains selected');
  h.store.questState={...h.store.questState,tasks:[],claimEvents:evidence(1,[{seq:1,taskId:id}])};
  assert.deepEqual(h.refresh().props.selectedQuests,[],'claim after selection removes it');
  h.store.questState={...h.store.questState,tasks:[task]};h.refresh();
  h.section().props.onToggleQuest(code);assert.deepEqual(h.settle().props.selectedQuests,[code],'reselection survives the old claim');
  assert.deepEqual(h.refresh().props.selectedQuests,[code]);
  h.store.questState={...h.store.questState,tasks:[],claimEvents:evidence(2,[{seq:1,taskId:id},{seq:2,taskId:id}])};
  assert.deepEqual(h.refresh().props.selectedQuests,[],'a subsequent claim removes the new selection');
 });
 test(`${kind} preserves a selection made after an earlier claim`,t=>{
  const h=workbench(t,kind,quest),id=quest.ids[0];
  const task=h.store.questState.tasks[0];
  h.store.questState={...h.store.questState,tasks:[],claimEvents:evidence(1,[{seq:1,taskId:id}])};h.refresh();
  h.store.questState={...h.store.questState,tasks:[task]};h.refresh();
  h.section().props.onToggleQuest(code);assert.deepEqual(h.settle().props.selectedQuests,[code]);
  h.store.questState={...h.store.questState,tasks:[{...h.store.questState.tasks[0],api_state:3}]};
  assert.deepEqual(h.refresh().props.selectedQuests,[code],'completion and historical claim do not erase a later selection');
 });
 for(const pause of ['hidden','busy'])test(`${kind} catches up on claims after ${pause}`,t=>{
  const h=workbench(t,kind,quest),id=quest.ids[0],task=h.store.questState.tasks[0];
  h.section().props.onToggleQuest(code);assert.deepEqual(h.settle().props.selectedQuests,[code]);
  h.render({[pause]:true});
  h.store.questState={...h.store.questState,tasks:[],claimEvents:evidence(1,[{seq:1,taskId:id}])};
  t.mock.timers.tick(1000);h.render({[pause]:false});
  assert.deepEqual(h.refresh().props.selectedQuests,[],'claim while paused is consumed on resume');
  h.store.questState={...h.store.questState,tasks:[task]};h.refresh();
  h.section().props.onToggleQuest(code);assert.deepEqual(h.settle().props.selectedQuests,[code],'old claim is not replayed on reselection');
 });
}
