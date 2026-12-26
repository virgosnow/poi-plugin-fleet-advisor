'use strict';
require('../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict');
const {completedSelection,applySelectionError,withoutClaimed}=require('../../src/ui/components/quest_selection');
const {setLocale}=require('../../src/shared/i18n');
const live=(id,state=2,extra={})=>({api_no:id,api_state:state,...extra});
const snapshot=tasks=>({known:true,complete:false,tasks});

test('application checks all currently selected quests rather than completed recommendation',()=>{
 const completed=completedSelection(['B48'],[{code:'B48',id:286,title:'任务甲'}]);
 const state=snapshot([live(286,2,{api_title:'任务甲'}),live(401,1,{api_title:'任务乙'})]);
 assert.match(applySelectionError(['B48','D1'],completed,state),/任务乙/);
 assert.equal(applySelectionError(['B48'],completed,state),'');
 state.tasks[1].api_state=3;assert.equal(applySelectionError(['B48','D1'],completed,state),'');
 state.tasks[0].api_state=1;state.tasks[1].api_state=1;
 assert.match(applySelectionError(['B48','D1'],completed,state),/任务甲、任务乙/);
 assert.match(applySelectionError(['D1'],[],{known:false}),/尚未同步/);
 assert.match(applySelectionError(['D1'],[],{known:true,complete:true,tasks:[]}),/尚未同步/);
 assert.match(applySelectionError(['unrecognized'],[],state),/尚未同步/);
});

test('multi-ID and reused IDs are resolved by live definition, title and category',()=>{
 const water='「水上反撃部隊」突入せよ!',other='「第十一駆逐隊」出撃せよ!';
 const row=live(267,2,{api_title:water,api_category:2}),alternate=live(266,2,{api_title:water,api_category:2});
 assert.equal(applySelectionError(['Bm7'],[],snapshot([row])),'');
 assert.match(applySelectionError(['B35'],[],snapshot([row])),/尚未同步/);
 assert.match(applySelectionError(['Bm7'],[],snapshot([{...row,api_title:other}])),/尚未同步/);
 assert.match(applySelectionError(['Bm7'],[],snapshot([{...row,api_title:'其他'}])),/尚未同步/);
 assert.match(applySelectionError(['Bm7'],[],snapshot([{...row,api_category:4}])),/尚未同步/);
 assert.equal(applySelectionError(['Bm7'],[],snapshot([alternate,{...row,api_title:other}])), '');
 assert.match(applySelectionError(['Bm7'],[],snapshot([alternate,row])),/尚未同步/);
 assert.match(applySelectionError(['Bm7'],[],snapshot([row,{...row}])),/尚未同步/);
 assert.equal(applySelectionError(['Bm7'],[],snapshot([{...row,api_category:undefined}])), '');
 assert.match(applySelectionError(['Bm7'],[],snapshot([{...row,api_title:undefined,api_category:undefined}])),/尚未同步/);
 assert.match(applySelectionError(['Bm7'],[],snapshot([alternate,{...row,api_title:'其他'}])),/尚未同步/);
});

test('limited event identity is accepted only in its active period',()=>{
 const quest=require('../fixtures/quests/2026-saury-preparation.json').quests[0];
 const row=live(quest.ids[0],2,{api_category:3,api_title:quest.title});
 const original=Date.now;
 try{
  Date.now=()=>Date.parse('2026-11-12T12:00:00+09:00');
  assert.equal(applySelectionError([quest.code],[],snapshot([row])),'');
  Date.now=()=>Date.parse('2026-11-10T12:00:00+09:00');
  assert.match(applySelectionError([quest.code],[],snapshot([row])),/尚未同步/);
 }finally{Date.now=original;}
});

test('unknown practice selection requires exact ID and practice category',()=>{
 assert.equal(applySelectionError(['P-unknown-999999'],[],snapshot([live(999999,2,{api_category:3})])),'');
 assert.match(applySelectionError(['P-unknown-999999'],[],snapshot([live(999999,1,{api_category:3,api_title:'<b>未知</b>演习'})])),/未知 演习/);
 for(const task of [live(999998,2,{api_category:3}),live(999999,2,{api_category:2}),live(999999,2)])
  assert.match(applySelectionError(['P-unknown-999999'],[],snapshot([task])),/尚未同步/);
 assert.match(applySelectionError(['P-unknown-368'],[],snapshot([live(368,2,{api_category:3})])),/尚未同步/);
});

test('claims are used only when identity is unambiguous and no live variant exists',()=>{
 const state={known:true,complete:false,tasks:[],claimedTaskIds:[286,267,999999]};
 assert.equal(applySelectionError(['B48'],[],state),'');
 assert.match(applySelectionError(['B35','Bm7','P-unknown-999999'],[],state),/尚未同步/);
 assert.deepEqual(withoutClaimed(['B48','B35','Bm7','P-unknown-999999'],state),['B35','Bm7','P-unknown-999999']);
 state.claimedTaskIds.push(368);
 assert.match(applySelectionError(['P368'],[],state),/尚未同步/);
 assert.deepEqual(withoutClaimed(['P368'],state),['P368']);
 state.tasks=[live(286,1,{api_title:'仍可接取'})];
 assert.match(applySelectionError(['B48'],[],state),/仍可接取/);
 assert.deepEqual(withoutClaimed(['B48'],state),['B48']);
});

test('localized errors preserve names and distinguish unknown from unaccepted',()=>{
 try{
  const state=snapshot([live(286,1,{api_title:'任务甲'})]);
  setLocale('ja');assert.match(applySelectionError(['B48'],[],state),/任务甲.*受諾/);
  setLocale('zh-TW');assert.match(applySelectionError(['B48'],[],state),/尚未接取預選任務【任务甲】/);
  assert.match(applySelectionError(['D1'],[],state),/狀態尚未同步/);
 }finally{setLocale('zh-CN');}
});
