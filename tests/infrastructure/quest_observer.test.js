'use strict';
require('../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict');
const {QuestObserver,questDay}=require('../../src/infrastructure/quests/quest_observer');
const {ObservationSession}=require('../../src/infrastructure/sync/observation_session');
const LIST='/kcsapi/api_get_member/questlist',QUEST='/kcsapi/api_req_quest/';
function fixture(){
  let now=Date.parse('2026-10-23T12:00:00+09:00');
  const store={info:{basic:{api_member_id:'account-a'},quests:{activeQuests:{}}}};
  const observer=new QuestObserver({getState:()=>store,now:()=>now});
  return {observer,store,setTime:value=>{now=Date.parse(value);},get now(){return now;}};
}
const row=(id,state=1)=>({api_no:id,api_state:state,api_title:'Task '+id,api_get_material:[1,2,3,4]});
const status=({known,tasks})=>({known,tasks});
test('quest days reset at JST 05:00 rather than local midnight',()=>{
  const before=questDay(Date.parse('2026-10-23T04:59:59+09:00'));
  assert.equal(questDay(Date.parse('2026-10-23T05:00:00+09:00')),before+1);
});
test('only logged-in, actually observed available and ongoing tasks are shown; partial filtered pages merge',()=>{
  const {observer,store}=fixture();assert.deepEqual(status(observer.view()),{known:false,tasks:[]});
  const original=row(101);observer.observe({path:LIST,postBody:{api_tab_id:3,api_page_no:2},body:{api_list:[original,-1,row(102,2),row(103,3)]}});
  assert.equal(observer.view().known,true);assert.deepEqual(observer.view().tasks.map(t=>t.api_no),[103,102,101]);
  observer.observe({path:LIST,postBody:{api_tab_id:1,api_page_no:1},body:{api_list:[row(104),-1]}});
  assert.deepEqual(observer.view().tasks.map(t=>t.api_no),[103,102,101,104]);
  assert.equal(original.api_state,1);original.api_get_material[0]=999;
  assert.equal(observer.view().tasks.find(t=>t.api_no===101).api_get_material[0],1);
  assert.deepEqual(store.info.quests.activeQuests,{});
  delete store.info.basic.api_member_id;assert.deepEqual(status(observer.query()),{known:false,tasks:[]});
  observer.observe({path:LIST,body:{api_list:[row(999)]}});assert.equal(observer.getState().known,false);
});
test('empty observed pages are known but absence never deletes another page or implies a completed quest',()=>{
  const {observer}=fixture();observer.observe({path:LIST,body:{api_list:[]}});
  assert.deepEqual(status(observer.view()),{known:true,tasks:[]});
  observer.observe({path:LIST,body:{api_list:[row(1)]}});
  const stable=observer.view();observer.observe({path:LIST,body:{api_list:[]}});assert.equal(observer.view(),stable);
  observer.observe({path:LIST,body:{api_list:[row(1,3)]}});assert.equal(observer.view().tasks[0].api_state,3);
  observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:1},body:{}});assert.deepEqual(observer.view().tasks,[]);
});

