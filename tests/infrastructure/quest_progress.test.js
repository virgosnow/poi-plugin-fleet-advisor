'use strict';
require('../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {QuestProgress,cycle}=require('../../src/infrastructure/persistence/quest_progress');
const {QuestProgressObserver}=require('../../src/infrastructure/quests/quest_progress_observer');
const {listOverviewQuests}=require('../../src/domain/quests/quest_overview');
const catalog=[...require('../../data/quests/requirements.json').quests,...require('../../data/quests/limited').flatMap(event=>event.quests)];
function fixture(t,codes=['B2','Bd7','Dw2','D1'],date='2026-11-01T00:00:00Z'){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-quest-progress-'));
  t.after(()=>{assert(path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(dir,{recursive:true,force:true});});
  const tasks=codes.map(code=>{const q=catalog.find(item=>item.code===code);return {api_no:q.ids[0],api_title:q.title,api_state:2};});
  const store={info:{basic:{api_member_id:1},fleets:[{api_ship:[1,-1,-1,-1,-1,-1]},{api_ship:[1,-1,-1,-1,-1,-1]}],ships:{1:{api_ship_id:1,api_lv:80,api_slot:[]}}},const:{$ships:{1:{api_id:1,api_name:'测试舰',api_stype:2}}},questState:{known:true,tasks}};
  const now=()=>Date.parse(date),progress=new QuestProgress(dir,{now});
  const task=code=>listOverviewQuests({state:store,now:now()}).tasks.find(row=>row.code===code);
  return {dir,store,now,progress,task};
}
test('observed progress persists by account and goal and clears on claim',async t=>{
  const f=fixture(t),task=f.task('Bd7'),goal=task.goals[0];
  await Promise.all([1,2,3].map(()=>f.progress.increment(f.store,task,goal)));assert.equal(f.progress.get(f.store,task,goal),3);
  const reopened=new QuestProgress(f.dir,{now:f.now});assert.equal(reopened.get(f.store,task,goal),3);
  const other={...f.store,info:{...f.store.info,basic:{api_member_id:2}}};assert.equal(reopened.get(other,task,goal),0);
  await reopened.clearTask(f.store,task.id);assert.equal(reopened.get(f.store,task,goal),0);
  assert(!fs.readFileSync(reopened.file,'utf8').includes('测试舰'));
});
test('local corrections persist separately and keep counting even after observations have capped',async t=>{
  const f=fixture(t),{progress,store}=f,task=f.task('Bd7'),goal=task.goals[0];
  const edit=(expected,value)=>progress.correct(()=>({store,task}),[{key:goal.key,expected,value}],progress.now());
  const count=()=>progress.get(store,task,goal),observed=()=>progress.get(store,task,goal,{observedOnly:true});
  assert(await edit(0,3));assert.equal(count(),3);assert.equal(observed(),0);
  await progress.increment(store,task,goal);assert.equal(count(),4);assert.equal(observed(),1);
  await progress.incrementMany(store,[{task,goal,amount:8}]);assert.equal(observed(),5);assert.equal(count(),5);
  assert(await edit(5,0));assert.equal(count(),0);assert.equal(observed(),5);
  const corrected=new Set(),key=`${task.id}:${goal.key}`;
  assert.equal(progress.getMany(store,[task],corrected).get(key),0);assert(corrected.has(key));
  const reopened=new QuestProgress(f.dir,{now:f.now});assert.equal(reopened.get(store,task,goal),0);
  await reopened.increment(store,task,goal);assert.equal(reopened.get(store,task,goal),1);
  assert.equal(reopened.get({...store,info:{basic:{api_member_id:2}}},task,goal),0);
  await reopened.clearTask(store,task.id);assert.equal(reopened.get(store,task,goal),0);
});
test('a correction changes only one goal, loses to newer observations and resets on flag regression',async t=>{
  const f=fixture(t,['Bw1']),{progress,store}=f,task=f.task('Bw1'),[goal,other]=task.goals;
  task.progressFlag=1;
  const edit=(expected,value)=>progress.correct(()=>({store,task}),[{key:goal.key,expected,value}],progress.now());
  await progress.increment(store,task,other);assert(await edit(0,2));
  const event=progress.increment(store,task,goal);assert.equal(await edit(2,0),false);await event;
  assert.equal(progress.get(store,task,goal),3);assert.equal(progress.get(store,task,other),1);
  assert.equal(progress.lastError,null);
  await progress.reconcile(store,[{api_no:task.id,api_state:2,api_progress_flag:0}]);
  assert.equal(progress.get(store,task,goal),0);
  t.mock.method(progress,'persist',async()=>{throw Error('write failed');});
  await assert.rejects(edit(0,1),/write failed/);assert.equal(progress.get(store,task,goal),0);
});
test('corrected same-day objectives respect their own daily reset and monthly latch',async t=>{
  const f=fixture(t,['P318']),{store,progress}=f;store.questState.tasks[0].api_category=3;
  const task=f.task('P318'),goal=task.goals.find(g=>g.kind==='practice');
  let at=f.now();progress.now=()=>at;
  const count=()=>progress.get(store,task,goal),set=value=>progress.correct(()=>({store,task}),[{key:goal.key,expected:count(),value}],at);
  await set(1);at+=86400000;assert.equal(count(),0);
  await progress.increment(store,task,goal);assert.equal(count(),1);
  await set(3);at+=86400000;assert.equal(count(),3);
  assert.equal(progress.get(store,task,goal,{observedOnly:true}),0);
  at=Date.parse('2026-12-01T00:00:00Z');assert.equal(count(),0);
});
test('B106 records only an observed 6-5 boss S win with the correct flagship',async t=>{
  const f=fixture(t,['B106']),observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('B106'),goal=task.goals[0];
  f.store.const.$ships[545]={api_id:545,api_name:'Saratoga Mk.II',api_stype:11,api_aftershipid:550};
  f.store.const.$ships[550]={api_id:550,api_name:'Saratoga Mk.II Mod.2',api_stype:18};
  const battle=(masterId,rank,map=5,node=3)=>{
    f.store.info.ships[1].api_ship_id=masterId;
    observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:6,api_mapinfo_no:map},body:{api_no:node,api_bosscell_no:3}},f.store);
    observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:rank}},f.store);
  };
  for(const args of [[550,'S'],[545,'A'],[545,'S',4],[545,'S',5,2]])battle(...args);
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,goal),0);
  battle(545,'S');await f.progress.pending;assert.equal(f.progress.get(f.store,task,goal),1);
});
test('Christmas boss progress accepts A for reconnaissance only and keeps per-map counts',async t=>{
  const f=fixture(t,['2612B1','2612B2'],'2026-12-19T00:00:00Z');
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  for(const [id,name] of [[1,'那珂改二'],[2,'球磨改二'],[3,'潮改二'],[4,'曙改二'],[5,'夕雲改二'],[6,'早波改']]){
    f.store.info.ships[id]={api_id:id,api_ship_id:id,api_slot:[]};
    f.store.const.$ships[id]={api_id:id,api_name:name,api_stype:id<3?3:2};
  }
  const boss=(area,map,rank)=>{
    observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:area,api_mapinfo_no:map},
      body:{api_no:3,api_bosscell_no:3}},f.store);
    observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:rank}},f.store);
  };
  f.store.info.fleets[0].api_ship=[1,3,4,5,6,-1];
  boss(1,2,'B');boss(1,2,'A');boss(1,2,'S');boss(1,3,'A');
  f.store.info.fleets[0].api_ship=[3,1,2,4,5,6];
  boss(2,2,'S');
  f.store.info.fleets[0].api_ship=[1,2,3,4,5,6];
  boss(2,2,'A');boss(2,3,'S');
  await f.progress.pending;
  for(const [code,counts] of [['2612B1',[2,1]],['2612B2',[0,1,0]]]){
    const task=f.task(code);
    assert.deepEqual(task.goals.map(goal=>f.progress.get(f.store,task,goal)),counts);
  }
});
test('By17 credits only observed S victories with the required fleet',async t=>{
  const f=fixture(t,['By17']),observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('By17');
  f.store.questState.tasks[0].api_category=10;
  for(const [id,master,name,type] of [[1,119,'北上改二',3],[2,118,'大井改二',3],[3,402,'驱逐一',2],[4,403,'驱逐二',2],[5,404,'其他舰',3]]){
    f.store.info.ships[id]={api_id:id,api_ship_id:master,api_lv:80,api_slot:[]};
    f.store.const.$ships[master]={api_id:master,api_name:name,api_stype:type};
  }
  const battle=(area,map,rank,node=3)=>{
    observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:area,api_mapinfo_no:map},body:{api_no:node,api_bosscell_no:3}},f.store);
    observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:rank}},f.store);
  };
  f.store.info.fleets[0].api_ship=[5,1,2,3,4,-1];battle(1,4,'S');
  f.store.info.fleets[0].api_ship=[1,2,3,4,-1,-1];battle(1,4,'A');battle(1,4,'S',2);
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,task.goals[0]),0);
  battle(1,4,'S');f.store.info.fleets[0].api_ship=[2,1,3,4,-1,-1];battle(2,1,'S');
  await f.progress.pending;
  assert.deepEqual(task.goals.map(goal=>f.progress.get(f.store,task,goal)),[1,1,0,0]);
});
test('corrected B10 and B139 targets retain previously observed progress',async t=>{
  const f=fixture(t,['B10','B139']),crypto=require('crypto');
  const key=goal=>crypto.createHash('sha256').update(JSON.stringify(goal)).digest('hex');
  for(const code of ['B10','B139']){
    const task=f.task(code),definition=catalog.find(q=>q.code===code);
    for(let i=0;i<task.goals.length;i++){
      const goal=task.goals[i],old={...definition.goals[i]};
      if(code==='B10')old.count=3;else old.rankMin='S';
      await f.progress.increment(f.store,task,{...old,key:key(old)});
      assert.equal(f.progress.get(f.store,task,goal),1);
      assert.equal(f.progress.getMany(f.store,[task]).get(`${task.id}:${goal.key}`),1);
      if(code==='B139'){
        await f.progress.increment(f.store,task,goal);
        assert.equal(f.progress.get(f.store,task,goal),2);
      }
    }
  }
  const reopened=new QuestProgress(f.dir,{now:f.now}),task=f.task('B139');
  assert.equal(reopened.get(f.store,task,task.goals[0]),2);
  assert.equal(reopened.get(f.store,task,task.goals[1]),2);
});
test('practice results credit only the active matching fleet and rank, once per observed battle and day',async t=>{
  const f=fixture(t,['P348']),live=f.store.questState.tasks[0];live.api_category=3;
  f.store.info.fleets[0].api_ship=[1,2,3,4,5,-1];
  for(const [id,type] of [[1,3],[2,3],[3,4],[4,2],[5,2]]){
    f.store.info.ships[id]={api_id:id,api_ship_id:id,api_lv:80,api_slot:[]};
    f.store.const.$ships[id]={api_id:id,api_name:'ship'+id,api_stype:type};
  }
  let now=f.now(),notices=0;const clock=()=>now,progress=new QuestProgress(f.dir,{now:clock});
  const observer=new QuestProgressObserver({progress,now:clock,onChange:()=>notices++});
  const {PracticeObserver}=require('../../src/infrastructure/practice/practice_observer');
  const opponents=new PracticeObserver(path.join(f.dir,'opponents'),{now:clock});t.after(()=>opponents.dispose());
  opponents.acceptList({api_list:[{api_enemy_id:5,api_enemy_name:'opponent',api_state:0}]},f.store);
  const task=()=>listOverviewQuests({state:f.store,now}).tasks.find(row=>row.code==='P348');
  const initial=task(),count=()=>progress.get(f.store,task()||initial,(task()||initial).goals[0]);
  const battle=(rank,deck=1)=>{
    const start={path:'/kcsapi/api_req_practice/battle',postBody:{api_deck_id:deck,api_enemy_id:5},body:{}};
    const result={path:'/kcsapi/api_req_practice/battle_result',body:{api_win_rank:rank}};
    for(const event of [start,result]){observer.observe(event,f.store);opponents.observe(event,f.store);}
  };
  battle('B');await progress.pending;assert.equal(count(),0);
  battle('A');await progress.pending;await Promise.resolve();assert.equal(count(),1);assert.equal(notices,1);
  assert.equal(opponents.view(f.store).opponents[0].rank,'A','the same result updates the opponent independently of quest progress');
  const practice=require('../../src/domain/quests/practice_quests').listPracticeQuests({state:f.store,questState:f.store.questState,now}).tasks[0];
  assert.equal(practice.goals[0].key,task().goals[0].key,'practice and overview panels share the same objective');
  assert.equal(progress.getMany(f.store,[practice]).get(`${practice.id}:${practice.goals[0].key}`),1);
  observer.observe({path:'/kcsapi/api_req_practice/battle_result',body:{api_win_rank:'S'}},f.store);
  await progress.pending;assert.equal(count(),1,'duplicate result has no matching start');
  live.api_state=1;battle('S');await progress.pending;assert.equal(count(),1,'inactive task receives no credit');
  live.api_state=2;f.store.info.fleets[0].api_ship=[1,2,3,4,-1,-1];battle('S');await progress.pending;assert.equal(count(),1,'unsuitable fleet receives no credit');
  f.store.info.fleets[0].api_ship=[1,2,3,4,5,-1];battle('SS');await progress.pending;assert.equal(count(),2);
  const reopened=new QuestProgress(f.dir,{now:clock});assert.equal(reopened.get(f.store,task(),task().goals[0]),2);
  now+=86400000;assert.equal(count(),0,'same-day requirement resets independently of yearly task');
  battle('A');await progress.pending;assert.equal(count(),1);
  observer.observe({path:'/kcsapi/api_req_practice/battle',postBody:{api_deck_id:1},body:{}},f.store);
  now+=86400000;
  observer.observe({path:'/kcsapi/api_req_practice/battle_result',body:{api_win_rank:'S'}},f.store);
  await progress.pending;assert.equal(count(),0,'a battle from the preceding task day is not credited');
  observer.observe({path:'/kcsapi/api_req_practice/battle',postBody:{},body:{}},f.store);
  observer.observe({path:'/kcsapi/api_req_practice/battle_result',body:{api_win_rank:'S'}},f.store);
  await progress.pending;assert.equal(count(),0,'missing deck identity is not guessed');
});
test('D39 shows only observed returns regardless of the coarse game flag',async t=>{
  const f=fixture(t,['D39','Dw2']);
  const live=f.store.questState.tasks.find(row=>row.api_no===443);live.api_progress_flag=1;
  let task=f.task('D39'),goal=task.goals[0],other=f.task('Dw2');
  const read=()=>f.progress.getMany(f.store,[task,other]).get(`${task.id}:${goal.key}`);
  assert.equal(f.progress.get(f.store,task,goal),0);assert.equal(read(),0);
  assert.deepEqual(f.progress.records,{},'game progress is never fabricated as an observed return');
  assert.equal(f.progress.get(f.store,other,other.goals[0]),0);
  const noAccount={...f.store,info:{...f.store.info,basic:{}}};
  assert.equal(f.progress.get(noAccount,task,goal),0);
  assert.equal(f.progress.getMany(noAccount,[task]).get(`${task.id}:${goal.key}`),0);
  const otherAccount={...f.store,info:{...f.store.info,basic:{api_member_id:2}},questState:{known:true,tasks:[]}};
  assert.equal(f.progress.get(otherAccount,task,goal),0);
  assert.equal(f.progress.getMany(otherAccount,[task]).get(`${task.id}:${goal.key}`),0);
  assert.equal(f.progress.get(f.store,task,{...goal,key:'different'}),0);
  assert.equal(f.progress.get(f.store,{...task,goals:[]},goal),0);
  assert.equal(f.progress.get(f.store,{...task,id:444},goal),0);
  assert.equal(f.progress.get(f.store,{...task,state:3},goal),0);
  for(const flag of [0,2,null])assert.equal(f.progress.get(f.store,{...task,progressFlag:flag},goal),0);
  await f.progress.increment(f.store,task,goal);
  assert.equal(f.progress.get(f.store,task,goal),1,'the same observed return and server flag cannot double count');
  await f.progress.increment(f.store,task,goal);
  assert.equal(f.progress.get(f.store,task,goal),2);assert.equal(read(),2);
  await f.progress.clearTask(f.store,task.id);
  assert.equal(f.progress.get(f.store,task,goal),0,'the coarse game flag does not recreate a cleared observation');
  live.api_progress_flag=0;task=f.task('D39');goal=task.goals[0];
  assert.equal(f.progress.get(f.store,task,goal),0);
  live.api_state=3;assert.equal(f.task('D39').state,3,'completed tasks stay visible before claiming');
});

