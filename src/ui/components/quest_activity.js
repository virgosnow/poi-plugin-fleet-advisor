'use strict';
const i18n=require('../../shared/i18n');
const {usePageActive}=require('./page_activity');

// Progress lives in the service, not in the task-list snapshot. On activation
// the component renders again and reads the latest counts, even with old props.
module.exports=function useQuestActivity(React,subscribe,paused){
  const active=usePageActive(React)&&!paused;
  const [,refresh]=React.useState?React.useState(0):[];
  const effect=React.useLayoutEffect||React.useEffect;
  if(effect&&refresh)effect(()=>{
    if(!active)return;
    const update=()=>refresh(n=>n+1);
    const offLocale=i18n.subscribe(update);
    const offProgress=subscribe?.(event=>{if(event?.type==='questProgress')update();});
    return()=>{offLocale();offProgress?.();};
  },[active,subscribe]);
  return active;
};