test('a direct successful list merges actual rows without dispatching or modifying host state',()=>{
  const {observer,store}=fixture(),before=JSON.stringify(store);
  assert.equal(observer.acceptList({api_list:[row(1),row(2,2)]}),true);
  assert.deepEqual(observer.view().tasks.map(t=>t.api_no),[2,1]);
  const stable=observer.view();
  assert.equal(observer.acceptList({api_result:0,api_data:{api_list:[row(3)]}}),false);
  assert.equal(observer.acceptList({api_list:null}),false);assert.equal(observer.view(),stable);
  assert.equal(observer.acceptList({api_list:[row(1,3)]}),true);
  assert.deepEqual(observer.view().tasks.map(t=>t.api_no),[1,2]);assert.equal(JSON.stringify(store),before);
  observer.dispose();assert.equal(observer.acceptList({api_list:[row(4)]}),false);
});
test('successful starts, stops and claims update the exact task, including a task not previously paged',()=>{
  const {observer}=fixture();observer.observe({path:LIST,body:{api_list:[row(1),row(2)]}});
  observer.observe({path:QUEST+'start',postBody:{api_quest_id:'1'},body:{}});
  assert.equal(observer.view().tasks.find(t=>t.api_no===1).api_state,2);
  observer.observe({path:QUEST+'stop',postBody:'api_quest_id=1',body:{api_result:1,api_data:{}}});
  assert.equal(observer.view().tasks.find(t=>t.api_no===1).api_state,1);
  observer.observe({path:QUEST+'start',postBody:{api_quest_id:3},body:{}});
  assert.deepEqual(observer.view().tasks.find(t=>t.api_no===3),{api_no:3,api_state:2});
  observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:2},body:{}});
  assert(!observer.view().tasks.some(t=>t.api_no===2));
  assert.deepEqual(observer.view().claimedTaskIds,[2]);
});
test('claims are retained through handoff, scoped to the account, and cleared when restarted',()=>{
  const f=fixture();f.observer.observe({path:LIST,body:{api_list:[row(7,2)]}});
  f.observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:7},body:{}});
  const restored=new QuestObserver({getState:()=>f.store,now:()=>f.now});
  assert(restored.restore(f.observer.snapshot()));assert.deepEqual(restored.view().claimedTaskIds,[7]);
  restored.observe({path:QUEST+'start',postBody:{api_quest_id:7},body:{}});
  assert.equal(restored.view().claimedTaskIds,undefined);
  restored.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:7},body:{}});
  f.store.info.basic.api_member_id='other';assert.equal(restored.view().claimedTaskIds,undefined);
});
test('claim event watermarks survive later updates and distinguish every successful claim',()=>{
  const {observer,store}=fixture(),initial=observer.view().claimEvents;
  assert.match(initial.accountKey,/^[0-9a-f]{64}$/);assert.match(initial.sessionId,/^[0-9a-f-]{36}$/);
  assert.equal(initial.seq,0);assert.deepEqual(initial.events,[]);
  const claim=(id,body={})=>observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:id},body});
  claim(12,{api_result:0});claim(0);claim(12,{api_result:1,api_data:{}});claim(13);claim(12);
  const evidence=observer.view().claimEvents;
  assert.equal(evidence.sessionId,initial.sessionId);assert.equal(evidence.seq,3);
  assert.deepEqual(evidence.events,[{seq:1,taskId:12},{seq:2,taskId:13},{seq:3,taskId:12}]);
  assert.deepEqual(initial.events,[]);assert(Object.isFrozen(evidence.events));assert(Object.isFrozen(evidence.events[0]));
  observer.observe({path:QUEST+'start',postBody:{api_quest_id:12},body:{}});
  observer.acceptComplete([row(12,2)]);observer.acceptList({api_list:[row(13)]});
  assert.equal(observer.view().claimEvents,evidence);
  observer.resetSession();const next=observer.view().claimEvents;
  assert.notEqual(next.sessionId,evidence.sessionId);assert.equal(next.accountKey,evidence.accountKey);assert.equal(next.seq,0);
  store.info.basic.api_member_id='other';const other=observer.view().claimEvents;
  assert.notEqual(other.accountKey,next.accountKey);assert.notEqual(other.sessionId,next.sessionId);assert.equal(other.seq,0);
  delete store.info.basic.api_member_id;assert.equal(observer.view().claimEvents,null);
});
test('claim events attach By15 only for the completed matching current row',()=>{
  const {observer}=fixture(),title='「第三戦隊」第二小隊、鉄底海峡へ！';
  const claim=(id=1018,body={})=>observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:id},body});
  const list=task=>observer.acceptList({api_list:[task]});
  list({api_no:1018,api_state:3,api_category:2,api_title:title});
  claim(1018,{api_result:0,api_data:{}});
  assert.equal(observer.view().claimEvents.seq,0);assert.equal(observer.view().tasks.length,1);
  claim();
  const evidence=observer.view().claimEvents;
  assert.deepEqual(evidence.events,[{seq:1,taskId:1018,questCode:'By15'}]);
  assert(Object.isFrozen(evidence.events[0]));assert.deepEqual(observer.view().tasks,[]);
  claim();assert.deepEqual(observer.view().claimEvents.events[1],{seq:2,taskId:1018});
});