test('expedition return counts tasks active on return even if the plugin starts or the task is accepted mid-voyage',async t=>{
  const f=fixture(t,['D39']),observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  const live=f.store.questState.tasks[0],task=f.task('D39');
  f.store.info.fleets[1].api_mission=[1,30,f.now()+10000];
  observer.remember(f.store);
  live.api_state=1;
  observer.observe({path:'/kcsapi/api_get_member/questlist',body:{api_list:[live]}},f.store);
  live.api_state=2;
  observer.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);
  observer.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);
  await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,task.goals[0]),1,'a duplicated result must not be recorded twice');
});

test('a task accepted after departure is counted on return, while one cancelled before return is not',async t=>{
  const f=fixture(t,['D39']),observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  const live=f.store.questState.tasks[0],task=f.task('D39');live.api_state=1;
  observer.observe({path:'/kcsapi/api_req_mission/start',postBody:{api_deck_id:2,api_mission_id:30},body:{}},f.store);
  live.api_state=2;
  observer.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,task.goals[0]),1);
  observer.observe({path:'/kcsapi/api_req_mission/start',postBody:{api_deck_id:2,api_mission_id:30},body:{}},f.store);
  live.api_state=1;
  observer.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,task.goals[0]),1);
});

test('same-account new session discards old voyage while a newly observed voyage can be recovered',async t=>{
  const f=fixture(t,['D39']),observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  const task=f.task('D39');f.store.info.fleets[1].api_mission=[1,30,f.now()+10000];observer.remember(f.store);
  observer.resetSession();f.store.info.fleets[1].api_mission=[0,0,0];
  observer.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,task.goals[0]),0);
  f.store.info.fleets[1].api_mission=[1,30,f.now()+20000];
  observer.observe({path:'/kcsapi/api_port/port',body:{}},f.store);
  observer.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:2}},f.store);
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,task.goals[0]),1);
});

test('a recently cleared fleet can still be paired to its result, but expired voyages cannot',async t=>{
  const f=fixture(t,['D39']);let now=f.now();const clock=()=>now;
  const progress=new QuestProgress(f.dir,{now:clock}),observer=new QuestProgressObserver({progress,now:clock});
  const task=f.task('D39');f.store.info.fleets[1].api_mission=[1,30,now+10000];observer.remember(f.store);
  f.store.info.fleets[1].api_mission=[0,0,0];observer.remember(f.store);now+=2000;
  observer.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);
  await progress.pending;assert.equal(progress.get(f.store,task,task.goals[0]),1);
  await progress.clearTask(f.store,task.id);
  f.store.info.fleets[1].api_mission=[1,30,now+20000];observer.remember(f.store);
  f.store.info.fleets[1].api_mission=[0,0,0];observer.remember(f.store);now+=5001;
  observer.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);
  await progress.pending;assert.equal(progress.get(f.store,task,task.goals[0]),0);
});

test('hot reload preserves consumed voyage identity and rejects a different voyage of the same mission',async t=>{
  const f=fixture(t,['D39']),task=f.task('D39');f.store.info.fleets[1].api_mission=[1,30,f.now()+10000];
  const original=new QuestProgressObserver({progress:f.progress,now:f.now});original.remember(f.store);
  original.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,task.goals[0]),1);
  const snapshot=original.snapshot(f.store),reloaded=new QuestProgressObserver({progress:f.progress,now:f.now});
  assert(reloaded.restore(snapshot,f.store));reloaded.remember(f.store);
  reloaded.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,task.goals[0]),1);
  const previous=new QuestProgressObserver({progress:f.progress,now:f.now});previous.remember(f.store);
  const pending=previous.snapshot(f.store);f.store.info.fleets[1].api_mission=[1,30,f.now()+20000];
  const next=new QuestProgressObserver({progress:f.progress,now:f.now});next.restore(pending,f.store);
  assert.equal(next.departures.size,0,'different completion time is a different voyage');
});

