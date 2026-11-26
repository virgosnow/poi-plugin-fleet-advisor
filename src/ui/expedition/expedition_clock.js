'use strict';
const {t}=require('../../shared/i18n');
const {countdown}=require('../../application/models/current_fleet_model');

function runningTime(summary,fleets=[]){
  const number=summary?.runningFleets?.[0];
  return number?{number,end:Number(fleets[number-1]?.api_mission?.[2])}:null;
}
function remainingText(end,now){
  const value=countdown(end,now);
  return value==='时间待同步'||value==='等待归航'?t(value):t('剩余 {time}',{time:value});
}
const clockIcon=h=>h('svg',{viewBox:'0 0 16 16',width:14,height:14,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('circle',{cx:8,cy:8,r:6}),h('path',{d:'M8 4v4l3 2'}));
const countdownIcon=h=>h('svg',{className:'paa-exp-countdown-icon',viewBox:'0 0 16 16',width:14,height:14,fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
  h('path',{d:'M4 2h8M4 14h8M5 2v2.1c0 1.8 1.2 2.6 3 3.9-1.8 1.3-3 2.1-3 3.9V14M11 2v2.1c0 1.8-1.2 2.6-3 3.9 1.8 1.3 3 2.1 3 3.9V14'}));
function createExpeditionClock(React){
  const h=React.createElement;
  return function ExpeditionClock({running,compact=false}){
    const [now,setNow]=React.useState(()=>Date.now()),ref=React.useRef(null);
    const key=running?`${running.number}:${running.end}`:'';
    React.useEffect(()=>{
      setNow(Date.now());
      if(!running||!Number.isFinite(running.end)||running.end<=0)return;
      const timer=setInterval(()=>{
        if(ref.current?.closest('[hidden],[inert],[aria-hidden="true"],[aria-busy="true"]'))return;
        const current=Date.now();
        setNow(previous=>running.end>previous||running.end>current?current:previous);
      },1000);
      return()=>clearInterval(timer);
    },[key]);
    const value=running?countdown(running.end,now):null,active=value&&value!=='时间待同步'&&value!=='等待归航';
    const [before,after]=active?t('剩余 {time}',{time:'\uFFFC'}).split('\uFFFC'):[];
    return h('span',{className:compact?'paa-exp-compact-time':'paa-exp-duration',ref},
      compact?null:running?countdownIcon(h):clockIcon(h),
      active?h('span',null,before,h('time',{className:'paa-exp-countdown-value'},value),after):running?t(value):'—');
  };
}
module.exports={runningTime,remainingText,clockIcon,createExpeditionClock};
