'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {completedSelection,applySelectionError}=require('../../src/ui/components/quest_selection');
const {setLocale}=require('../../src/shared/i18n');

test('application guard uses the completed selection and observed quest states',()=>{
 const completed=completedSelection(['B48','D1'],[{code:'B48',id:286,title:'任务甲'},{code:'D1',id:401,title:'任务乙'}]);
 const selected=['B48','D1'],state={known:true,complete:false,tasks:[{api_no:286,api_state:1,api_title:'任务甲'},{api_no:401,api_state:2,api_title:'任务乙'}]};
 assert.equal(applySelectionError(selected,completed,state),'还未接取预选任务【任务甲】，请先接取任务再尝试应用编成');
 assert.equal(applySelectionError(['D1'],completed,state),'','deselected tasks no longer block');
 state.tasks[1].api_state=1;assert.match(applySelectionError(selected,completed,state),/任务甲、任务乙/);
 state.tasks[0].api_state=2;state.tasks[1].api_state=3;assert.equal(applySelectionError(selected,completed,state),'');
 state.tasks=[];assert.match(applySelectionError(selected,completed,state),/尚未同步/);
 state.claimedTaskIds=[286,401];assert.equal(applySelectionError(selected,completed,state),'');
 assert.equal(applySelectionError(selected,[],{known:false}),'','a selection added after completion is not included');
 try{
  state.claimedTaskIds=[];state.tasks=[{api_no:286,api_state:1}];
  setLocale('ja');assert.match(applySelectionError(selected,completed,state),/任务甲.*受諾/);
  setLocale('zh-TW');assert.match(applySelectionError(selected,completed,state),/尚未接取預選任務【任务甲】/);
 }finally{setLocale('zh-CN');}
});