test('a newly observed voyage of the same mission does not inherit earlier departure task context',async t=>{
  const f=fixture(t,['Dw2']);let now=Date.parse('2026-11-01T19:59:00Z');
  const clock=()=>now,progress=new QuestProgress(f.dir,{now:clock}),observer=new QuestProgressObserver({progress,now:clock});
  f.store.info.fleets[1].api_mission=[1,38,now+60000];
  observer.observe({path:'/kcsapi/api_req_mission/start',postBody:{api_deck_id:2,api_mission_id:38},body:{}},f.store);
  assert(observer.departures.get(2).prepared.length);
  // No second start is observed. A different return timestamp is a different
  // voyage, even though it uses the same fleet and mission number.
  now=Date.parse('2026-11-01T20:01:00Z');f.store.info.fleets[1].api_mission=[1,38,now+60000];
  observer.observe({path:'/kcsapi/api_get_member/questlist',body:{api_list:f.store.questState.tasks}},f.store);
  assert.equal(observer.departures.get(2).prepared,undefined);
  observer.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);
  await progress.pending;const task=listOverviewQuests({state:f.store,now}).tasks[0];
  assert.equal(progress.get(f.store,task,task.goals[0]),1);
});
test('bulk progress reads match individual reads across accounts and cycle changes',async t=>{
  const f=fixture(t,['Bd7','B2']),first=f.task('Bd7'),second=f.task('B2');
  await f.progress.increment(f.store,first,first.goals[0]);await f.progress.increment(f.store,second,second.goals[0]);
  const rows=[first,second],bulk=f.progress.getMany(f.store,rows);
  for(const task of rows)for(const goal of task.goals)assert.equal(bulk.get(`${task.id}:${goal.key}`),f.progress.get(f.store,task,goal));
  const other={...f.store,info:{...f.store.info,basic:{api_member_id:2}}};
  assert([...f.progress.getMany(other,rows).values()].every(value=>value===0));
  f.progress.now=()=>f.now()+86400000;
  assert.equal(f.progress.getMany(f.store,rows).get(`${first.id}:${first.goals[0].key}`),0);
  assert.equal(f.progress.getMany(f.store,rows).get(`${second.id}:${second.goals[0].key}`),1);
});
test('concurrent observations are serialized and a failed save retains committed progress',async t=>{
  const f=fixture(t,['Bd7']),task=f.task('Bd7'),goal=task.goals[0];
  await Promise.all([f.progress.increment(f.store,task,goal),f.progress.increment(f.store,task,goal),f.progress.increment(f.store,task,goal)]);
  assert.equal(f.progress.get(f.store,task,goal),3);const before=fs.readFileSync(f.progress.file,'utf8');
  f.progress.getCacheLimit=()=>0;
  await assert.rejects(f.progress.increment(f.store,task,goal),/空间不足/);
  assert.equal(f.progress.get(f.store,task,goal),3);assert.equal(fs.readFileSync(f.progress.file,'utf8'),before);
  assert.match((await f.progress.inspectCache()).writeError,/空间不足/);
});
test('one battle that matches several quests saves and notifies once',async t=>{
  const f=fixture(t,['Bd7','B82']);let writes=0,notices=0;
  const persist=f.progress.persist.bind(f.progress);f.progress.persist=async records=>{writes++;return persist(records);};
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now,onChange:()=>{notices++;}});
  observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:2,api_mapinfo_no:1},body:{api_no:2,api_bosscell_no:2}},f.store);
  observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},f.store);
  await f.progress.pending;await Promise.resolve();
  const daily=f.task('Bd7'),single=f.task('B82');
  assert.equal(f.progress.get(f.store,daily,daily.goals[0]),1);assert.equal(f.progress.get(f.store,single,single.goals[0]),1);
  assert.equal(writes,1);assert.equal(notices,1);
  const changes=await f.progress.incrementMany(f.store,[{task:single,goal:single.goals[0]}]);
  assert.equal(changes,false);assert.equal(writes,1,'already-complete progress does not cause another write');
});
test('By10 records a normal fleet S victory against a combined 6-5 boss exactly once',async t=>{
  const f=fixture(t,['By10']),observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  f.store.info.ships[1].api_ship_id=545;
  f.store.const.$ships[545]={api_id:545,api_name:'Saratoga Mk.II',api_stype:11};
  const task=f.task('By10'),goal=task.goals.find(g=>g.map==='6-5');
  const send=(path,body,postBody={})=>observer.observe({path:'/kcsapi/'+path,body,postBody},f.store);
  send('api_req_map/start',{api_no:1,api_bosscell_no:13},{api_deck_id:1,api_maparea_id:6,api_mapinfo_no:5});
  send('api_req_map/next',{api_no:13,api_bosscell_no:13,api_event_id:5});
  send('api_req_combined_battle/ec_battle',{api_ship_ke:[1500],api_ship_ke_combined:[1555]});
  send('api_req_combined_battle/battleresult',{api_win_rank:'S'});
  send('api_req_combined_battle/battleresult',{api_win_rank:'S'});
  await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,goal),1);
  assert.equal(observer.sortie.enemyShips,null,'individual enemy kills remain unknown for combined enemies');
  assert.equal(f.progress.get(f.store,task,task.goals.find(g=>g.map==='5-5')),0);
});
test('game progress regression and completion invalidate observations without guessing missing objectives',async t=>{
  const f=fixture(t,['Bd7']),task={...f.task('Bd7'),progressFlag:1},goal=task.goals[0];
  await f.progress.increment(f.store,task,goal);assert.equal(f.progress.get(f.store,task,goal),1);
  await f.progress.reconcile(f.store,[{api_no:task.id,api_state:2,api_progress_flag:2}]);
  assert.equal(f.progress.get(f.store,task,goal),1,'overall progress cannot determine individual goal counts');
  await f.progress.reconcile(f.store,[{api_no:task.id,api_state:2,api_progress_flag:0}]);
  assert.equal(f.progress.get(f.store,task,goal),0);
  await f.progress.increment(f.store,task,goal);
  await f.progress.reconcile(f.store,[{api_no:task.id,api_state:3,api_progress_flag:0}]);
  assert.equal(f.progress.get(f.store,task,goal),1);
});
test('an older departure cannot overwrite a newer game progress flag',async t=>{
  const f=fixture(t,['Bd7']),task={...f.task('Bd7'),progressFlag:0},goal=task.goals[0];
  await f.progress.increment(f.store,task,goal);
  await f.progress.reconcile(f.store,[{api_no:task.id,api_state:2,api_progress_flag:2}]);
  await f.progress.increment(f.store,task,goal);
  await f.progress.reconcile(f.store,[{api_no:task.id,api_state:2,api_progress_flag:0}]);
  assert.equal(f.progress.get(f.store,task,goal),0);
});
test('a return after a recurring reset does not credit the preceding task cycle',async t=>{
  const f=fixture(t,['Dw2']);let clock=Date.parse('2026-11-01T19:59:00Z');
  const progress=new QuestProgress(f.dir,{now:()=>clock}),observer=new QuestProgressObserver({progress,now:()=>clock});
  observer.observe({path:'/kcsapi/api_req_mission/start',postBody:{api_deck_id:2,api_mission_id:38},body:{}},f.store);
  clock=Date.parse('2026-11-01T20:01:00Z');
  observer.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);
  await progress.pending;const task=listOverviewQuests({state:f.store,now:clock}).tasks[0];
  assert.equal(progress.get(f.store,task,task.goals[0]),0);
});
test('a naturally observed quest list reconciles stored progress',async t=>{
  const f=fixture(t,['Bd7']),task={...f.task('Bd7'),progressFlag:2},goal=task.goals[0];
  await f.progress.increment(f.store,task,goal);
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  observer.observe({path:'/kcsapi/api_get_member/questlist',body:{api_list:[{api_no:task.id,api_state:2,api_progress_flag:0}]}},f.store);
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,goal),0);
});
test('old manual records are preserved but not trusted as observations',async t=>{
  const f=fixture(t,['B2']),old=path.join(f.dir,'quest-progress.json');
  fs.writeFileSync(old,JSON.stringify({version:1,records:{}}));
  const reopened=new QuestProgress(f.dir,{now:f.now});assert.equal(reopened.get(f.store,f.task('B2'),f.task('B2').goals[0]),0);
  assert(fs.existsSync(old));assert.equal((await reopened.inspectCache()).files,1);
  await reopened.clearCache();assert(!fs.existsSync(old));
});
test('recurring records use Japanese task-day and reset periods',()=>{
  const time=Date.parse;
  assert.notEqual(cycle('日常',time('2026-10-31T19:59:59Z')),cycle('日常',time('2026-10-31T20:00:00Z')));
  assert.notEqual(cycle('周常',time('2026-11-01T19:59:59Z')),cycle('周常',time('2026-11-01T20:00:00Z')));
  assert.notEqual(cycle('月常',time('2026-10-31T19:59:59Z')),cycle('月常',time('2026-10-31T20:00:00Z')));
  assert.notEqual(cycle('季常',time('2026-11-30T19:59:59Z')),cycle('季常',time('2026-11-30T20:00:00Z')));
  assert.equal(cycle('年常',time('2026-12-31T20:00:00Z')),cycle('年常',time('2026-12-31T19:59:59Z')));
});
test('only observed matching boss victories and expedition results increment, once per event',async t=>{
  const f=fixture(t),observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  const event=(path,postBody,body)=>observer.observe({path:'/kcsapi/'+path,postBody,body},f.store);
  const b=f.task('B2'),daily=f.task('Bd7'),mission=f.task('Dw2'),depart=f.task('D1');
  event('api_req_map/start',{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1},{api_no:2,api_bosscell_no:2});
  event('api_req_sortie/battleresult',{}, {api_win_rank:'A'});
  event('api_req_sortie/battleresult',{}, {api_win_rank:'A'});
  await f.progress.pending;assert.equal(f.progress.get(f.store,b,b.goals[0]),1);
  event('api_req_map/start',{api_deck_id:1,api_maparea_id:2,api_mapinfo_no:1},{api_no:1,api_bosscell_no:2});
  event('api_req_sortie/battleresult',{}, {api_win_rank:'S'});
  event('api_req_map/next',{}, {api_no:2});event('api_req_sortie/battleresult',{}, {api_win_rank:'S'});
  await f.progress.pending;assert.equal(f.progress.get(f.store,daily,daily.goals[0]),1);
  event('api_req_mission/start',{api_deck_id:2,api_mission_id:38},{});
  event('api_req_mission/result',{api_deck_id:2},{api_clear_result:1});
  event('api_req_mission/result',{api_deck_id:2},{api_clear_result:1});
  await f.progress.pending;assert.equal(f.progress.get(f.store,mission,mission.goals[0]),1);assert.equal(f.progress.get(f.store,depart,depart.goals[0]),1);
  event('api_req_quest/clearitemget',{api_quest_id:b.id},{});await f.progress.pending;assert.equal(f.progress.get(f.store,b,b.goals[0]),0);
});
test('battle objectives count observed victories and defeats once, respecting map and boss requirements',async t=>{
  const f=fixture(t,['B1','B4','Bd1','Bd2','Bd3']),observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  const event=(path,postBody,body)=>observer.observe({path:'/kcsapi/'+path,postBody,body},f.store);
  const tasks=Object.fromEntries(['B1','B4','Bd1','Bd2','Bd3'].map(code=>[code,f.task(code)]));
  const count=code=>{const task=tasks[code];return f.progress.get(f.store,task,task.goals[0]);};
  const start=(map,node,boss)=>event('api_req_map/start',{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:map},{api_no:node,api_bosscell_no:boss});
  const result=rank=>event('api_req_sortie/battleresult',{}, {api_win_rank:rank});
  start(1,1,3);result('C');result('C');await f.progress.pending;
  assert.equal(count('B1'),1);assert.equal(count('Bd2'),1);assert.equal(count('Bd3'),1);
  assert.equal(count('Bd1'),0,'defeat does not satisfy the victory objective');assert.equal(count('B4'),0,'wrong map and non-boss cannot satisfy B4');
  event('api_req_map/next',{}, {api_no:2});result('D');await f.progress.pending;
  assert.equal(count('Bd3'),2,'a new battle node counts once');assert.equal(count('Bd2'),1,'completed goals stay capped');
  start(2,1,3);result('S');await f.progress.pending;
  assert.equal(count('Bd3'),3);assert.equal(count('Bd1'),1);assert.equal(count('B4'),0,'correct map still requires its boss');
  event('api_req_map/next',{}, {api_no:3,api_event_id:5});result('E');result('E');await f.progress.pending;
  assert.equal(count('Bd3'),4);assert.equal(count('B4'),1,'boss battle counts even on defeat');
  const bd3=f.store.questState.tasks.find(row=>row.api_no===210);bd3.api_state=1;
  start(1,1,3);result('S');await f.progress.pending;assert.equal(count('Bd3'),4,'unaccepted tasks never gain progress');
  bd3.api_state=2;start(1,1,3);bd3.api_state=1;result('S');await f.progress.pending;
  assert.equal(count('Bd3'),4,'tasks cancelled during the sortie are rechecked');
});
test('battle objectives require a recognised result and a known battle node',async t=>{
  const f=fixture(t,['Bd3']),observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('Bd3');
  const start=body=>observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1},body},f.store);
  const result=rank=>observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:rank}},f.store);
  start({api_no:1});result('unknown');start({});result('S');await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,task.goals[0]),0);
});
test('daily battle counts stop at their goal and reset at the Japanese daily boundary',async t=>{
  const f=fixture(t,['Bd3']);let now=Date.parse('2026-11-01T19:59:00Z');
  const clock=()=>now,progress=new QuestProgress(f.dir,{now:clock}),observer=new QuestProgressObserver({progress,now:clock});
  const task=f.task('Bd3'),goal=task.goals[0];
  const battle=()=>{
    observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1},body:{api_no:1}},f.store);
    observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},f.store);
  };
  for(let i=0;i<11;i++)battle();await progress.pending;assert.equal(progress.get(f.store,task,goal),10);
  now=Date.parse('2026-11-01T20:00:00Z');assert.equal(progress.get(f.store,task,goal),0);
  battle();await progress.pending;assert.equal(progress.get(f.store,task,goal),1);
});
test('recovered battle during hot reload credits battle objectives only once',async t=>{
  const f=fixture(t,['Bd3']);let now=f.now();f.store.sortie={sortieMapId:'11',sortieStatus:[true,false],currentNode:1,bossSpot:2,combinedFlag:0};
  const previous=new QuestProgressObserver({progress:f.progress,now:()=>now});
  previous.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1},body:{api_no:1,api_bosscell_no:2}},f.store);
  const snapshot=previous.snapshot(f.store);now+=1000;
  const resumed={...f.store,battle:{result:{valid:true,combined:false,map:11,mapCell:1,time:now-100,rank:'D',boss:false}}};
  const observer=new QuestProgressObserver({progress:f.progress,now:()=>now});assert(observer.restore(snapshot,resumed));await f.progress.pending;
  const task=f.task('Bd3');assert.equal(f.progress.get(f.store,task,task.goals[0]),1);
  observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'D'}},resumed);await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,task.goals[0]),1);
});
test('weekly sortie goals count departures, S victories, boss arrival and boss victories independently',async t=>{
  const f=fixture(t,['Bw1']),observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('Bw1');
  const count=kind=>f.progress.get(f.store,task,task.goals.find(goal=>goal.kind===kind));
  const send=(path,body,postBody={})=>observer.observe({path:'/kcsapi/'+path,body,postBody},f.store);
  send('api_req_map/start',{api_no:1,api_bosscell_no:3},{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1});
  send('api_req_sortie/battleresult',{api_win_rank:'S'});
  send('api_req_map/next',{api_no:3,api_bosscell_no:3,api_event_id:5});
  send('api_req_map/next',{api_no:3,api_bosscell_no:3,api_event_id:5});
  await f.progress.pending;assert.equal(count('bossReach'),1,'arrival counts before combat and duplicate navigation does not count twice');
  send('api_req_sortie/battleresult',{api_win_rank:'A'});send('api_req_sortie/battleresult',{api_win_rank:'A'});
  await f.progress.pending;
  assert.equal(count('departSortie'),1);assert.equal(count('battleWin'),1);assert.equal(count('bossReach'),1);assert.equal(count('bossWin'),1);
});
test('1-6 port arrival credits the matching goal only once without assuming numeric cell letters',async t=>{
  const f=fixture(t,['B98']);f.store.info.fleets[0].api_ship=[1,2,3];
  for(const id of [2,3]){f.store.info.ships[id]={api_ship_id:id,api_lv:80,api_slot:[]};f.store.const.$ships[id]={api_id:id,api_name:'fixture'+id,api_stype:2};}
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('B98'),goal=task.goals.find(g=>g.kind==='reachGoal');
  const send=(path,body,postBody={})=>observer.observe({path:'/kcsapi/'+path,body,postBody},f.store);
  send('api_req_map/start',{api_no:1},{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:6});
  send('api_req_map/next',{api_no:14,api_color_no:2});await f.progress.pending;assert.equal(f.progress.get(f.store,task,goal),0);
  send('api_req_map/next',{api_no:15,api_color_no:8});send('api_req_map/next',{api_no:15,api_color_no:8});await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,goal),1);
});
test('multi-stage boss results use the observed route and reject invalid or mismatched stages',async t=>{
  const f=fixture(t,['Bq8']);const task=f.task('Bq8'),first=task.goals.find(g=>g.map==='7-2'&&g.phase===1),second=task.goals.find(g=>g.map==='7-2'&&g.phase===2);
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  const run=phase=>{f.store.info.maps=phase?{72:{api_gauge_num:phase}}:{};
    f.store.fcd={map:{'7-2':{route:phase===1?{7:['F','G']}:{15:['L','M']}}}};
    const node=phase===1?7:15;
    observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:7,api_mapinfo_no:2},body:{api_no:node,api_bosscell_no:7,api_event_id:5}},f.store);
    observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},f.store);};
  run(1);await f.progress.pending;assert.equal(f.progress.get(f.store,task,first),1);assert.equal(f.progress.get(f.store,task,second),0);
  run(2);await f.progress.pending;assert.equal(f.progress.get(f.store,task,first),1);assert.equal(f.progress.get(f.store,task,second),1);
  run(null);await f.progress.pending;assert.equal(f.progress.get(f.store,task,second),2,'a uniquely mapped boss identifies its phase even if gauge data is absent');
  run(3);await f.progress.pending;assert.equal(f.progress.get(f.store,task,first),1);assert.equal(f.progress.get(f.store,task,second),2);
  f.store.info.maps={72:{api_gauge_num:2}};
  f.store.fcd={map:{'7-2':{route:{8:['A','B']}}}};
  observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:7,api_mapinfo_no:2},body:{api_no:8,api_bosscell_no:9,api_event_id:5}},f.store);
  observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},f.store);await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,second),2,'a different boss cannot be credited to the selected phase');
});
test('B175 credits the 7-3 P boss reached through a different API route segment',async t=>{
  const f=fixture(t,['B175']);f.store.info.maps={73:{api_gauge_num:2}};
  f.store.fcd={map:{'7-3':{route:{5:['C','E'],18:['G','P']}}}};
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('B175'),goal=task.goals.find(g=>g.map==='7-3');
  const send=(api,body,postBody)=>observer.observe({path:'/kcsapi/'+api,body,postBody},f.store);
  send('api_req_map/start',{api_no:3,api_bosscell_no:5},{api_deck_id:1,api_maparea_id:7,api_mapinfo_no:3});
  send('api_req_map/next',{api_no:18,api_color_no:5});
  send('api_req_sortie/battle',{api_ship_ke:[1595,1592,1622,1576,1576]});
  send('api_req_sortie/battleresult',{api_win_rank:'S'});
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,goal),1);
});
test('B175 does not infer P from an unverified route, wrong stage, E boss, or A rank',async t=>{
  for(const {phase,route,node,rank} of [
    {phase:2,route:null,node:18,rank:'S'},
    {phase:1,route:{18:['G','P']},node:18,rank:'S'},
    {phase:2,route:{5:['C','E']},node:5,rank:'S'},
    {phase:2,route:{18:['G','P']},node:18,rank:'A'}
  ]){
    const f=fixture(t,['B175']);f.store.info.maps=phase?{73:{api_gauge_num:phase}}:{};
    if(route)f.store.fcd={map:{'7-3':{route}}};
    const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('B175'),goal=task.goals.find(g=>g.map==='7-3');
    const send=(api,body,postBody)=>observer.observe({path:'/kcsapi/'+api,body,postBody},f.store);
    send('api_req_map/start',{api_no:3,api_bosscell_no:5},{api_deck_id:1,api_maparea_id:7,api_mapinfo_no:3});
    send('api_req_map/next',{api_no:node,api_color_no:5});
    send('api_req_sortie/battleresult',{api_win_rank:rank});
    await f.progress.pending;assert.equal(f.progress.get(f.store,task,goal),0,JSON.stringify({phase,route,node,rank}));
  }
});
test('7-2 M remains eligible when the synchronized cleared map reports gauge one',async t=>{
  const f=fixture(t,['Bq8']),task=f.task('Bq8');
  f.store.info.maps={11:{api_id:11},72:{api_id:72,api_cleared:1,api_gauge_type:1,api_gauge_num:1}};
  f.store.airbaseSync={complete:true};
  f.store.fcd={map:{'7-2':{route:{15:['L','M']}}}};
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:7,api_mapinfo_no:2},
    body:{api_no:15,api_bosscell_no:15,api_event_id:5}},f.store);
  observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},f.store);
  await f.progress.pending;
  for(const goal of task.goals.filter(g=>g.map==='7-2'))
    assert.equal(f.progress.get(f.store,task,goal),goal.phase===2?1:0);
});
test('7-2 first boss remains countable after the second gauge is unlocked',async t=>{
  const f=fixture(t,['Bq8']);f.store.info.maps={72:{api_gauge_num:2}};
  f.store.fcd={map:{'7-2':{route:{7:['F','G'],15:['L','M']}}}};
  const task=f.task('Bq8'),first=task.goals.find(g=>g.map==='7-2'&&g.node==='G'),second=task.goals.find(g=>g.map==='7-2'&&g.node==='M');
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:7,api_mapinfo_no:2},body:{api_no:3,api_bosscell_no:7}},f.store);
  observer.observe({path:'/kcsapi/api_req_map/next',body:{api_no:7,api_color_no:5}},f.store);
  observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},f.store);
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,first),1);assert.equal(f.progress.get(f.store,task,second),0);
});
test('a matching numeric boss segment alone cannot identify the current multi-gauge boss',async t=>{
  const f=fixture(t,['B175']);f.store.info.maps={73:{api_gauge_num:2}};
  const task=f.task('B175'),goal=task.goals.find(g=>g.map==='7-3'),observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:7,api_mapinfo_no:3},body:{api_no:3,api_bosscell_no:5}},f.store);
  observer.observe({path:'/kcsapi/api_req_map/next',body:{api_no:5,api_color_no:5}},f.store);
  observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},f.store);
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,goal),0);
});
test('every catalogued multi-gauge boss objective matches its mapped boss, including earlier gauges',async t=>{
  const maps={
    '7-2':{current:2,nodes:{G:[7],M:[15]}},
    '7-3':{current:2,nodes:{E:[5,8],P:[18,23,24,25]}},
    '7-5':{current:3,nodes:{K:[11],Q:[19],T:[24,25]}},
    '5-6':{current:3,nodes:{G:[11],N:[27],Z:[43]}}
  };
  let checked=0;
  for(const definition of catalog)for(const [index,goal] of (definition.goals||[]).entries()){
    const map=maps[goal.map];if(goal.kind!=='bossWin'||!map||!goal.phase)continue;
    const boss=require(`../../data/normal_routes/${goal.map}.json`).bossPhases[`gauge${goal.phase}`][0];
    assert(map.nodes[boss],`${definition.code}: ${goal.map} ${boss}`);
    for(const segment of map.nodes[boss]){
      const f=fixture(t,[definition.code]),task=f.task(definition.code),area=Number(goal.map.replace('-',''));
      f.store.info.maps={[area]:{api_gauge_num:map.current}};
      f.store.fcd={map:{[goal.map]:{route:Object.fromEntries(Object.entries(map.nodes).flatMap(([name,ids])=>ids.map(id=>[id,['previous',name]])))}}};
      const observer=new QuestProgressObserver({progress:f.progress,now:f.now});
      // The task is prepared directly to isolate location matching from its
      // independently tested ship requirements.
      observer.sortie={map:goal.map,phase:map.current,node:segment,boss:1,consumed:false,
        prepared:[{task,definition,period:cycle(task.period,f.now())}]};
      observer.battleResult(f.store,'S',true);await f.progress.pending;
      assert.equal(f.progress.get(f.store,task,task.goals[index]),1,`${definition.code}: ${goal.map} ${boss} (${segment})`);
      for(const other of task.goals.filter((_,i)=>i!==index&&_.map===goal.map&&_.kind==='bossWin'))
        assert.equal(f.progress.get(f.store,task,other),0,`${definition.code}: other boss on ${goal.map}`);
      checked++;
    }
  }
  assert(checked>=36,`Expected the multi-gauge catalog to be covered, got ${checked}`);
});
test('7-4 port arrival credits the O-node goal independently of the numeric API segment',async t=>{
  const f=fixture(t,['B175']),observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('B175'),goal=task.goals.find(g=>g.kind==='reachNode');
  const send=(path,body,postBody={})=>observer.observe({path:'/kcsapi/'+path,body,postBody},f.store);
  send('api_req_map/start',{api_no:1},{api_deck_id:1,api_maparea_id:7,api_mapinfo_no:4});
  send('api_req_map/next',{api_no:14,api_color_no:2});await f.progress.pending;assert.equal(f.progress.get(f.store,task,goal),0);
  send('api_req_map/next',{api_no:27,api_color_no:8});send('api_req_map/next',{api_no:27,api_color_no:8});await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,goal),1);
});
test('7-4 gauge completion requires the observed final kill and a sunk boss flagship',async t=>{
  const f=fixture(t,['B176']),observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('B176'),goal=task.goals[0];
  const run=(gauge,body)=>{f.store.info.maps=gauge?{74:gauge}:{};
    observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:7,api_mapinfo_no:4},body:{api_no:7,api_bosscell_no:7,api_event_id:5}},f.store);
    observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'A',...body}},f.store);};
  run({api_gauge_type:1,api_required_defeat_count:5,api_defeat_count:3},{api_destsf:1});
  run({api_gauge_type:1,api_required_defeat_count:5,api_defeat_count:4},{api_destsf:0});
  run(null,{api_destsf:1});await f.progress.pending;assert.equal(f.progress.get(f.store,task,goal),0);
  run({api_gauge_type:1,api_required_defeat_count:5,api_defeat_count:4},{api_destsf:1});await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,goal),1);
});
test('S victories count only verifiable enemy groups and exclude nonqualifying named enemies',async t=>{
  const f=fixture(t,['Bd4','Bd5','Bd8','Bw2','Bw3','Bw5']),observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  const task=code=>f.task(code),count=code=>f.progress.get(f.store,task(code),task(code).goals[0]);
  const send=(path,body,postBody={})=>observer.observe({path:'/kcsapi/'+path,body,postBody},f.store);
  send('api_req_map/start',{api_no:1},{api_deck_id:1,api_maparea_id:2,api_mapinfo_no:2});
  send('api_req_sortie/battle',{api_ship_ke:[1512,1513,1513,1530,1545,999999]});
  send('api_req_sortie/battleresult',{api_win_rank:'S'});send('api_req_sortie/battleresult',{api_win_rank:'S'});await f.progress.pending;
  for(const code of ['Bd4','Bw2','Bd8','Bw5'])assert.equal(count(code),1,code);
  for(const code of ['Bd5','Bw3'])assert.equal(count(code),2,code);
  send('api_req_map/next',{api_no:2});send('api_req_sortie/battle',{api_ship_ke:[1512,1513,1530]});
  send('api_req_sortie/battleresult',{api_win_rank:'A'});await f.progress.pending;
  assert.equal(count('Bd4'),1);assert.equal(count('Bd5'),2);assert.equal(count('Bd8'),1);
  send('api_req_map/next',{api_no:3});send('api_req_sortie/battleresult',{api_win_rank:'S'});await f.progress.pending;
  assert.equal(count('Bd5'),2,'missing enemy identity cannot invent sink counts');
});
test('partial victories record only the provable minimum of matching sunk enemies',async t=>{
  const f=fixture(t,['Bd5']),observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('Bd5'),goal=task.goals[0];
  const send=(path,body,postBody={})=>observer.observe({path:'/kcsapi/'+path,body,postBody},f.store);
  const start=node=>send('api_req_map/start',{api_no:node},{api_deck_id:1,api_maparea_id:2,api_mapinfo_no:2});
  // Four sunk out of five, of which two are non-transports, proves at least
  // two transports sunk. The battle packet confirms no enemy escort.
  start(1);send('api_req_sortie/battle',{api_ship_ke:[1513,1513,1513,1512,1530]});
  send('api_req_sortie/battleresult',{api_win_rank:'A',api_ship_id:[1513,1513,1513,1512,1530],api_dests:4});await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,goal),2);
  // A sunk target flagship is known even if the other kill identities are not.
  start(1);send('api_req_sortie/battle',{api_ship_ke:[1513,1512,1530]});
  send('api_req_sortie/battleresult',{api_win_rank:'B',api_ship_id:[1513,1512,1530],api_dests:1,api_destsf:1});await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,goal),3);
});
test('inconsistent or combined enemy observations never infer sink progress',async t=>{
  const f=fixture(t,['Bd5']),observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('Bd5'),goal=task.goals[0];
  const send=(path,body,postBody={})=>observer.observe({path:'/kcsapi/'+path,body,postBody},f.store);
  const start=()=>send('api_req_map/start',{api_no:1},{api_deck_id:1,api_maparea_id:2,api_mapinfo_no:2});
  start();send('api_req_sortie/battle',{api_ship_ke:[1513],api_ship_ke_combined:[1513]});send('api_req_sortie/battleresult',{api_win_rank:'S',api_ship_id:[1513]});
  start();send('api_req_sortie/battle',{api_ship_ke:[1513]});send('api_req_sortie/battleresult',{api_win_rank:'S',api_ship_id:[1512]});
  start();send('api_req_sortie/battleresult',{api_win_rank:'S',api_ship_id:[1513],api_dests:0});
  start();send('api_req_sortie/battleresult',{api_win_rank:'unknown',api_ship_id:[1513],api_dests:1});
  await f.progress.pending;assert.equal(f.progress.get(f.store,task,goal),0);
});
test('a staged practice task credits later sorties only after the observed practice stage',async t=>{
  const f=fixture(t,['P317']);f.store.questState.tasks[0].api_category=3;
  f.store.info.fleets[0].api_ship=[1,2,-1,-1,-1,-1];
  for(const id of [1,2]){f.store.info.ships[id]={api_ship_id:id,api_lv:80,api_slot:[]};f.store.const.$ships[id]={api_id:id,api_name:'test'+id,api_stype:2,api_ctype:38};}
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),task=f.task('P317'),practice=task.goals.find(g=>g.kind==='practice'),boss=task.goals.find(g=>g.map==='2-2');
  const send=(path,body,postBody={})=>observer.observe({path:'/kcsapi/'+path,body,postBody},f.store);
  const sortie=()=>{send('api_req_map/start',{api_no:3,api_bosscell_no:3},{api_deck_id:1,api_maparea_id:2,api_mapinfo_no:2});send('api_req_sortie/battleresult',{api_win_rank:'A'});};
  const exercise=()=>{send('api_req_practice/battle',{}, {api_deck_id:1});send('api_req_practice/battle_result',{api_win_rank:'S'});};
  await f.progress.correct(()=>({store:f.store,task}),[{key:practice.key,expected:0,value:3}],f.now());
  sortie();await f.progress.pending;assert.equal(f.progress.get(f.store,task,boss),0,'a local correction cannot prove completion of a prerequisite');
  for(let i=0;i<3;i++)exercise();await f.progress.pending;assert.equal(f.progress.get(f.store,task,practice),3);
  sortie();await f.progress.pending;assert.equal(f.progress.get(f.store,task,boss),1);
});
test('monthly latched practice objectives survive a day change only when fully achieved',async t=>{
  const f=fixture(t,['P318']);f.store.questState.tasks[0].api_category=3;
  let now=Date.parse('2026-11-02T10:00:00Z');const clock=()=>now,progress=new QuestProgress(f.dir,{now:clock});
  const task=f.task('P318'),goal=task.goals.find(g=>g.kind==='practice');
  await progress.increment(f.store,task,goal);await progress.increment(f.store,task,goal);
  now+=86400000;assert.equal(progress.get(f.store,task,goal),0,'unfinished daily attempts expire');
  for(let i=0;i<3;i++)await progress.increment(f.store,task,goal);
  now+=86400000;assert.equal(progress.get(f.store,task,goal),3);
  assert.equal(progress.getMany(f.store,[task]).get(`${task.id}:${goal.key}`),3);
  await progress.increment(f.store,task,goal);assert.equal(progress.get(f.store,task,goal),3,'later events do not reset a completed latch');
  now=Date.parse('2026-12-01T00:00:00Z');assert.equal(progress.get(f.store,task,goal),0,'the monthly task cycle still resets');
});
test('P318 equipment objective follows currently equipped unlocked instances',t=>{
  const f=fixture(t,['P318']);f.store.questState.tasks[0].api_category=3;
  const task=f.task('P318'),goal=task.goals.find(g=>g.kind==='equippedItems');
  f.store.info.equips={10:{api_slotitem_id:145,api_locked:0},11:{api_slotitem_id:145,api_locked:0},12:{api_slotitem_id:145,api_locked:1},13:{api_slotitem_id:145}};
  f.store.info.ships[1].api_slot=[10,12,13];f.store.info.ships[2]={api_slot:[11]};
  const count=()=>f.progress.get(f.store,task,goal);
  assert.equal(count(),2);assert.equal(f.progress.getMany(f.store,[task]).get(`${task.id}:${goal.key}`),2);
  f.store.info.equips[11].api_locked=1;assert.equal(count(),1,'locking an item immediately removes it');
  f.store.info.ships[1].api_slot=[];assert.equal(count(),0,'inventory alone is not an equipped instance');
  f.store.info.ships[2].api_slot_ex=10;assert.equal(count(),1,'expansion slots are included');
  delete f.store.info.equips;assert.equal(count(),0,'missing inventory is never treated as a match');
  assert.deepEqual(f.progress.records,{},'claim-time conditions are not persisted as historical progress');
});
test('missing evidence, unmet fleet requirements and unavailable tasks never mark progress',async t=>{
  const f=fixture(t,['B131','B2']),observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  const b=f.task('B2'),restricted=f.task('B131');
  observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:4},body:{api_no:2,api_bosscell_no:2}},f.store);
  observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},f.store);
  observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1},body:{api_no:2}},f.store);
  observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},f.store);
  await f.progress.pending;assert.equal(f.progress.get(f.store,restricted,restricted.goals[0]),0);assert.equal(f.progress.get(f.store,b,b.goals[0]),0);
});
test('unrelated game events skip quest-list derivation and active tasks are rechecked',async t=>{
  const f=fixture(t,['B2']),task=f.task('B2'),definition=catalog.find(row=>row.code==='B2'),observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  const prepared=[{task,definition,period:cycle(task.period,f.now())}],unreadable={...f.store};
  Object.defineProperty(unreadable,'questState',{get(){throw Error('unrelated event should not read task list');}});
  assert.doesNotThrow(()=>observer.record(unreadable,prepared,'expeditionReturn',()=>true));
  const stopped={...f.store,questState:{known:true,tasks:[{...f.store.questState.tasks[0],api_state:1}]}};
  observer.record(stopped,prepared,'bossWin',()=>true);await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,task.goals[0]),0);
});
test('hot reload preserves an in-progress 2-5 sortie and both eligible task goals',async t=>{
  const f=fixture(t,['B168','2610B3']);
  const ships=[[1,663,'矢矧改二',3],[2,701,'Johnston',2],[3,702,'Richard P.Leary',2],[4,703,'Indiana',9]];
  f.store.info.ships={};f.store.const.$ships={};
  for(const [id,masterId,name,type] of ships){f.store.info.ships[id]={api_ship_id:masterId,api_lv:80,api_slot:[]};f.store.const.$ships[masterId]={api_id:masterId,api_name:name,api_stype:type};}
  f.store.info.fleets[0].api_ship=[1,2,3,4,-1,-1];f.store.sortie={sortieMapId:'25',sortieStatus:[true,false,false,false],currentNode:1,bossSpot:15,combinedFlag:0};
  const original=new QuestProgressObserver({progress:f.progress,now:f.now});
  original.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:2,api_mapinfo_no:5},body:{api_no:1,api_bosscell_no:15}},f.store);
  assert.deepEqual(original.sortie.prepared.map(row=>row.task.code).sort(),['2610B3','B168']);
  const handoff=original.snapshot(f.store),reloaded=new QuestProgressObserver({progress:f.progress,now:f.now});
  assert(reloaded.restore(handoff,f.store));assert.equal(reloaded.sortie.map,'2-5');
  reloaded.observe({path:'/kcsapi/api_req_map/next',body:{api_no:15,api_bosscell_no:15,api_event_id:5}},f.store);
  reloaded.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},f.store);
  await f.progress.pending;
  for(const code of ['B168','2610B3']){const task=f.task(code),goal=task.goals.find(goal=>goal.label.includes('2-5'));assert.equal(f.progress.get(f.store,task,goal),1,code);}
});
test('hot reload handoff is restricted to the same account, active voyage and recent context',async t=>{
  const f=fixture(t,['B2']);f.store.sortie={sortieMapId:'11',sortieStatus:[true,false,false,false],currentNode:1,bossSpot:2,combinedFlag:0};
  const original=new QuestProgressObserver({progress:f.progress,now:f.now});
  original.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1},body:{api_no:1,api_bosscell_no:2}},f.store);
  const handoff=original.snapshot(f.store),make=now=>new QuestProgressObserver({progress:f.progress,now});
  const other={...f.store,info:{...f.store.info,basic:{api_member_id:2}}};assert.equal(make(f.now).restore(handoff,other),false);
  assert.equal(make(()=>f.now()+30001).restore(handoff,f.store),false);
  const wrongMap={...f.store,sortie:{...f.store.sortie,sortieMapId:'12'}},wrongFleet={...f.store,sortie:{...f.store.sortie,sortieStatus:[false,true,false,false]}};
  const a=make(f.now),b=make(f.now);a.restore(handoff,wrongMap);b.restore(handoff,wrongFleet);assert.equal(a.sortie,null);assert.equal(b.sortie,null);
  const advanced={...f.store,sortie:{...f.store.sortie,currentNode:2}};const c=make(f.now);assert(c.restore(handoff,advanced));assert.equal(c.sortie.node,2);
  c.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},advanced);await f.progress.pending;
  const task=f.task('B2');assert.equal(f.progress.get(f.store,task,task.goals[0]),1);
  const consumed=c.snapshot(advanced),again=make(f.now);again.restore(consumed,advanced);
  again.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},advanced);await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,task.goals[0]),1,'a result already consumed before reload is not recorded twice');
});
test('a matching poi battle result received during reload is recovered once',async t=>{
  const f=fixture(t,['B2']);let now=f.now();f.store.sortie={sortieMapId:'11',sortieStatus:[true,false,false,false],currentNode:2,bossSpot:2,combinedFlag:0};
  const original=new QuestProgressObserver({progress:f.progress,now:()=>now});
  original.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1},body:{api_no:2,api_bosscell_no:2}},f.store);
  const handoff=original.snapshot(f.store);now+=1000;
  const result={valid:true,combined:false,map:11,mapCell:2,time:now-100,rank:'S',boss:true};
  for(const change of [{map:12},{mapCell:1},{time:f.now()-1},{combined:true},{boss:undefined}]){
    const testStore={...f.store,battle:{result:{...result,...change}}},observer=new QuestProgressObserver({progress:f.progress,now:()=>now});
    observer.restore(handoff,testStore);await f.progress.pending;assert.equal(f.progress.get(f.store,f.task('B2'),f.task('B2').goals[0]),0);
  }
  const store={...f.store,battle:{result}},reloaded=new QuestProgressObserver({progress:f.progress,now:()=>now});
  assert(reloaded.restore(handoff,store));await f.progress.pending;const task=f.task('B2');
  assert.equal(f.progress.get(f.store,task,task.goals[0]),1);assert.equal(reloaded.sortie.consumed,true);
  reloaded.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},store);await f.progress.pending;
  assert.equal(f.progress.get(f.store,task,task.goals[0]),1);
});
test('hot reload preserves a matching active expedition departure',async t=>{
  const f=fixture(t,['Dw2']);f.store.info.fleets[1].api_mission=[1,38,f.now()+60000];
  const original=new QuestProgressObserver({progress:f.progress,now:f.now});
  original.observe({path:'/kcsapi/api_req_mission/start',postBody:{api_deck_id:2,api_mission_id:38},body:{}},f.store);
  const reloaded=new QuestProgressObserver({progress:f.progress,now:f.now});assert(reloaded.restore(original.snapshot(f.store),f.store));
  reloaded.observe({path:'/kcsapi/api_req_mission/result',postBody:{api_deck_id:2},body:{api_clear_result:1}},f.store);await f.progress.pending;
  const task=f.task('Dw2');assert.equal(f.progress.get(f.store,task,task.goals[0]),1);
});
test('a directly observed boss event can identify the boss when the boss cell is absent',async t=>{
  const f=fixture(t,['B2']),observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  observer.observe({path:'/kcsapi/api_req_map/start',postBody:{api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1},body:{api_no:1}},f.store);
  observer.observe({path:'/kcsapi/api_req_map/next',body:{api_no:2,api_event_id:5}},f.store);
  observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S'}},f.store);await f.progress.pending;
  const task=f.task('B2');assert.equal(f.progress.get(f.store,task,task.goals[0]),1);
});

