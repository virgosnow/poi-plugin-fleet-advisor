'use strict';
const {scheme,importFleet}=require('../../application/draft_fleet');
const {practiceForecastKey,practiceApplicationKey}=require('./practice_signature');
const {FINAL}=require('../../domain/combat/forecast_samples');
const {deferUiWork}=require('../update_work');

const waiting={experience:{status:'unknown',reason:'战况预测待确认'}};
const pending={...waiting,forecast:{status:'pending',reason:'计算中…'}};
const unavailable={...waiting,forecast:{status:'unknown',reason:'战斗资料不足'}};
const stale={...waiting,forecast:{status:'unknown',reason:'对手或舰娘资料已变化，请重新补全或调整编成。'}};

module.exports=function usePracticeForecast(React,{getStore,getController,store,slots,fleet,opponentId,selected,known,ownFormation,hidden,busy,working}){
  const commit=React.useLayoutEffect||React.useEffect;
  const cache=React.useRef(null),page=React.useRef(null),application=React.useRef(null),[,refresh]=React.useState(0);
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
  // The panel can unlock before its promise resolves. Keep the completed
  // reading separate until both the receipt and the live fleet are verified.
  const sameSelection=sameDraft&&saved.ownFormation===ownFormation;
  const apply=async(live,submitted,onApply)=>{
    const opponent=live.practiceState?.opponents?.find(row=>row.id===opponentId);
    const forecast=saved?.value?.forecast;
    const key=active&&sameSelection&&known&&forecast?.status==='estimated'&&forecast.samples>=FINAL&&
      opponent&&saved.fingerprint===practiceForecastKey(live,slots,opponent)&&
      practiceApplicationKey(live,submitted,scheme(slots,fleet),opponentId);
    const run=application.current=key?{key,saved}:null;
    let success=false;
    try{success=await onApply?.(submitted);return success;}
    finally{
      if(run&&application.current===run){run.success=success===true;refresh(n=>n+1);}
    }
  };
  commit(()=>()=>{application.current=null;},[]);
  commit(()=>{
    const run=application.current;
    if(!run)return;
    if(hidden||working||!sameSelection||saved!==run.saved||busy&&run.started)application.current=null;
    else if(busy)run.started=true;
  },[busy,hidden,working,slots,fleet,opponentId,ownFormation]);
  const run=active&&sameSelection&&application.current?.saved===saved?application.current:null;
  const waitingForReceipt=run&&run.success===undefined;
  let matchesFleet=false;
  if(run&&known&&run.success!==false){
    const live=importFleet(store,fleet);
    matchesFleet=live.status==='ready'&&run.key===practiceApplicationKey(store,scheme(live.slots,fleet),scheme(slots,fleet),opponentId);
  }
  // A passive opponent rotation can also reset the formation to auto. That
  // reset is not a manual request to simulate a changed account or opponent.
  const changed=active&&sameDraft&&(run?!matchesFleet:saved.fingerprint!==fingerprint);
  const current=changed||sameSelection?saved:null;

  // Only a new draft/selection is a request. A refreshed host record may
  // invalidate that request, but must never silently start a replacement.
  commit(()=>{
    if(!active||waitingForReceipt)return;
    if(run)application.current=null;
    if(!filled){cache.current=null;return;}
    const entry=cache.current=current||{slots,fleet,opponentId,ownFormation,fingerprint};
    if(run?.success&&matchesFleet)entry.fingerprint=fingerprint;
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
  },[active,slots,fleet,opponentId,ownFormation,fingerprint,known,run,waitingForReceipt]);
  const result=!filled||!selected?{}:changed?stale:current?.value||(active&&known?pending:waiting);
  return {...result,beginForecast,apply};
};
