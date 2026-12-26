'use strict';
require('../../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict'),fixture=require('../../helpers/workbench_fixture');
const {listPracticeQuests,countPracticeQuests,resolvePracticeCodes}=require('../../../src/domain/quests/practice_quests');
test('practice tasks show observed entries, known conditions, periods and unknown tasks honestly',()=>{
 const state=fixture(),questState={known:true,complete:true,tasks:[
  {api_no:330,api_category:3,api_state:2,api_title:'空母機動部隊、演習始め！'},
  {api_no:999999,api_category:3,api_state:1,api_title:'未收录',api_detail:'<b>演習</b> 任務',api_label_type:2},
  {api_no:330,api_category:3,api_state:2}, {api_no:342,api_category:3,api_state:3}, {api_no:400,api_category:4,api_state:2}
 ]};
 const answer=listPracticeQuests({state,slots:[],deckId:1,questState});assert.equal(answer.tasks.length,3);
 assert.equal(answer.tasks[0].code,'P342');assert.equal(answer.tasks[0].state,3);
 assert.equal(answer.tasks[1].code,'P330');assert.equal(answer.tasks[1].period,'quarterly');assert.equal(answer.tasks[1].supported,true);
 assert.equal(answer.tasks[1].status,'unmet');assert.match(answer.tasks[1].goals[0].label,/演习胜利 4次/);
 assert.match(answer.tasks[1].goals[0].key,/^[a-f0-9]{64}$/);
 assert.equal(answer.tasks[2].code,'P-unknown-999999');assert.equal(answer.tasks[2].status,'unknown');assert.equal(answer.tasks[2].supported,false);assert.equal(answer.tasks[2].goals[0].label,'目标条件待确认');
 assert.deepEqual(countPracticeQuests({questState}),{status:'ready',count:3});assert.equal(countPracticeQuests({questState:{...questState,complete:false}}).status,'unknown');
 assert.throws(()=>resolvePracticeCodes(['P-unknown-999999']),/尚未收录/);
});
test('current practice quest catalog contains reviewed definitions for observed tasks',()=>{
 const ids=[302,303,319,323,324,325,327,328,330,332,333,334,335,336,337,338,342,344,345,346,348,350,353,354,355,356,357,360,362,364,365,366,368,371,373,375,377];
 for(const id of ids){const q=resolvePracticeCodes(['P'+id])[0];assert(q.fleet&&q.goals.length,id);}
});
test('seasonal practice quests match both their recycled IDs and live titles',()=>{
 const state=fixture(),questState={known:true,tasks:[{api_no:313,api_category:3,api_state:2,api_title:'秋季大演習'},
   {api_no:326,api_category:3,api_state:2,api_title:'其他限时演习'}]};
 const tasks=listPracticeQuests({state,questState}).tasks;
 assert.equal(tasks[0].code,'P313');assert.equal(tasks[0].period,'limited');assert.match(tasks[0].goals[0].label,/胜利 8次/);
 assert.equal(tasks[1].code,'P-unknown-326');assert.equal(tasks[1].supported,false);
});
test('new preparation practices match both game IDs and exact titles within their event',()=>{
 const {findDefinition}=require('../../../src/domain/quests/quest_requirements');
 const event=require('../../fixtures/quests/2026-saury-preparation.json');
 const now=Date.parse('2026-11-12T12:00:00+09:00');
 for(const quest of event.quests){
  const live={api_no:quest.ids[0],api_category:3,api_state:2,api_title:quest.title};
  assert.equal(findDefinition(live,now)?.code,quest.code);
  assert.equal(findDefinition({...live,api_category:2},now),null);
  assert.equal(findDefinition({...live,api_no:0},now),null);
  assert.equal(findDefinition({...live,api_title:quest.title+'其他'},now),null);
  assert.equal(findDefinition(live,Date.parse('2026-11-10T12:00:00+09:00')),null);
  assert.equal(resolvePracticeCodes([quest.code],now)[0].code,quest.code);
 }
});
test('new preparation practice requirements enforce the named ships and flagship',()=>{
 const now=Date.parse('2026-11-12T12:00:00+09:00'),names=['曙改','天霧改二','村雨改二','熊野丸改','秋月改二','照月改','秋雲改二'];
 const state={const:{$ships:{}},info:{ships:{}}};names.forEach((name,i)=>{const id=i+1;state.const.$ships[id]={api_id:id,api_name:name,api_stype:2,api_ctype:i===4||i===5?54:1};state.info.ships[id]={api_id:id,api_ship_id:id};});
 const event=require('../../fixtures/quests/2026-saury-preparation.json'),read=(code,ids)=>{
  const q=event.quests.find(q=>q.code===code),questState={known:true,tasks:[{api_no:q.ids[0],api_category:3,api_state:2,api_title:q.title}]};
  return listPracticeQuests({state,slots:ids.map(id=>({id})),questState,now}).tasks[0];};
 assert.equal(read('2611C1',[5,6,7]).status,'met');assert.equal(read('2611C1',[5,6,1]).status,'unmet');
 const pass=read('2611C2',[1,2,3,4]);assert.equal(pass.status,'met');assert.equal(pass.goals[0].rankMin,'S');assert.equal(pass.goals[0].count,3);
 assert.equal(read('2611C2',[5,1,2,3,4]).status,'unmet');assert.equal(read('2611C2',[1,2,3,5]).status,'unmet');
});
test('saury preparation practice switches the eligible ships after the November update',()=>{
 const {findDefinition}=require('../../../src/domain/quests/quest_requirements');
 const oldTime=Date.parse('2026-11-23T12:00:00+09:00'),newTime=Date.parse('2026-11-25T12:00:00+09:00');
 const old=resolvePracticeCodes(['2611C2'],oldTime)[0],current=resolvePracticeCodes(['2611C2'],newTime)[0];
 const names=quest=>quest.fleet.allOf.map(rule=>rule.selector.anyOf.map(x=>x.name));
 assert(names(old).every(group=>group.includes('Ranger')&&!group.includes('しまね丸')));
 const expected=['しまね丸','熊野丸','山汐丸','Béarn','狭霧','天霧','村雨','夕立改二','敷波','大潮','曙'];
 assert(names(current).every(group=>JSON.stringify(group)===JSON.stringify(expected)));
 const live={api_no:386,api_category:3,api_state:2,api_title:current.title};
 assert.deepEqual(names(findDefinition(live,oldTime)),names(old));assert.deepEqual(names(findDefinition(live,newTime)),names(current));
 const shipNames=['しまね丸','熊野丸','山汐丸','夕立改二','夕立改','自由舰','Béarn','狭霧','敷波'];
 const state={const:{$ships:{}},info:{ships:{}}};shipNames.forEach((name,i)=>{const id=i+1;state.const.$ships[id]={api_id:id,api_name:name,api_stype:2};state.info.ships[id]={api_id:id,api_ship_id:id};});
 const read=ids=>listPracticeQuests({state,slots:ids.map(id=>({id})),questState:{known:true,tasks:[live]},now:newTime}).tasks[0];
 assert.equal(read([1,2,3,4]).status,'met');assert.equal(read([1,2,3,5]).status,'unmet');
 assert.equal(read([6,1,2,3,4]).status,'unmet');assert.equal(read([7,8,9,4]).status,'met');
 assert.equal(read([1,2,3,4]).goals[0].rankMin,'S');assert.equal(read([1,2,3,4]).goals[0].count,3);
});
test('salt-grilled saury practice uses the current ship list, remodels and A-rank objective',()=>{
 const now=Date.parse('2026-11-30T12:00:00+09:00'),q=resolvePracticeCodes(['2611C3'],now)[0];
 const names=['自由舰','朧改','曙改二','漣改','夕立改','夕立改二','時雨改','時雨改二','時雨改三','平安丸改','Béarn'];
 const state={const:{$ships:{}},info:{ships:{}}};names.forEach((name,i)=>{const id=i+1;state.const.$ships[id]={api_id:id,api_name:name,api_stype:2};state.info.ships[id]={api_id:id,api_ship_id:id};});
 const live={api_no:369,api_category:3,api_state:2,api_title:q.title};
 const read=ids=>listPracticeQuests({state,slots:ids.map(id=>({id})),questState:{known:true,tasks:[live]},now}).tasks[0];
 assert.equal(read([1,2,3,4,6]).status,'met','flagship need not be a named ship');
 assert.equal(read([1,2,3,4,5]).status,'unmet','夕立 without 改二 is not enough');
 assert.equal(read([1,2,3,4,7]).status,'unmet','時雨改 is not enough');
 assert.equal(read([1,2,3,4,8]).status,'met');assert.equal(read([1,2,3,4,9]).status,'met');
 assert.equal(read([1,2,3,10,11]).status,'met');assert.equal(read([1,2,3,4,6]).goals[0].rankMin,'A');
 assert.equal(read([1,2,3,4,6]).goals[0].count,4);
 const {findDefinition}=require('../../../src/domain/quests/quest_requirements');
 assert.equal(findDefinition(live,now)?.code,'2611C3');assert.equal(findDefinition({...live,api_title:'其他任务'},now),null);
 assert.equal(findDefinition(live,Date.parse('2026-11-23T12:00:00+09:00')),null);
});
test('elite destroyer practice requires four eligible hulls at level 70 or above',()=>{
 const state={const:{$ships:{}},info:{ships:{}}};
 [30,38,30,38,18].forEach((ctype,i)=>{const id=i+1;state.const.$ships[id]={api_id:id,api_name:`驱逐${id}`,api_stype:2,api_ctype:ctype};state.info.ships[id]={api_id:id,api_ship_id:id,api_lv:70};});
 const questState={known:true,tasks:[{api_no:323,api_category:3,api_state:2}]};
 const read=ids=>listPracticeQuests({state,questState,slots:ids.map(id=>({id}))}).tasks[0].status;
 assert.equal(read([1,2,3,4]),'met');assert.equal(read([1,2,3,5]),'unmet');
 state.info.ships[4].api_lv=69;assert.equal(read([1,2,3,4]),'unmet');
});
test('Harusame annual practice requires her as flagship plus three distinct specified companions',()=>{
 const names=['春雨改二','村雨改二','夕立改二','五月雨改','白露改二','時雨改三','涼風改'];
 const state={const:{$ships:{}},info:{ships:{}}};
 names.forEach((name,i)=>{state.const.$ships[i+1]={api_id:i+1,api_name:name,api_stype:2};state.info.ships[i+1]={api_id:i+1,api_ship_id:i+1};});
 const questState={known:true,tasks:[{api_no:371,api_category:3,api_state:2,api_title:'春です！「春雨」、演習しますっ！'}]};
 const read=ids=>listPracticeQuests({state,questState,slots:ids.map(id=>({id}))}).tasks[0];
 assert.equal(read([1,2,3,4]).status,'met');assert.equal(read([2,1,3,4]).status,'unmet');
 assert.equal(read([1,2,3,7]).status,'unmet');assert.equal(read([1,4,5,6]).status,'met');
 assert.equal(read([1,2,3,4]).code,'P371');
});
test('multi-stage practice quests retain later sortie and consumable requirements',()=>{
 const state=fixture(),questState={known:true,tasks:[{api_no:317,api_category:3,api_state:2},
   {api_no:318,api_category:3,api_state:2},{api_no:376,api_category:3,api_state:1}]};
 const tasks=listPracticeQuests({state,questState}).tasks,task=id=>tasks.find(q=>q.id===id);
 assert.equal(task(317).code,'P317');assert.equal(task(317).supported,true);
 assert.equal(task(317).goals.length,5);assert.match(task(317).goals[0].label,/演习S胜 3次/);
 assert.match(task(317).goals[1].label,/演习完成后：2-2 Boss A胜以上/);
 assert(task(317).checks.some(check=>check.label==='第1舰队'));
 assert.equal(task(318).code,'P318');assert.match(task(318).goals[1].label,/战斗粮食 2件（领取时消耗）/);
 assert.equal(task(376).code,'P376');assert.equal(task(376).supported,true);
});