test('game-data cache accounts for and clears local quest progress',async t=>{
  const f=fixture(t,['B2']),{FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
  let reads=0;const service=new FleetAdvisorService({controller:{dispose(){}},getStore:()=>{reads++;return f.store;},storageDir:f.dir,now:f.now});
  const task=f.task('B2'),goal=task.goals[0];
  await service.questProgress.increment(f.store,task,goal);
  let status=await service.getComputationStatus();
  assert.equal(status.cache.gameData.files,2);
  assert.equal(status.cache.gameData.bytes,fs.statSync(service.questProgress.file).size+fs.statSync(service.questProgress.backup).size);
  assert.equal(service.getQuestGoalProgress(task,goal),1);
  const beforeReads=reads;assert.equal(service.getQuestGoalProgressForTasks([task]).get(`${task.id}:${goal.key}`),1);assert.equal(reads-beforeReads,1);
  status=await service.clearRecommendationCache('gameData');
  assert.equal(status.maintenance.failed,0);assert.equal(status.cache.gameData.files,0);
  assert.equal(service.getQuestGoalProgress(task,goal),0);
  await service.dispose();
});

test('first save seeds a backup, then corruption or a missing primary restores the previous complete record',async t=>{
  const f=fixture(t),account='a'.repeat(64),task=f.task('Bd7'),goal=task.goals[0];
  await f.progress.increment(f.store,task,goal);
  assert.deepEqual(fs.readFileSync(f.progress.file),fs.readFileSync(f.progress.backup));
  const snapshot={version:1,capturedAt:f.now(),complete:true,tasks:f.store.questState.tasks,claimedTaskIds:[]};
  await f.progress.saveQuestSnapshot(account,snapshot);
  const previous=fs.readFileSync(f.progress.file);
  await f.progress.increment(f.store,task,goal);
  assert.deepEqual(fs.readFileSync(f.progress.backup),previous);
  for(const damage of [Buffer.alloc(previous.length),'{"version":1,"records":[]}',null]){
    if(damage===null)fs.unlinkSync(f.progress.file);else fs.writeFileSync(f.progress.file,damage);
    const reopened=new QuestProgress(f.dir,{now:f.now});
    assert.equal(reopened.error,null);assert.equal(reopened.get(f.store,task,goal),1);
    assert.deepEqual(reopened.getQuestSnapshot(account),snapshot);
    await reopened.pending;assert.equal(reopened.lastError,null);
    assert.deepEqual(fs.readFileSync(reopened.file),previous);assert.deepEqual(fs.readFileSync(reopened.backup),previous);
  }
});

test('unreadable generations are preserved and a newer primary version is never downgraded',async t=>{
  const f=fixture(t),p=f.progress,task=f.task('Bd7'),goal=task.goals[0];
  for(const [primary,backup] of [['broken','truncated'],['{"version":2,"records":{}}','{"version":1,"records":{}}']]){
    fs.writeFileSync(p.file,primary);fs.writeFileSync(p.backup,backup);
    const reopened=new QuestProgress(f.dir);
    assert.match(reopened.error,/读取失败/);
    await assert.rejects(reopened.increment(f.store,task,goal),/读取失败/);
    assert.equal(fs.readFileSync(p.file,'utf8'),primary);assert.equal(fs.readFileSync(p.backup,'utf8'),backup);
  }
});

test('startup retries a temporarily locked primary and orders the next observation after repair',async t=>{
  const f=fixture(t),p=f.progress,task=f.task('Bd7'),goal=task.goals[0];
  await p.increment(f.store,task,goal);fs.writeFileSync(p.file,'broken');
  const rename=fs.promises.rename.bind(fs.promises);let attempts=0;
  t.mock.method(fs.promises,'rename',async(from,to)=>{
    if(to===p.file&&++attempts===1)throw Object.assign(Error('temporarily busy'),{code:'EPERM'});
    return rename(from,to);
  });
  const reopened=new QuestProgress(f.dir,{now:f.now});
  await reopened.increment(f.store,task,goal);
  assert.equal(attempts,3);assert.equal(reopened.get(f.store,task,goal),2);
  assert.equal(new QuestProgress(f.dir,{now:f.now}).get(f.store,task,goal),2);
});

test('a failed primary flush cannot publish unflushed progress or advance the in-memory count',async t=>{
  const f=fixture(t),p=f.progress,task=f.task('Bd7'),goal=task.goals[0];
  await p.increment(f.store,task,goal);
  const previous=fs.readFileSync(p.file),open=fs.promises.open.bind(fs.promises);
  const syncs=[];
  const mock=t.mock.method(fs.promises,'open',async(file,...args)=>{
    const handle=await open(file,...args);
    if(file.startsWith(p.file+'.')&&file.endsWith('.tmp')){
      const sync=handle.sync.bind(handle);
      handle.sync=async()=>{syncs.push(file);if(file.startsWith(p.backup+'.'))return sync();throw Error('simulated flush failure');};
    }
    return handle;
  });
  await assert.rejects(p.increment(f.store,task,goal),/flush failure/);mock.mock.restore();
  assert.equal(syncs.length,2);assert.equal(p.get(f.store,task,goal),1);
  assert.deepEqual(fs.readFileSync(p.file),previous);assert.deepEqual(fs.readFileSync(p.backup),previous);
  assert(!fs.readdirSync(f.dir).some(name=>name.endsWith('.tmp')));
  await p.increment(f.store,task,goal);assert.equal(p.get(f.store,task,goal),2);
});

test('quest writes do not evict unrelated data and explicit clearing cannot revive the backup',async t=>{
  const f=fixture(t),p=f.progress,task=f.task('Bd7'),goal=task.goals[0];
  fs.mkdirSync(p.root);
  const unrelated=path.join(p.root,'b'.repeat(64)+'.bin'),forensic=p.file+'.corrupt-test';
  fs.writeFileSync(unrelated,'old result');fs.utimesSync(unrelated,new Date(0),new Date(0));fs.writeFileSync(forensic,'damaged');
  await p.increment(f.store,task,goal);
  assert.equal(fs.readFileSync(unrelated,'utf8'),'old result');
  await p.clearCache();assert.equal(fs.existsSync(p.backup),false);assert.equal(fs.existsSync(p.file),false);
  assert.equal(new QuestProgress(f.dir).get(f.store,task,goal),0);assert.equal(fs.readFileSync(forensic,'utf8'),'damaged');
});

test('other task progress counts verified events, preserves unknown history and resets safely',async t=>{
  const f=fixture(t,[]),rows=require('../../data/quests/other.json').entries;
  const live=id=>{const q=rows.find(row=>row.id===id);return {api_no:id,api_title:q.title,api_category:q.category,api_state:2};};
  f.store.questState.tasks=[503,504,607,613,702].map(live);
  const task=id=>listOverviewQuests({state:f.store,now:f.now()}).tasks.find(q=>q.id===id);
  const count=id=>{const q=task(id);return f.progress.get(f.store,q,q.goals[0]);};
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now});
  const call=(path,postBody,api_data={},time)=>observer.observe({path:'/kcsapi/'+path,postBody,body:{api_result:1,api_data},time},f.store);
  assert.equal(task(607).goals[0].count,3,'inherited prerequisite is not shown as a fourth new action');
  call('api_req_nyukyo/start',{api_ship_id:1},{},1);
  call('api_req_nyukyo/start',{api_ship_id:1},{},1);
  call('api_req_hokyu/charge',{api_id_items:'1,2'},{},2);
  call('api_req_kousyou/createitem',{}, {api_get_items:[{api_slotitem_id:-1},{api_slotitem_id:2}]},3);
  call('api_req_kousyou/destroyitem2',{api_slotitem_ids:'11,12'},{},4);
  f.store.info.equips={13:{api_slotitem_id:100}};f.store.const.$equips={100:{api_name:'equipment',api_type:[0,0,1]}};
  observer.observeRequest({path:'/kcsapi/api_req_kousyou/destroyitem2',body:{api_slotitem_ids:'13'}},f.store);
  call('api_req_kousyou/destroyitem2',{api_slotitem_ids:'13'},{},5);
  call('api_req_kaisou/powerup',{}, {api_powerup_flag:0},6);
  call('api_req_kaisou/powerup',{}, {api_powerup_flag:1},7);
  await f.progress.pending;
  assert.deepEqual([503,504,607,613,702].map(count),[1,1,2,1,1]);
  const reopened=new QuestProgress(f.dir,{now:f.now});assert.equal(reopened.get(f.store,task(607),task(607).goals[0]),2);
  const previouslyActive=task(607);
  f.store.questState.tasks.find(row=>row.api_no===607).api_state=1;
  call('api_req_kousyou/createitem',{}, {api_get_items:[{api_slotitem_id:3}]},8);
  await f.progress.pending;
  assert.equal(f.progress.get(f.store,previouslyActive,previouslyActive.goals[0]),2,'inactive task does not advance');
});

