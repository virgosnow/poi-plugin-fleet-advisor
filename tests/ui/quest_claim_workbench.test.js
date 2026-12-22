'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {Controller}=require('../../src/application/controller');
const catalog=require('../../data/quests/requirements.json').quests;

// Persistent hooks and post-render effects exercise the actual workbench lifecycle,
// including its polling subscription, instead of calling a selection helper directly.
function workbench(t,kind,quest){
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
 store.questState={known:true,complete:true,tasks:[{api_no:quest.ids[0],api_category:kind==='normal'?2:4,api_state:2,api_title:quest.title}],
  claimEvents:{accountKey:'account',sessionId:'session',seq:0,events:[]}};
 const restoreSelectedQuests=codes=>{
  const selected=section().props.selectedQuests,indices=states.flatMap((value,index)=>value===selected?[index]:[]);
  assert.equal(indices.length,1,'selectedQuests has one corresponding React state hook');
  dispatches[indices[0]](codes);
 };
 settle();return {store,service,render,section,settle,refresh,restoreSelectedQuests,find:predicate=>walk(render()).find(predicate)};
}
const evidence=(seq,events=[])=>({accountKey:'account',sessionId:'session',seq,events});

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
