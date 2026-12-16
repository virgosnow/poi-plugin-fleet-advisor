'use strict';
const {t}=require('../../shared/i18n');
const {canEditQuestGoal}=require('../../domain/quests/quest_overview');
const questDisplay=require('../i18n/quest_display');
const {isUpdatePaused}=require('../update_work');

module.exports=React=>function useQuestProgressEditor({enabled,getController,state}){
  const h=React.createElement,effect=React.useLayoutEffect||React.useEffect;
  const [edit,setEdit]=React.useState?React.useState(null):[null,()=>{}];
  const dialog=React.useRef?.(null);
  if(effect)effect(()=>{
    if(!enabled){setEdit(null);return;}
    const node=dialog.current,anchor=edit?.anchor;
    if(!node||!anchor)return;
    if(!node.open)node.showModal();
    const input=node.querySelector('input:not(:disabled)');input?.focus();input?.select();
    return ()=>{
      if(node.open)node.close();
      if(anchor.isConnected&&!anchor.closest('[hidden],[inert],[aria-hidden=true]'))anchor.focus({preventScroll:true});
    };
  },[enabled,edit?.anchor]);
  // Build the list only when the menu is used. A shared goal (multiple maps
  // or expeditions) has one key and one counter, regardless of its links.
  const action=(task,anchor)=>{
    if(!enabled||!getController?.()?.beginQuestProgressEdit)return null;
    const goals=task.goals?.filter(goal=>canEditQuestGoal(task,goal));
    if(!goals?.length)return null;
    return ()=>{
      const service=getController();if(!service||isUpdatePaused(service))return;
      const session=service.beginQuestProgressEdit(task,state);
      const rows=session?goals.map(goal=>{
        const label=goal.kind?questDisplay.structuredGoal(goal,task.period):questDisplay.goal(goal.label,true);
        return {key:goal.key,label:label.replace(/\s+\d+(?:次|回)$/,''),count:session.counts.get(`${task.id}:${goal.key}`),total:goal.count};
      }):[];
      setEdit({anchor,title:task.title,rows,save:session?.save,problem:session?null:'quest.progressStale'});
    };
  };
  const close=()=>{if(!edit.saving)setEdit(null);};
  const submit=async event=>{
    event.preventDefault();event.stopPropagation();
    if(!edit.save||edit.saving)return;
    const changes=new Map();
    for(const row of edit.rows){
      const input=event.currentTarget.elements[`goal-${row.key}`],text=input.value.trim(),value=Number(text);
      if(!/^\d+$/.test(text)||!Number.isSafeInteger(value)||value>row.total){
        setEdit({...edit,invalid:row.key,problem:null});input.focus();input.select();return;
      }
      if(value!==row.count)changes.set(row.key,value);
    }
    if(!changes.size){close();return;}
    const pending={...edit,invalid:null,problem:null,saving:true};setEdit(pending);
    let problem;
    try{if(!await edit.save(changes))problem='quest.progressStale';}
    catch(_){problem='quest.progressFailed';}
    setEdit(current=>current!==pending?current:problem?{...pending,saving:false,problem,save:problem==='quest.progressStale'?null:edit.save}:null);
  };
  const element=enabled&&edit?h('dialog',{className:'paa-quest-progress-editor',ref:dialog,'aria-label':t('quest.progressEdit'),
    onCancel:event=>{event.preventDefault();close();},onClick:event=>event.stopPropagation(),onKeyDown:event=>event.stopPropagation()},
    h('form',{onSubmit:submit},
      h('div',{className:'paa-progress-heading'},h('h3',null,t('quest.progressEdit')),h('p',null,edit.title)),
      h('div',{className:'paa-progress-rows'},...edit.rows.map(row=>h('label',{key:row.key},
        h('span',null,row.label),h('input',{name:`goal-${row.key}`,type:'text',inputMode:'numeric',autoComplete:'off',
          defaultValue:String(row.count),disabled:edit.saving||!edit.save,'aria-invalid':edit.invalid===row.key||undefined}),
        h('span',{className:'paa-progress-limit'},`/ ${row.total}`),
        edit.invalid===row.key?h('span',{role:'alert',className:'paa-error'},t('quest.progressRange',{total:row.total})):null))),
      edit.problem?h('p',{role:'alert',className:'paa-error'},t(edit.problem)):null,
      h('div',{className:'paa-progress-actions'},h('button',{type:'button',onClick:close,disabled:edit.saving},t('quest.progressCancel')),
        h('button',{type:'submit',className:'paa-primary',disabled:edit.saving||!edit.save},t('quest.progressSave'))))):null;
  return {action:enabled?action:null,element};
};