function factoryFixture(t,codes,date){
  const f=fixture(t,[],date),{store,progress,now}=f;
  const definitions=[...catalog,...require('../../data/quests/factory.json').quests,...require('../../data/quests/other.json').entries];
  store.questState.tasks=codes.map(code=>{
    const q=definitions.find(q=>q.code===code||q.id===code);
    return {api_no:q.ids?.[0]??q.id,api_title:q.title,api_category:typeof q.category==='number'?q.category:11,api_state:2};
  });
  store.info.equips={};store.const.$equips={};
  const add=(id,master,type=0,level=0)=>{
    store.info.equips[id]={api_slotitem_id:master,api_locked:0,api_level:level};
    store.const.$equips[master]={api_type:[0,0,type]};
  };
  const observer=new QuestProgressObserver({progress,now}),path='/kcsapi/api_req_kousyou/destroyitem2';
  const request=ids=>observer.observeRequest({path,body:'api_slotitem_ids='+encodeURIComponent(ids)},store);
  const response=(ids,api_result=1)=>observer.observe({path,postBody:{api_slotitem_ids:ids},body:{api_result,api_data:{}}},store);
  const discard=async ids=>{request(ids);response(ids);await progress.pending;};
  const counts=code=>{
    const task=listOverviewQuests({state:store,now:now()}).tasks.find(q=>q.id===code||q.code===code);
    return task.goals.filter(g=>g.otherEvent==='destory_item').map(g=>progress.get(store,task,g));
  };
  return {...f,add,request,response,discard,counts};
}
test('F144 requires both unlocked five-tube torpedoes and the maxed third slot, then counts only ordinary four-tube items',async t=>{
  const {store,progress,add,request,response,discard,counts}=factoryFixture(t,['F144',613,638]);
  const ship=store.info.ships[1];ship.api_slot=[1,2,3];
  add(1,58);add(2,58);add(3,15,5,9);add(4,14,5);add(5,15,5);add(6,14,5);add(7,37,21);add(8,38,21);
  await discard('4');assert.deepEqual(counts('F144'),[0]);
  store.info.equips[3].api_level=10;store.info.equips[2].api_locked=1;
  await discard('4');assert.deepEqual(counts('F144'),[0]);
  store.info.equips[2].api_locked=0;ship.api_slot=[1,1,3];
  await discard('4');assert.deepEqual(counts('F144'),[0]);
  ship.api_slot=[1,2,3];request('4');response('4',0);response('4');
  await progress.pending;assert.deepEqual(counts('F144'),[0]);
  const before=counts(613)[0];request('4,5,6,7,8');
  store.info.equips={};response('8,7,6,5,4');response('4,5,6,7,8');await progress.pending;
  assert.deepEqual(counts('F144'),[2]);assert.deepEqual(counts(613),[before+1]);assert.deepEqual(counts(638),[2]);
});
test('F64 radar progress precedes equipment placement, Fy11 requires an Akizuki-class flagship and F137 checks ★0',async t=>{
  const {store,add,discard,counts}=factoryFixture(t,[672,1138,1159]);
  store.info.resources=[0,0,480,1300,4,0,16,0];
  add(1,120);add(2,12,12);add(3,13,13);add(4,176,48);add(5,176,48,1);add(6,19,6);
  await discard('1,2,3,4,5');assert.deepEqual(counts(672),[2]);assert.deepEqual(counts(1138),[0]);
  assert.deepEqual(counts(1159),[0,0,0,0]);
  store.const.$ships[1].api_ctype=54;await discard('1');assert.deepEqual(counts(1138),[1]);
  store.info.ships[1].api_ship_id=894;store.const.$ships[894]={api_id:894,api_name:'鳳翔改二'};
  await discard('4,5,6');assert.deepEqual(counts(1159),[1,0,0,1]);
});
test('seasonal factory objectives use the live title, class or exact item, and action-time flagship',async t=>{
  const h=factoryFixture(t,['2610F1','2610F2'],'2026-10-28T00:00:00Z');
  h.add(1,1,1);h.add(2,2,1);h.add(3,44,15);h.add(4,45,15);h.add(5,226,15);h.add(6,46,14);
  await h.discard('1,2,3,4,5,6');assert.deepEqual(h.counts('2610F1'),[2,0,0]);assert.deepEqual(h.counts('2610F2'),[1,1,1]);
  const f=factoryFixture(t,['2611F1','2611F2'],'2026-12-01T00:00:00Z');
  f.add(1,145,0,4);f.add(2,129);f.add(3,21);f.store.info.ships[1].api_slot=[1];
  const master=f.store.const.$ships[1];master.api_name='長波';
  await f.discard('2,3');assert.deepEqual(f.counts('2611F1'),[0]);assert.deepEqual(f.counts('2611F2'),[0]);
  f.store.info.ships[1].api_lv=100;await f.discard('2,3');assert.deepEqual(f.counts('2611F1'),[1]);
  master.api_name='飛龍改二';await f.discard('2,3');assert.deepEqual(f.counts('2611F2'),[1]);
  f.store.questState.tasks[1].api_state=1;await f.discard('3');f.store.questState.tasks[1].api_state=2;
  assert.deepEqual(f.counts('2611F2'),[1]);
});

