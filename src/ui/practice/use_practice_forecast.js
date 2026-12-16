'use strict';
const {scheme}=require('../../application/draft_fleet');
const {practiceForecastKey}=require('./practice_signature');
const {deferUiWork}=require('../update_work');

const waiting={experience:{status:'unknown',reason:'战况预测待确认'}};
const pending={...waiting,forecast:{status:'pending',reason:'计算中…'}};
const unavailable={...waiting,forecast:{status:'unknown',reason:'战斗资料不足'}};
const stale={...waiting,forecast:{status:'unknown',reason:'对手或舰娘资料已变化，请重新补全或调整编成。'}};

module.exports=function usePracticeForecast(React,{getStore,getController,store,slots,fleet,opponentId,selected,known,ownFormation,hidden,busy,working}){
  const commit=React.useLayoutEffect||React.useEffect;
  const cache=React.useRef(null),page=React.useRef(null),[,refresh]=React.useState(0);
  const visible=!hidden&&!busy,active=visible&&!working;
  React.useEffect(()=>{
    if(!visible)return;
    const service=getController();
    service?.setRecommendationPageActive?.('practice',true);
    return()=>service?.setRecommendationPageActive?.('practice',false);
  },[visible]);
  commit(()=>{
    if(!visible)return;
    page.current={};return()=>{page.current=null;};
  },[visible,opponentId,fleet]);

  // A recommendation/refit may already carry the final forecast. Bind it to
  // the exact new draft, and only to the page visit that started the request.
  const beginForecast=()=>{
    const visit=page.current;
    return (next,value)=>{
      if(visit&&visit===page.current&&value)cache.current={slots:next,fleet,opponentId,
        ownFormation:value.ownFormation,fingerprint:value.fingerprint,value};
    };
  };
  const saved=cache.current;
  const sameDraft=saved?.slots===slots&&saved.fleet===fleet&&saved.opponentId===opponentId;
  const filled=!!opponentId&&slots.some(Boolean);
  const fingerprint=active&&filled&&selected?practiceForecastKey(store,slots,selected):null;
  // A passive opponent rotation can also reset the formation to auto. That
  // reset is not a manual request to simulate a changed account or opponent.
  const changed=active&&sameDraft&&saved.fingerprint!==fingerprint;
  const current=sameDraft&&(changed||saved.ownFormation===ownFormation)?saved:null;

  // Only a new draft/selection is a request. A refreshed host record may
  // invalidate that request, but must never silently start a replacement.
  commit(()=>{
    if(!active)return;
    if(!filled){cache.current=null;return;}
    const entry=cache.current=current||{slots,fleet,opponentId,ownFormation,fingerprint};
    if(changed)entry.value=stale;
    if(!known||entry.value)return;
    let disposed=false,running=false,service;
    const matches=live=>{
      const opponent=live.practiceState?.opponents?.find(row=>row.id===opponentId);
      return opponent&&practiceForecastKey(live,slots,opponent)===fingerprint;
    };
    const isCurrent=()=>!disposed&&cache.current===entry&&!!matches(getStore());
    // Coalesce drag, import and equipment edits before cloning any snapshot.
    const cancel=deferUiWork(getController,150,async()=>{
      if(disposed)return;
      let value;
      try{
        const live=getStore();
        if(matches(live)){
          service=getController();running=true;
          value=await service.assessPracticeCombat({store:live,scheme:scheme(slots,fleet),opponent:selected,ownFormation},isCurrent);
        }
        if(!isCurrent()||value?.fingerprint!==fingerprint)value=stale;
      }catch(_){value=unavailable;}
      running=false;
      if(disposed||cache.current!==entry)return;
      entry.value=value;refresh(n=>n+1);
    });
    return()=>{
      disposed=true;cancel?.();
      if(running)void Promise.resolve(service?.cancelStaleWorkbenchRecommendation?.(isCurrent)).catch(()=>{});
    };
  },[active,slots,fleet,opponentId,ownFormation,fingerprint,known]);
  const result=!filled||!selected?{}:changed?stale:current?.value||(active&&known?pending:waiting);
  return {...result,beginForecast};
};