test('claim identity requires a complete row, exact ID and title, and a recognized matching category',()=>{
  const title='「第三戦隊」第二小隊、鉄底海峡へ!',other='「第三戦隊」第二小隊、鉄底海峡へ! old';
  const cases=[
    null,
    {api_no:1018,api_state:3,api_category:2,api_title:other},
    {api_no:1018,api_state:3,api_category:4,api_title:title},
    {api_no:1018,api_state:3,api_title:title},
    {api_no:1018,api_state:3,api_category:99,api_title:title},
    {api_no:1018,api_state:3,api_category:2,api_title:''},
    {api_no:1018,api_state:3,api_category:2},
    {api_no:1019,api_state:3,api_category:2,api_title:title}
  ];
  for(const task of cases){
    const {observer}=fixture();
    if(task)observer.acceptList({api_list:[task,-1,null]});
    observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:1018},body:{api_result:1,api_data:{}}});
    assert.deepEqual(observer.view().claimEvents.events,[{seq:1,taskId:1018}],JSON.stringify(task));
  }
});

test('claim identity checks titles even when a definition does not require title matching',()=>{
  const {observer}=fixture();
  const quest=require('../../data/quests/requirements.json').quests.find(q=>q.category==='B'&&!q.requireTitleMatch&&q.ids.length===1);
  const task={api_no:quest.ids[0],api_state:3,api_category:2,api_title:quest.title+' stale'};
  observer.acceptList({api_list:[task]});
  observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:task.api_no},body:{}});
  assert.deepEqual(observer.view().claimEvents.events,[{seq:1,taskId:task.api_no}]);
});

test('a successful claim can identify a current active or available row without a completed list refresh',()=>{
  for(const state of [1,2,3]){
    const {observer}=fixture(),task={api_no:1018,api_state:state,api_category:2,api_title:'「第三戦隊」第二小隊、鉄底海峡へ!'};
    observer.acceptList({api_list:[task]});assert.deepEqual(observer.view().claimEvents.events,[]);
    observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:1018},body:{}});
    assert.deepEqual(observer.view().claimEvents.events,[{seq:1,taskId:1018,questCode:'By15'}]);
  }
});

test('ambiguous duplicate IDs in partial and rejected complete pages do not prove a claim identity',()=>{
  const b35={api_no:267,api_state:2,api_category:2,api_title:'「第十一駆逐隊」出撃せよ!'};
  const bm7={api_no:267,api_state:2,api_category:2,api_title:'「水上反撃部隊」突入せよ!'};
  for(const rows of [[b35,bm7],[bm7,b35],[bm7,bm7]])for(const complete of [false,true]){
    const {observer}=fixture();observer.observe({path:LIST,postBody:{api_tab_id:0},body:{
      ...(complete?{api_count:rows.length}:{}),api_list:rows}});
    observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:267},body:{}});
    assert.deepEqual(observer.view().claimEvents.events,[{seq:1,taskId:267}]);
  }
});