test('F143 and reviewed factory goals count matched pre-discard items only after successful responses',async t=>{
  const f=fixture(t,[]),manual=require('../../data/quests/other-manual.json').entries[0],catalog=require('../../data/quests/other.json').entries;
  const live=q=>({api_no:q.id,api_title:q.title,api_category:q.category,api_state:2});
  const f33=catalog.find(q=>q.id===636),f10=catalog.find(q=>q.id===610),f21=catalog.find(q=>q.id===624);
  f.store.questState.tasks=[manual,f33,f10,f21].map(live);
  f.store.info.fleets[0].api_ship=[1,-1,-1,-1,-1,-1];
  f.store.info.ships[1].api_ship_id=42;f.store.const.$ships[42]={api_id:42,api_name:'北上改二'};
  f.store.info.resources=[1000,750,1000,1000,0,0,36,8];
  f.store.info.equips={11:{api_slotitem_id:100},12:{api_slotitem_id:100},13:{api_slotitem_id:101},14:{api_slotitem_id:102},15:{api_slotitem_id:37},16:{api_slotitem_id:38}};
  f.store.const.$equips={100:{api_name:'12.7cm連装高角砲',api_type:[0,0,4]},101:{api_name:'8cm高角砲',api_type:[0,0,4]},102:{api_name:'25mm三連装機銃',api_type:[0,0,21]},37:{api_name:'7.7mm機銃',api_type:[0,0,21]},38:{api_name:'12.7mm単装機銃',api_type:[0,0,21]}};
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),url='/kcsapi/api_req_kousyou/destroyitem2';
  const task=id=>listOverviewQuests({state:f.store,now:f.now()}).tasks.find(q=>q.id===id);
  const counts=id=>{const q=task(id);return q.goals.map(goal=>f.progress.get(f.store,q,goal));};
  const request=value=>observer.observeRequest({path:url,body:{api_slotitem_ids:value}},f.store);
  const response=(value,success=1)=>observer.observe({path:url,postBody:{api_slotitem_ids:value},body:{api_result:success,api_data:{}}},f.store);
  request('11,12,13,14,15,16');
  // poi may remove equipment from its live store before delivering the response.
  f.store.info.equips={};response('11,12,13,14,15,16');response('11,12,13,14,15,16');await f.progress.pending;
  assert.deepEqual(counts(1170),[2,1,1]);assert.deepEqual(counts(636),[1,1]);
  assert.deepEqual(counts(610),[1]);assert.deepEqual(counts(624),[6]);
  const reopened=new QuestProgress(f.dir,{now:f.now});assert.equal(reopened.get(f.store,task(1170),task(1170).goals[0]),2);
  f.store.info.equips={11:{api_slotitem_id:100}};
  f.store.const.$ships[42].api_name='北上改';request('11');response('11');await f.progress.pending;assert.deepEqual(counts(1170),[2,1,1]);
  f.store.const.$ships[42].api_name='北上改三';f.store.info.resources[7]=7;request('11');response('11');await f.progress.pending;assert.deepEqual(counts(1170),[2,1,1]);
  f.store.info.resources[7]=8;request('11');response('11',0);response('11');await f.progress.pending;assert.deepEqual(counts(1170),[2,1,1],'failed and unpaired responses do not count');
  request('11');f.store.info.basic.api_member_id=2;response('11');await f.progress.pending;
  f.store.info.basic.api_member_id=1;assert.deepEqual(counts(1170),[2,1,1],'account changes invalidate pending requests');
});

