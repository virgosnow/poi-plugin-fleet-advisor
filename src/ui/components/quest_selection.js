'use strict';
const quests=require('../../../data/quests/requirements.json').quests;
const limited=require('../../../data/quests/limited');
const {t,registerCatalog}=require('../../shared/i18n');
registerCatalog('ja',{
  '还未接取预选任务【{names}】，请先接取任务再尝试应用编成':'選択した任務【{names}】をまだ受諾していません。任務を受諾してから編成を適用してください',
  '预选任务【{names}】的状态尚未同步，请刷新任务后再尝试应用编成':'選択した任務【{names}】の状態が未同期です。任務を更新してから編成を適用してください'
});
registerCatalog('zh-TW',{
  '还未接取预选任务【{names}】，请先接取任务再尝试应用编成':'尚未接取預選任務【{names}】，請先接取任務再嘗試套用編成',
  '预选任务【{names}】的状态尚未同步，请刷新任务后再尝试应用编成':'預選任務【{names}】的狀態尚未同步，請重新整理任務後再嘗試套用編成'
});
const idsByCode=new Map();
for(const quest of [...quests,...limited.flatMap(event=>event.quests)]){
  if(!quest.code)continue;
  const ids=idsByCode.get(quest.code)||new Set();
  for(const id of quest.ids||[])ids.add(Number(id));
  idsByCode.set(quest.code,ids);
}
// A missing or partial quest page is not proof of a completed task. A direct
// claim or a fully synchronized list can establish a selection is no longer available.
function withoutClaimed(selected,questState){
  if(!selected.length||!questState?.known)return selected;
  const claimed=new Set((questState.claimedTaskIds||[]).map(Number));
  const complete=questState.complete===true&&Array.isArray(questState.tasks);
  if(!claimed.size&&!complete)return selected;
  const live=complete?new Set(questState.tasks.map(task=>Number(task?.api_no))):null;
  const kept=selected.filter(code=>{
    const unknown=String(code).match(/^P-unknown-(\d+)$/);
    const ids=unknown?[Number(unknown[1])]:[...(idsByCode.get(code)||[])];
    return !ids.some(id=>claimed.has(id))&&!(live&&ids.length&&!ids.some(id=>live.has(id)));
  });
  return kept.length===selected.length?selected:kept;
}
function completedSelection(codes,tasks){
  return codes.map(code=>tasks.find(task=>task.code===code)).filter(Boolean)
    .map(task=>({code:task.code,id:Number(task.id),title:task.title||task.code}));
}
// Only a positively observed available task is called unaccepted; a missing
// partial observation must not be mistaken for an unaccepted task.
function applySelectionError(selected,completed,questState){
  const current=new Set(withoutClaimed(selected,questState)),missing=[],unknown=[];
  const rows=questState?.known===true&&Array.isArray(questState.tasks)?questState.tasks:[];
  for(const task of completed){
    if(!current.has(task.code))continue;
    const live=rows.find(row=>Number(row?.api_no)===task.id),state=Number(live?.api_state),title=live?.api_title||task.title||task.code;
    if(state===1)missing.push(title);
    else if(![2,3].includes(state))unknown.push(title);
  }
  return missing.length?t('还未接取预选任务【{names}】，请先接取任务再尝试应用编成',{names:missing.join('、')}):
    unknown.length?t('预选任务【{names}】的状态尚未同步，请刷新任务后再尝试应用编成',{names:unknown.join('、')}):'';
}
module.exports={withoutClaimed,completedSelection,applySelectionError};