test('start and stop preserve a previously observed identity without inventing one',()=>{
  const task={api_no:1018,api_state:1,api_category:2,api_title:'「第三戦隊」第二小隊、鉄底海峡へ!'};
  for(const paths of [['start'],['stop','start']]){
    const {observer}=fixture();observer.acceptList({api_list:[task]});
    for(const path of paths)observer.observe({path:QUEST+path,postBody:{api_quest_id:1018},body:{}});
    observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:1018},body:{}});
    assert.deepEqual(observer.view().claimEvents.events,[{seq:1,taskId:1018,questCode:'By15'}]);
  }
  const {observer}=fixture();
  observer.observe({path:QUEST+'start',postBody:{api_quest_id:1018},body:{}});
  observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:1018},body:{}});
  assert.deepEqual(observer.view().claimEvents.events,[{seq:1,taskId:1018}]);
});

test('old rows from a previous day, cache, handoff or account do not prove claim identity',()=>{
  const task={api_no:1018,api_state:3,api_category:2,api_title:'「第三戦隊」第二小隊、鉄底海峡へ!'};
  const claim=observer=>observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:1018},body:{}});
  const expectRaw=observer=>assert.deepEqual(observer.view().claimEvents.events,[{seq:1,taskId:1018}]);
  {
    const f=fixture();f.observer.acceptList({api_list:[task]});f.setTime('2026-10-24T05:00:00+09:00');claim(f.observer);expectRaw(f.observer);
  }
  {
    const f=fixture();f.observer.acceptComplete([task]);const snapshot=f.observer.snapshot();
    const restored=new QuestObserver({getState:()=>f.store,now:()=>f.now});assert(restored.restore(snapshot));claim(restored);expectRaw(restored);
  }
  {
    const f=fixture();f.observer.setCache({getQuestSnapshot:()=>({version:1,capturedAt:f.now,complete:true,tasks:[task],claimedTaskIds:[]})});
    assert.equal(f.observer.view().tasks.length,1);claim(f.observer);expectRaw(f.observer);
  }
  {
    const f=fixture();f.observer.acceptList({api_list:[task]});f.store.info.basic.api_member_id='other';claim(f.observer);expectRaw(f.observer);
  }
  {
    const f=fixture();f.observer.acceptList({api_list:[task]});delete f.observer.claimRows;
    claim(f.observer);expectRaw(f.observer);
  }
});

test('claim identity uses the injected time for limited task definitions',()=>{
  const f=fixture(),quest=require('../fixtures/quests/2026-saury.json').quests[0];
  const task={api_no:quest.ids[0],api_state:3,api_category:2,api_title:quest.title};
  const claim=()=>{f.observer.acceptList({api_list:[task]});f.observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:task.api_no},body:{}});};
  f.setTime('2026-01-01T12:00:00+09:00');claim();
  f.setTime('2026-11-24T12:00:00+09:00');claim();
  assert.deepEqual(f.observer.view().claimEvents.events,[{seq:1,taskId:task.api_no},{seq:2,taskId:task.api_no,questCode:quest.code}]);
});