test('reviewed structured factory targets use per-item selectors and required resources',async t=>{
  const f=fixture(t,[]),entry=require('../../data/quests/other.json').entries.find(q=>q.id===676);
  f.store.questState.tasks=[{api_no:entry.id,api_title:entry.title,api_category:entry.category,api_state:2}];
  f.store.info.resources=[0,0,2400,0,0,0,0,0];f.store.info.equips={31:{api_slotitem_id:1},32:{api_slotitem_id:2},33:{api_slotitem_id:75}};
  f.store.const.$equips={1:{api_name:'主炮',api_type:[0,0,2]},2:{api_name:'副炮',api_type:[0,0,4]},75:{api_name:'ドラム缶(輸送用)',api_type:[0,0,30]}};
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),url='/kcsapi/api_req_kousyou/destroyitem2';
  const event=()=>{observer.observeRequest({path:url,body:{api_slotitem_ids:'31,32,33'}},f.store);observer.observe({path:url,postBody:{api_slotitem_ids:'31,32,33'},body:{api_result:1,api_data:{}}},f.store);};
  const task=()=>listOverviewQuests({state:f.store,now:f.now()}).tasks[0],counts=()=>task().goals.map(goal=>f.progress.get(f.store,task(),goal));
  f.store.info.resources[2]=2399;event();await f.progress.pending;assert.deepEqual(counts(),[0,0,0]);
  f.store.info.resources[2]=2400;event();await f.progress.pending;assert.deepEqual(counts(),[1,1,1]);
});

test('modernization objectives match target and consumed ships from the pre-operation snapshot',async t=>{
  const f=fixture(t,[]),entry=require('../../data/quests/other.json').entries.find(q=>q.id===714);
  f.store.questState.tasks=[{api_no:entry.id,api_title:entry.title,api_category:entry.category,api_state:2}];
  f.store.info.resources=[0,0,600,300];f.store.const.$ships={11:{api_stype:2},12:{api_stype:3}};
  f.store.info.ships={1:{api_ship_id:11},2:{api_ship_id:11},3:{api_ship_id:11},4:{api_ship_id:11}};
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),url='/kcsapi/api_req_kaisou/powerup';
  const request=()=>observer.observeRequest({path:url,body:{api_id:'1',api_id_items:'2,3,4'}},f.store);
  const response=flag=>observer.observe({path:url,postBody:{api_id:'1',api_id_items:'2,3,4'},body:{api_result:1,api_data:{api_powerup_flag:flag}}},f.store);
  const task=()=>listOverviewQuests({state:f.store,now:f.now()}).tasks[0],count=()=>f.progress.get(f.store,task(),task().goals[0]);
  f.store.info.ships[4].api_ship_id=12;request();response(1);await f.progress.pending;assert.equal(count(),0);
  f.store.info.ships[4].api_ship_id=11;request();delete f.store.info.ships[4];response(1);response(1);await f.progress.pending;assert.equal(count(),1);
  f.store.info.ships[4]={api_ship_id:11};request();response(0);await f.progress.pending;assert.equal(count(),1);
});

test('Mogami modernization counts only the specified class and materials, even before preparing resources',async t=>{
  const f=fixture(t,[]),entry=require('../../data/quests/other.json').entries.find(q=>q.id===718);
  f.store.questState.tasks=[{api_no:entry.id,api_title:entry.title,api_category:entry.category,api_state:2}];
  f.store.info.resources=[0,0,0,0];f.store.const.$ships={11:{api_stype:6,api_ctype:9},12:{api_stype:3,api_ctype:3},13:{api_stype:6,api_ctype:8}};
  f.store.info.ships={1:{api_ship_id:13},2:{api_ship_id:12},3:{api_ship_id:12},4:{api_ship_id:12}};
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),url='/kcsapi/api_req_kaisou/powerup';
  const event=()=>{observer.observeRequest({path:url,body:{api_id:'1',api_id_items:'2,3,4'}},f.store);
    observer.observe({path:url,postBody:{api_id:'1',api_id_items:'2,3,4'},body:{api_result:1,api_data:{api_powerup_flag:1}}},f.store);};
  const task=()=>listOverviewQuests({state:f.store,now:f.now()}).tasks[0],count=()=>f.progress.get(f.store,task(),task().goals[0]);
  event();await f.progress.pending;assert.equal(count(),0);f.store.info.ships[1].api_ship_id=11;
  event();await f.progress.pending;assert.equal(count(),1);
});

test('discard tracking checks preparation and aircraft proficiency from the observed operation',()=>{
  const {countDiscard}=require('../../src/domain/quests/other_discard'),{otherGoals}=require('../../src/domain/quests/other_goals');
  const reference={id:641,requirements:{objectives:[{event:'destory_item',label:'零式水上偵察機',count:{required:1},
    constraints:{op:'predicate',predicate:{kind:'equipment',selector:{masterIds:[25]}}}}],
    costs:[{operation:'discard',label:'零式水上偵察機',state:{proficiency:{exact:7}}},
      {kind:'equipment',operation:'consume',quantity:10,selector:{masterIds:[10]},state:{locked:false}}]}};
  const task={id:reference.id,otherReference:reference},goal=otherGoals(reference)[0];
  const inventory=Array.from({length:10},(_,i)=>({id:100+i,masterId:10,name:'12.7cm連装高角砲',locked:0}));
  const snapshot={items:[{masterId:25,name:'零式水上偵察機',type:10,proficiency:6}],inventory};
  assert.equal(countDiscard(task,goal,snapshot),0);snapshot.items[0].proficiency=7;assert.equal(countDiscard(task,goal,snapshot),1);
  snapshot.inventory.pop();assert.equal(countDiscard(task,goal,snapshot),0);
});

test('conversion discard requires the right flagship and an otherwise empty equipment layout',()=>{
  const {countDiscard}=require('../../src/domain/quests/other_discard');
  const task={id:620,otherReference:{requirements:{conditions:{op:'all',children:[]},
    objectives:[{constraints:{op:'predicate',predicate:{kind:'equipment',selector:{masterIds:[201]}}}}],
    costs:[{kind:'equipment',quantity:1,selector:{masterIds:[1]},state:{proficiency:{exact:7}},
      placement:{role:'secretary',slotIndex:0,only:true,shipSelector:{masterIds:[894]}}}]}}},goal={otherIndex:0};
  const snapshot={items:[{masterId:201,name:'紫電一一型',type:6}],inventory:[],resources:[0,0,0,0,0,0,50,0],
    useitems:{70:{api_count:1},104:{api_count:2}},fleet:[{masterId:894,slots:[{id:1,masterId:1,name:'零式艦戦21型(熟練)',proficiency:7,locked:1},null]}]};
  assert.equal(countDiscard(task,goal,snapshot),1);snapshot.fleet[0].slots[1]={id:2,name:'別の装備'};
  assert.equal(countDiscard(task,goal,snapshot),0);snapshot.fleet[0].slots[1]=null;snapshot.fleet[0].masterId=89;
  assert.equal(countDiscard(task,goal,snapshot),0);
});

test('factory prepared equipment must be unlocked, available, distinct and remain after the discard',async t=>{
  const f=fixture(t,[]),entry=require('../../data/quests/other.json').entries.find(q=>q.id===641);
  f.store.questState.tasks=[{api_no:entry.id,api_title:entry.title,api_category:entry.category,api_state:2}];
  f.store.info.airbase=[];f.store.info.ships[1].api_slot=[];
  f.store.info.equips={31:{api_slotitem_id:75,api_locked:0},32:{api_slotitem_id:37,api_locked:0},33:{api_slotitem_id:37,api_locked:0},
    34:{api_slotitem_id:19,api_locked:0},35:{api_slotitem_id:19,api_locked:0}};
  f.store.const.$equips={75:{api_name:'ドラム缶',api_type:[0,0,30]}};
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),url='/kcsapi/api_req_kousyou/destroyitem2';
  const event=()=>{observer.observeRequest({path:url,body:{api_slotitem_ids:'31'}},f.store);observer.observe({path:url,postBody:{api_slotitem_ids:'31'},body:{api_result:1,api_data:{}}},f.store);};
  const task=()=>listOverviewQuests({state:f.store,now:f.now()}).tasks[0],count=()=>f.progress.get(f.store,task(),task().goals[0]);
  f.store.info.equips[35].api_locked=1;event();await f.progress.pending;assert.equal(count(),0);
  f.store.info.equips[35].api_locked=0;f.store.info.ships[1].api_slot=[35];event();await f.progress.pending;assert.equal(count(),0);
  f.store.info.ships[1].api_slot=[];f.store.info.airbaseRelocations=[{itemId:35}];
  event();await f.progress.pending;assert.equal(count(),0);
  f.store.info.airbaseRelocations=[];event();await f.progress.pending;assert.equal(count(),1);
});

test('conditional F88 requires matching secretary equipment while claim-time items can be prepared later',async t=>{
  const f=fixture(t,[]),q=require('../../data/quests/other.json').entries.find(e=>e.id===620);
  f.store.questState.tasks=[{api_no:q.id,api_title:q.title,api_category:q.category,api_state:2}];
  f.store.info.fleets[0].api_ship=[1,-1,-1,-1,-1,-1];f.store.info.ships={1:{api_ship_id:594,api_lv:99,api_slot:[200,-1,-1,-1]}};
  f.store.const.$ships={594:{api_id:594,api_name:'赤城改二',api_stype:11,api_ctype:7},599:{api_id:599,api_name:'赤城改二戊',api_stype:11,api_ctype:7},
    553:{api_id:553,api_name:'伊勢改二',api_stype:10,api_ctype:2}};
  f.store.info.equips={200:{api_slotitem_id:342,api_alv:7,api_level:0,api_locked:0},201:{api_slotitem_id:52,api_locked:0},
    202:{api_slotitem_id:54,api_locked:0},203:{api_slotitem_id:16,api_locked:0}};
  f.store.const.$equips={52:{api_name:'流星改',api_type:[0,0,8]},54:{api_name:'彩雲',api_type:[0,0,9]},16:{api_name:'九七式艦攻',api_type:[0,0,8]}};
  f.store.info.resources=[0,2800,0,9000,0,0,0,0];f.store.info.useitems={70:{api_count:2}};f.store.info.airbase=[];
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),url='/kcsapi/api_req_kousyou/destroyitem2';
  const event=(ids='201,202,203')=>{observer.observeRequest({path:url,body:{api_slotitem_ids:ids}},f.store);observer.observe({path:url,postBody:{api_slotitem_ids:ids},body:{api_result:1,api_data:{}}},f.store);};
  const task=()=>listOverviewQuests({state:f.store,now:f.now()}).tasks[0],counts=()=>task().goals.map(goal=>f.progress.get(f.store,task(),goal));
  f.store.info.ships[1].api_ship_id=553;event();await f.progress.pending;assert.deepEqual(counts(),[0,0,0]);
  f.store.info.ships[1].api_ship_id=594;f.store.info.equips[200].api_alv=6;event();await f.progress.pending;assert.deepEqual(counts(),[0,0,0]);
  f.store.info.equips[200].api_alv=7;f.store.info.equips[200].api_locked=1;event();await f.progress.pending;assert.deepEqual(counts(),[0,0,0]);
  f.store.info.equips[200].api_locked=0;f.store.info.useitems[70].api_count=0;f.store.info.resources[1]=0;
  event();await f.progress.pending;assert.deepEqual(counts(),[1,1,1],'claim-time resources need not exist during a valid discard');
});

for(const [mid,name] of [[426,'吹雪改二'],[1040,'吹雪改三護(六式)']])
test('conditional F130 checks both secretary slots and accounts for batch discards with '+name,async t=>{
  const f=fixture(t,[]),q=require('../../data/quests/other.json').entries.find(e=>e.id===1148);
  f.store.questState.tasks=[{api_no:q.id,api_title:q.title,api_category:q.category,api_state:2}];
  f.store.info.fleets[0].api_ship=[1,-1,-1,-1,-1,-1];f.store.info.ships={1:{api_ship_id:mid,api_lv:99,api_slot:[301,302,-1,-1]}};
  f.store.const.$ships={[mid]:{api_id:mid,api_name:name,api_stype:2,api_ctype:12}};
  f.store.info.equips={301:{api_slotitem_id:120,api_locked:0,api_level:0},302:{api_slotitem_id:120,api_locked:0,api_level:0},
    303:{api_slotitem_id:120,api_locked:0},304:{api_slotitem_id:27,api_locked:0}};
  f.store.const.$equips={120:{api_name:'91式高射装置',api_type:[0,0,36]},27:{api_name:'13号対空電探',api_type:[0,0,12]}};
  f.store.info.resources=[0,0,0,0,0,0,16,4];f.store.info.airbase=[];
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),url='/kcsapi/api_req_kousyou/destroyitem2';
  const event=()=>{observer.observeRequest({path:url,body:{api_slotitem_ids:'303,304'}},f.store);observer.observe({path:url,postBody:{api_slotitem_ids:'303,304'},body:{api_result:1,api_data:{}}},f.store);};
  const task=()=>listOverviewQuests({state:f.store,now:f.now()}).tasks[0],counts=()=>task().goals.map(goal=>f.progress.get(f.store,task(),goal));
  f.store.info.ships[1].api_slot[1]=-1;event();await f.progress.pending;assert.deepEqual(counts(),[0,0]);
  f.store.info.ships[1].api_slot[1]=302;f.store.info.equips[302].api_locked=1;
  event();await f.progress.pending;assert.deepEqual(counts(),[1,1],'retained equipped items may be locked');
});

