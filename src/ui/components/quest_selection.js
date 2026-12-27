'use strict';
const quests=require('../../../data/quests/requirements.json').quests;
const limited=require('../../../data/quests/limited');
const factory=require('../../../data/quests/factory.json').quests;
const {findDefinition}=require('../../domain/quests/quest_requirements');
const {t,registerCatalog}=require('../../shared/i18n');
registerCatalog('ja',{
  '还未接取预选任务【{names}】，请先接取任务再尝试应用编成':'選択した任務【{names}】をまだ受諾していません。任務を受諾してから編成を適用してください',
  '预选任务【{names}】的状态尚未同步，请刷新任务后再尝试应用编成':'選択した任務【{names}】の状態が未同期です。任務を更新してから編成を適用してください'
});
registerCatalog('zh-TW',{
  '还未接取预选任务【{names}】，请先接取任务再尝试应用编成':'尚未接取預選任務【{names}】，請先接取任務再嘗試套用編成',
  '预选任务【{names}】的状态尚未同步，请刷新任务后再尝试应用编成':'預選任務【{names}】的狀態尚未同步，請重新整理任務後再嘗試套用編成'
});
const idsByCode=new Map(),codesById=new Map(),definitionsByCode=new Map(),definitionsById=new Map();
for(const quest of [...quests,...factory,...limited.flatMap(event=>event.quests)]){
  if(!quest.code)continue;
  const definitions=definitionsByCode.get(quest.code)||[];definitions.push(quest);definitionsByCode.set(quest.code,definitions);
  const ids=idsByCode.get(quest.code)||new Set();
  for(const raw of quest.ids||[]){
    const id=Number(raw);ids.add(id);
    const matches=definitionsById.get(id)||[];matches.push(quest);definitionsById.set(id,matches);
    const codes=codesById.get(id)||new Set();codes.add(quest.code);codesById.set(id,codes);
  }
  idsByCode.set(quest.code,ids);
}
const plain=value=>String(value||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
const unknownId=code=>String(code).match(/^P-unknown-([1-9]\d*)$/)?.[1];
const idsFor=code=>unknownId(code)?[Number(unknownId(code))]:[...(idsByCode.get(code)||[])];
// Claims may persist across reset days. Only a uniquely defined one-time task
// can be identified by a bare historical claim ID; live rows take precedence.
function safelyClaimed(code,state){
  if(!state?.known)return false;
  const definitions=definitionsByCode.get(code)||[];
  if(definitions.length!==1||!['once','单次'].includes(definitions[0].period))return false;
  const ids=idsFor(code),claimed=new Set((state.claimedTaskIds||[]).map(Number));
  if(!ids.length||!ids.every(id=>claimed.has(id)))return false;
  if(ids.some(id=>(state.tasks||[]).some(row=>Number(row?.api_no)===id)))return false;
  return ids.every(id=>unknownId(code)?!codesById.has(id):codesById.get(id)?.size===1);
}
// Even a complete list cannot prove why a selection is absent.
function withoutClaimed(selected,questState){
  if(!selected.length||!questState?.known)return selected;
  const kept=selected.filter(code=>!safelyClaimed(code,questState));
  return kept.length===selected.length?selected:kept;
}
// The observer's session stream is volatile. A watermark is meaningful only
// with both its account and session; never substitute persisted claimed IDs.
function claimWatermark(claimEvents){
  const {accountKey,sessionId,seq}=claimEvents||{};
  return typeof accountKey==='string'&&accountKey.length>0&&
    typeof sessionId==='string'&&sessionId.length>0&&Number.isSafeInteger(seq)&&seq>=0?
    {accountKey,sessionId,seq}:null;
}
// Call once for every actual selection change, including deselection. Keep the
// returned Map in a ref, outside React state updater functions. An unavailable
// watermark is retained as null, not silently replaced on a later render.
function updateClaimBaselines(previous,selected,claimEvents){
  const old=previous instanceof Map?previous:new Map(),next=new Map(),mark=claimWatermark(claimEvents);
  for(const code of selected)next.set(code,old.has(code)?old.get(code):mark&&{...mark});
  return next;
}
// Pure/read-only, suitable for both rendering and async checks. Missing or
// malformed evidence must not convert an old selection into a fresh claim.
function withoutFreshClaims(selected,questState,baselines){
  if(!selected.length||questState?.known!==true||!Array.isArray(questState.tasks)||!(baselines instanceof Map))return selected;
  const evidence=questState.claimEvents,mark=claimWatermark(evidence);
  if(!mark||!Array.isArray(evidence.events))return selected;
  const seen=new Set();
  for(const event of evidence.events){
    if(!Number.isSafeInteger(event?.seq)||event.seq<=0||event.seq>mark.seq||seen.has(event.seq)||
      !Number.isSafeInteger(event.taskId)||event.taskId<=0)return selected;
    seen.add(event.seq);
  }
  const kept=selected.filter(code=>{
    const baseline=claimWatermark(baselines.get(code));
    if(!baseline||baseline.accountKey!==mark.accountKey||baseline.sessionId===mark.sessionId&&baseline.seq>mark.seq)return true;
    const since=baseline.sessionId===mark.sessionId?baseline.seq:0;
    const definitions=definitionsByCode.get(code)||[],ids=idsFor(code);
    if(definitions.length===1&&!ids.length&&definitions[0].requireTitleMatch){
      // A bare number cannot establish a claim for a title-only quest.
      return baseline.sessionId!==mark.sessionId||!evidence.events.some(event=>event.seq>since&&
        event.questCode===code&&!questState.tasks.some(row=>Number(row?.api_no)===event.taskId));
    }
    if(definitions.length!==1||!ids.length||ids.some(id=>questState.tasks.some(row=>Number(row?.api_no)===id)))return true;
    return !evidence.events.some(event=>{
      const matches=definitionsById.get(event.taskId)||[];
      if(event.seq<=since||!ids.includes(event.taskId)||!matches.includes(definitions[0]))return false;
      // The observer resolves ambiguous IDs against the pre-claim title and
      // category. A bare ID still only identifies one non-title-sensitive task.
      if(event.questCode===code&&baseline.sessionId===mark.sessionId)return true;
      // Preserve the established bare-ID behavior across observer sessions,
      // but never ignore an explicitly different identity.
      return matches.length===1&&!definitions[0].requireTitleMatch&&
        (event.questCode===undefined||event.questCode===code);
    });
  });
  return kept.length===selected.length?selected:kept;
}
function completedSelection(codes,tasks){
  return codes.map(code=>tasks.find(task=>task.code===code)).filter(Boolean)
    .map(task=>({code:task.code,id:Number(task.id),title:task.title||task.code}));
}
// Re-resolve every current selection against the live snapshot, not just the
// selection that happened to be included in the earlier recommendation.
function applySelectionError(selected,completed,questState){
  if(!selected.length)return '';
  const missing=[],unknown=[],now=Date.now();
  const rows=questState?.known===true&&Array.isArray(questState.tasks)?questState.tasks:[];
  for(const code of selected){
    if(safelyClaimed(code,questState))continue;
    const id=unknownId(code),ids=idsFor(code);
    const candidates=rows.filter(row=>ids.length?ids.includes(Number(row?.api_no)):findDefinition(row,now)?.code===code);
    const classified=candidates.map(row=>{
      const category=Number(row.api_category);
      const validCategory=row.api_category==null||[2,3,4,6,8,9,10,11].includes(category);
      const definition=validCategory?findDefinition(row,now):null;
      return {row,definition,match:id?category===3&&!definition:definition?.code===code};
    });
    const matches=classified.filter(item=>item.match).map(item=>item.row);
    const ambiguous=classified.some(item=>!item.match&&!item.definition);
    const previous=(completed||[]).find(task=>task.code===code);
    const title=plain(matches.length===1?matches[0].api_title:'')||plain(previous?.title)||code;
    // A different positively identified task is not a match. An unresolved
    // candidate, or multiple matches for this code, makes identity ambiguous.
    if(matches.length!==1||ambiguous){unknown.push(title);continue;}
    const state=Number(matches[0].api_state);
    if(state===1)missing.push(title);
    else if(![2,3].includes(state))unknown.push(title);
  }
  return missing.length?t('还未接取预选任务【{names}】，请先接取任务再尝试应用编成',{names:missing.join('、')}):
    unknown.length?t('预选任务【{names}】的状态尚未同步，请刷新任务后再尝试应用编成',{names:unknown.join('、')}):'';
}
module.exports={withoutClaimed,updateClaimBaselines,withoutFreshClaims,completedSelection,applySelectionError};