test('session view forwards claim evidence independently of cached task status',()=>{
  const {observer,store}=fixture();
  const session=Object.assign(Object.create(ObservationSession.prototype),{
    readStore:()=>store,basic:{view:value=>value},quest:observer,
    expedition:{view:()=>null},practice:{view:()=>null},verified:()=>false
  });
  const before=session.view().questState.claimEvents;
  observer.observe({path:QUEST+'clearitemget',postBody:{api_quest_id:8},body:{}});
  const after=session.view().questState.claimEvents;
  assert.equal(after.sessionId,before.sessionId);assert.deepEqual(after.events,[{seq:1,taskId:8}]);
  observer.acceptList({api_list:[row(9)]});assert.equal(session.view().questState.claimEvents,after);
});
test('session continues recording several claims while the UI gate is held',()=>{
  const {observer,store}=fixture(),noop=()=>{};
  const session=Object.assign(Object.create(ObservationSession.prototype),{
    readStore:()=>store,basic:{view:value=>value,observe:noop},quest:observer,
    expedition:{view:()=>null,observe:noop},practice:{view:()=>null,observe:noop},verified:()=>true,
    raw:{},gate:{isHeld:true},reader:{observeResponse:noop},questProgressObserver:{observe:noop},
    sauryHistory:{observe:noop},practiceSync:{observeResult:noop},sortieReturnObserver:{observe:noop}
  });
  const before=session.view().questState.claimEvents;
  for(const id of [31,32])session.deliver('game.response',{path:QUEST+'clearitemget',postBody:{api_quest_id:id},body:{}},store);
  observer.acceptList({api_list:[row(31,2)]});
  const evidence=session.view().questState.claimEvents;
  assert.equal(evidence.sessionId,before.sessionId);assert.equal(evidence.seq,2);
  assert.deepEqual(evidence.events.filter(event=>event.seq>before.seq),[{seq:1,taskId:31},{seq:2,taskId:32}]);
});
test('malformed or failed responses do not change status and view identity stays stable',()=>{
  const {observer}=fixture();observer.observe({path:LIST,body:{api_list:[row(1)]}});const stable=observer.view();
  for(const detail of [null,{}, {path:LIST,body:{api_list:42}},
    {path:LIST,body:{api_result:0,api_data:{api_list:[row(2)]}}},
    {path:LIST,body:{api_list:[-1,null,{},row(-2),row(3,8)]}},
    {path:QUEST+'start',postBody:{api_quest_id:1},body:{api_result:0}},
    {path:QUEST+'stop',postBody:{api_quest_id:0},body:{}},
    {path:QUEST+'clearitemget',postBody:{api_quest_id:1}}])observer.observe(detail);
  assert.equal(observer.view(),stable);
  observer.observe({path:LIST,body:{api_result:1,api_data:{api_list:[row(1)]}}});assert.equal(observer.view(),stable);
});
test('startup does not infer tasks from poi active rows or progress records',()=>{
  const {observer,store,now}=fixture();store.info.quests={
    records:{111:{count:5}},activeQuests:{
      1:{detail:row(1,2),time:now-1000},
      2:{detail:row(2,2),time:now-24*60*60*1000},
      3:{detail:row(3,3),time:now},4:{detail:row(4,1),time:now},
      5:{detail:row(5,2)},6:{detail:row(6,2),time:now+1}
    }};
  assert.deepEqual(status(observer.view()),{known:false,tasks:[]});
  observer.observe({path:LIST,body:{api_list:[row(3,3)]}});
  assert.deepEqual(observer.view().tasks.map(task=>task.api_no),[3]);
});
test('account changes clear observations and never import poi active rows',()=>{
  const {observer,store,now}=fixture();store.info.quests.activeQuests={1:{detail:row(1,2),time:now}};
  assert.equal(observer.view().tasks.length,0);
  observer.observe({path:LIST,body:{api_list:[row(2)]}});
  store.info.basic.api_member_id='account-b';assert.deepEqual(status(observer.view()),{known:false,tasks:[]});
  observer.observe({path:LIST,body:{api_list:[row(3)]}});assert.deepEqual(observer.view().tasks.map(t=>t.api_no),[3]);
  store.info.basic.api_member_id='account-a';assert.deepEqual(status(observer.view()),{known:false,tasks:[]});
  assert(!JSON.stringify(observer).includes('account-a'));assert(!JSON.stringify(observer).includes('account-b'));
});
test('a new task day retains the last list until fresh data arrives',()=>{
  const {observer,store,setTime}=fixture();setTime('2026-10-23T04:59:59+09:00');
  store.info.quests.activeQuests={1:{detail:row(1,2),time:Date.parse('2026-10-23T04:59:00+09:00')}};
  observer.observe({path:LIST,body:{api_list:[row(2)]}});assert.equal(observer.view().tasks.length,1);
  setTime('2026-10-23T05:00:00+09:00');assert.deepEqual(observer.view().tasks.map(t=>t.api_no),[2]);
  assert.equal(observer.hasFreshComplete(),false);
  observer.observe({path:LIST,body:{api_list:[row(2,2)]}});assert.equal(observer.view().known,true);
  assert.deepEqual(observer.view().tasks.map(t=>t.api_no),[2]);
});
test('closing the observer erases memory and ignores subsequent host events',()=>{
  const {observer}=fixture();observer.observe({path:LIST,body:{api_list:[row(1)]}});
  observer.dispose();const closed=observer.view();assert.deepEqual(closed,{known:false,tasks:[],claimEvents:null});
  observer.observe({path:LIST,body:{api_list:[row(2)]}});assert.equal(observer.view(),closed);
});
test('hot-reload handoff restores cloned observed tasks within thirty seconds for the same account',()=>{
  const f=fixture();f.observer.observe({path:LIST,body:{api_list:[row(1),row(2,2)]}});
  const snapshot=f.observer.snapshot();assert.equal(snapshot.capturedAt,f.now);
  assert.match(snapshot.accountKey,/^[0-9a-f]{64}$/);assert.equal(snapshot.day,questDay(f.now));
  assert(!JSON.stringify(snapshot).includes('account-a'));
  snapshot.tasks[0].api_get_material[0]=100;
  assert.equal(f.observer.view().tasks[0].api_get_material[0],1);
  f.setTime(new Date(f.now+30000).toISOString());
  const next=new QuestObserver({getState:()=>f.store,now:()=>f.now});
  assert.equal(next.restore(snapshot),true);assert.equal(next.view().tasks[0].api_get_material[0],100);
  const stable=next.view();assert.equal(next.restore(snapshot),true);assert.equal(next.view(),stable);
  snapshot.tasks[0].api_get_material[0]=200;
  assert.equal(next.view().tasks[0].api_get_material[0],100);
  f.observer.dispose();assert.equal(f.observer.snapshot(),null);assert.equal(f.observer.restore(snapshot),false);
  assert.deepEqual(next.view().tasks.map(task=>task.api_no),[2,1]);
});
test('hot-reload handoff preserves known empty lists and rejects invalid rows atomically',()=>{
  const f=fixture();f.observer.observe({path:LIST,body:{api_list:[]}});
  const snapshot=f.observer.snapshot(),next=new QuestObserver({getState:()=>f.store,now:()=>f.now});
  assert.equal(next.restore(snapshot,f.store),true);assert.deepEqual(status(next.view()),{known:true,tasks:[]});
  for(const tasks of [[-1],[row(1,8)],[row(1),row(1)]]){
    const stable=next.view();assert.equal(next.restore({...snapshot,tasks}),false);assert.equal(next.view(),stable);
  }
  assert.equal(next.restore({...snapshot,known:false,tasks:[row(1)]}),false);
});
test('hot-reload handoff cannot cross accounts, task days, logout or its expiry, and rejects future timestamps',()=>{
  const f=fixture();f.observer.observe({path:LIST,body:{api_list:[row(1)]}});
  const snapshot=f.observer.snapshot(),next=new QuestObserver({getState:()=>f.store,now:()=>f.now});
  for(const invalid of [null,{}, {...snapshot,accountKey:'another-account'},
    {...snapshot,day:snapshot.day-1},{...snapshot,capturedAt:f.now-30001},
    {...snapshot,capturedAt:f.now+1},{...snapshot,capturedAt:'invalid'}]){
    assert.equal(next.restore(invalid),false);assert.deepEqual(status(next.view()),{known:false,tasks:[]});
  }
  f.store.info.basic.api_member_id='account-b';assert.equal(next.restore(snapshot),false);
  delete f.store.info.basic.api_member_id;assert.equal(next.restore(snapshot),false);assert.equal(next.snapshot(),null);
  f.store.info.basic.api_member_id='account-a';
  f.setTime('2026-10-24T04:59:59+09:00');
  const beforeReset={...snapshot,day:questDay(f.now),capturedAt:f.now};
  f.setTime('2026-10-24T05:00:00+09:00');assert.equal(next.restore(beforeReset),false);
});