test('conditional F19 and F142 match remodeled families and required accompanying ships',async t=>{
  const f=fixture(t,[]),entries=require('../../data/quests/other.json').entries,quests=[623,1164].map(id=>entries.find(e=>e.id===id));
  f.store.questState.tasks=quests.map(q=>({api_no:q.id,api_title:q.title,api_category:q.id===1164?11:q.category,api_state:2}));
  f.store.const.$ships={83:{api_id:83,api_name:'赤城',api_aftershipid:'594'},594:{api_id:594,api_name:'赤城改二',api_stype:11},
    674:{api_id:674,api_name:'玉波',api_aftershipid:'1674'},1674:{api_id:1674,api_name:'玉波改',api_stype:2},
    485:{api_id:485,api_name:'藤波',api_aftershipid:'1485'},1485:{api_id:1485,api_name:'藤波改',api_stype:2},
    25:{api_id:25,api_name:'北上',api_aftershipid:'125'},125:{api_id:125,api_name:'北上改',api_stype:3}};
  f.store.info.ships={1:{api_ship_id:594,api_lv:90,api_slot:[]},2:{api_ship_id:1485,api_lv:90,api_slot:[]},3:{api_ship_id:125,api_lv:90,api_slot:[]}};
  f.store.info.fleets[0].api_ship=[1,2,3,-1,-1,-1];f.store.info.equips={10:{api_slotitem_id:16,api_locked:0},11:{api_slotitem_id:45,api_locked:0},
    20:{api_slotitem_id:65,api_locked:0},21:{api_slotitem_id:65,api_locked:0},22:{api_slotitem_id:65,api_locked:0},23:{api_slotitem_id:65,api_locked:0}};
  f.store.const.$equips={16:{api_name:'九七式艦攻',api_type:[0,0,8]},45:{api_name:'三式爆雷投射機',api_type:[0,0,15]}};
  f.store.info.resources=[0,0,0,0,0,0,0,0];f.store.info.useitems={94:{api_count:1}};f.store.info.airbase=[];
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),url='/kcsapi/api_req_kousyou/destroyitem2';
  const event=ids=>{observer.observeRequest({path:url,body:{api_slotitem_ids:ids}},f.store);observer.observe({path:url,postBody:{api_slotitem_ids:ids},body:{api_result:1,api_data:{}}},f.store);};
  const task=id=>listOverviewQuests({state:f.store,now:f.now()}).tasks.find(row=>row.id===id),count=id=>f.progress.get(f.store,task(id),task(id).goals[0]);
  event('10');await f.progress.pending;assert.equal(count(623),1);
  f.store.info.ships[1].api_ship_id=1674;f.store.info.fleets[0].api_ship[2]=-1;event('11');await f.progress.pending;assert.equal(count(1164),0);
  f.store.info.fleets[0].api_ship[2]=3;event('11');await f.progress.pending;assert.equal(count(1164),1);
});

test('F123 progress resets only after a successful secretary or first-slot change',async t=>{
  const f=fixture(t,[]),q=require('../../data/quests/other.json').entries.find(e=>e.id===1137),other=require('../../data/quests/other.json').entries.find(e=>e.id===604);
  f.store.questState.tasks=[q,other].map(row=>({api_no:row.id,api_title:row.title,api_category:row.category,api_state:2}));
  f.store.info.fleets[0].api_ship=[1,-1,-1,-1,-1,-1];f.store.info.ships[1].api_slot=[200,201];
  const task=id=>listOverviewQuests({state:f.store,now:f.now()}).tasks.find(q=>q.id===id),f123=task(1137),unrelated=task(604);
  await f.progress.increment(f.store,f123,f123.goals[0]);await f.progress.increment(f.store,unrelated,unrelated.goals[0]);
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),slot='/kcsapi/api_req_kaisou/slotset';
  const event=(path,body,success=1)=>{observer.observeRequest({path,body},f.store);observer.observe({path,postBody:body,body:{api_result:success,api_data:{}}},f.store);};
  const count=()=>f.progress.get(f.store,f123,f123.goals[0]);
  event(slot,{api_id:1,api_slot_idx:1,api_item_id:202});await f.progress.pending;assert.equal(count(),1);
  event(slot,{api_id:1,api_slot_idx:0,api_item_id:200});await f.progress.pending;assert.equal(count(),1);
  event(slot,{api_id:1,api_slot_idx:0,api_item_id:202},0);await f.progress.pending;assert.equal(count(),1);
  event(slot,{api_id:1,api_slot_idx:0,api_item_id:202});await f.progress.pending;assert.equal(count(),0);
  assert.equal(f.progress.get(f.store,unrelated,unrelated.goals[0]),1,'unrelated task records remain intact');
  await f.progress.increment(f.store,f123,f123.goals[0]);
  event('/kcsapi/api_req_hensei/change',{api_id:1,api_ship_idx:0,api_ship_id:2});await f.progress.pending;assert.equal(count(),0);
  await f.progress.increment(f.store,f123,f123.goals[0]);
  event('/kcsapi/api_req_kaisou/slot_deprive',{api_set_ship:2,api_set_idx:0,api_set_slot_kind:0,api_unset_ship:1,api_unset_idx:0,api_unset_slot_kind:0});
  await f.progress.pending;assert.equal(count(),0);
});

test('F58 accepts 日向改二 and F89 accepts the light-cruiser class with retained locked equipment',async t=>{
  const f=fixture(t,[]),entries=require('../../data/quests/other.json').entries,quests=[666,621].map(id=>entries.find(q=>q.id===id));
  f.store.questState.tasks=quests.map(q=>({api_no:q.id,api_title:q.title,api_category:q.category,api_state:2}));
  f.store.info.fleets[0].api_ship=[1,-1,-1,-1,-1,-1];
  f.store.const.$ships={554:{api_id:554,api_name:'日向改二',api_stype:10},70:{api_id:70,api_name:'北上改二',api_stype:4}};
  f.store.info.ships={1:{api_ship_id:554,api_lv:99,api_slot:[-1,-1,-1,200]}};
  f.store.info.equips={200:{api_slotitem_id:79,api_locked:0,api_level:10},201:{api_slotitem_id:75,api_locked:0},
    202:{api_slotitem_id:37,api_locked:1},203:{api_slotitem_id:49,api_locked:0}};
  f.store.const.$equips={75:{api_name:'ドラム缶(輸送用)',api_type:[0,0,30]},49:{api_name:'25mm単装機銃',api_type:[0,0,21]}};
  f.store.info.resources=[0,0,0,0,0,0,0,0];f.store.info.airbase=[];
  const observer=new QuestProgressObserver({progress:f.progress,now:f.now}),url='/kcsapi/api_req_kousyou/destroyitem2';
  const event=id=>{observer.observeRequest({path:url,body:{api_slotitem_ids:String(id)}},f.store);observer.observe({path:url,postBody:{api_slotitem_ids:String(id)},body:{api_result:1,api_data:{}}},f.store);};
  const task=id=>listOverviewQuests({state:f.store,now:f.now()}).tasks.find(q=>q.id===id),count=id=>f.progress.get(f.store,task(id),task(id).goals[0]);
  event(201);await f.progress.pending;assert.equal(count(666),1);
  f.store.info.ships[1]={api_ship_id:70,api_lv:99,api_slot:[202,-1,-1]};event(203);await f.progress.pending;assert.equal(count(621),1);
});

test('year-end exercises require both unlocked repair teams at battle start and keep earned wins after removal',async t=>{
  const f=fixture(t,['2612C1'],'2026-12-27T13:00:00Z'),{store,progress}=f;
  const {factoryGoalRows}=require('../../src/ui/models/quest_inventory_progress');
  store.questState.tasks[0].api_category=3;
  store.info.fleets[0].api_ship=[1,2];
  store.info.ships[1].api_slot=[101,102,103];
  store.info.ships[2]={api_ship_id:2,api_slot:[]};
  store.const.$ships[1].api_stype=1;
  store.const.$ships[2]={api_id:2,api_stype:1,api_name:'第二舰'};
  store.info.equips={101:{api_slotitem_id:42,api_locked:0},102:{api_slotitem_id:42,api_locked:1},103:{api_slotitem_id:42,api_locked:0}};
  const task=f.task('2612C1'),[equip,exercise]=task.goals;
  assert.equal(equip.key,undefined);assert.equal(exercise.count,4);
  assert.match(equip.label,/演习时第一舰队旗舰第1、2槽/);assert.match(exercise.label,/本日演习A胜以上/);
  const worn=()=>factoryGoalRows(equip,store)[0].inventory.count;
  assert.equal(worn(),1);
  let now=f.now();progress.now=()=>now;
  const observer=new QuestProgressObserver({progress,now:()=>now});
  const start=()=>observer.observe({path:'/kcsapi/api_req_practice/battle',postBody:{api_deck_id:1},body:{}},store);
  const finish=rank=>observer.observe({path:'/kcsapi/api_req_practice/battle_result',body:{api_win_rank:rank}},store);
  start();finish('S'); // second item locked
  store.info.equips[102].api_locked=0;assert.equal(worn(),2);
  store.info.ships[1].api_slot=[101,-1,103];start();
  store.info.ships[1].api_slot=[101,102,103];finish('A'); // too late
  start();finish('B');
  await progress.pending;
  assert.equal(progress.get(store,task,exercise),0);
  start();finish('A');start();finish('S');
  await progress.pending;
  assert.equal(progress.get(store,task,exercise),2);
  store.info.ships[1].api_slot=[-1,-1,103];assert.equal(worn(),0);
  assert.equal(progress.get(store,task,exercise),2);
  now+=86400000;assert.equal(progress.get(store,task,exercise),0);
});

test('year-end factory quests track separate discard categories and only accept confirmed scraps',async t=>{
  const codes=['2612F1','2612F2','2612F3'];
  const f=factoryFixture(t,codes,'2026-12-28T00:00:00Z');
  assert.deepEqual(f.store.questState.tasks.map(row=>row.api_no),[1121,1146,1147]);
  const types=[1,1,2,10,7,8,5,5,3,11,6,15,12];
  types.forEach((type,i)=>f.add(i+1,100+i,type));
  f.request('1,2');f.response('1,2',0);await f.progress.pending;
  assert.deepEqual(f.counts('2612F1'),[0,0,0]);
  await f.discard(types.map((_,i)=>i+1).join(','));
  assert.deepEqual(f.counts('2612F1'),[2,1,1]);
  assert.deepEqual(f.counts('2612F2'),[1,1,2]);
  assert.deepEqual(f.counts('2612F3'),[1,1,1]);
});

test('year-end patrol credits four independent bosses and ignores an ineligible flagship',async t=>{
  const f=fixture(t,['2612B5'],'2026-12-28T00:00:00Z'),{store,progress,now}=f;
  const live=store.questState.tasks[0];assert.equal(live.api_no,1024);live.api_category=10;
  const observer=new QuestProgressObserver({progress,now});
  store.info.fleets[0].api_ship=[1,2];
  store.info.ships[2]={api_ship_id:2,api_slot:[]};
  store.const.$ships[1]={api_id:1,api_name:'対馬改',api_stype:1};
  store.const.$ships[2]={api_id:2,api_name:'平戸改',api_stype:1};
  const boss=(area,map,rank)=>{observer.observe({path:'/kcsapi/api_req_map/start',
    postBody:{api_deck_id:1,api_maparea_id:area,api_mapinfo_no:map},body:{api_no:3,api_bosscell_no:3}},store);
    observer.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:rank}},store);};
  boss(1,3,'S');boss(1,3,'S');boss(1,5,'S');boss(2,1,'S');boss(3,1,'A');
  store.info.fleets[0].api_ship.reverse();boss(3,1,'S');
  await progress.pending;
  const task=f.task('2612B5');
  assert.deepEqual(task.goals.map(goal=>progress.get(store,task,goal)),[1,1,1,0]);
  store.info.fleets[0].api_ship=[3,1,2];
  store.info.ships[3]={api_ship_id:665,api_slot:[]};
  store.const.$ships[665]={api_id:665,api_name:'曙改二',api_stype:2};
  boss(3,1,'S');await progress.pending;
  assert.equal(progress.get(store,task,task.goals[3]),0);
  for(const id of [4,5]){
    store.info.ships[id]={api_ship_id:id,api_slot:[]};
    store.const.$ships[id]={api_id:id,api_name:'駆逐'+id,api_stype:2};
  }
  store.info.fleets[0].api_ship=[3,4,5];
  boss(3,1,'S');await progress.pending;
  assert.deepEqual(task.goals.map(goal=>progress.get(store,task,goal)),[1,1,1,1]);
});
