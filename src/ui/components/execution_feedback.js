'use strict';
const M=require('../shell/model');
const disclosureCue=require('./disclosure_cue');
const i18n=require('../../shared/i18n'),{progress:displayProgress,failure:displayFailure}=require('../i18n/execution');
// Clock/progress state lives below the page, never in the workbench's parent.
module.exports=(React,{subscribe,getStore})=>{
  const h=React.createElement;
  return function ExecutionFeedback({running,busy,stopping,status,job,detail,copied,onCopy,onDismiss,progressRef}){
    const [progress,setProgress]=React.useState(''),[elapsed,setElapsed]=React.useState(0);
    const dismissRef=React.useRef(onDismiss);dismissRef.current=onDismiss;
    React.useEffect(()=>{
      if(!running)return;
      setProgress(job?.progress?displayProgress(job.progress,getStore()):'');
      return subscribe(event=>{
        if(!event.phase)return;
        const state=getStore(),text=M.progressText(event,state);progressRef.current=text;setProgress(displayProgress(event,state));
      });
    },[running,job?.jobId]);
    React.useEffect(()=>{
      if(!busy)return;
      const start=Date.now();setElapsed(0);
      const timer=setInterval(()=>setElapsed((Date.now()-start)/1000),250);
      return()=>clearInterval(timer);
    },[busy]);
    React.useEffect(()=>{
      if(running||!['success','stopped'].includes(status.state)||!dismissRef.current)return;
      const timer=setTimeout(()=>dismissRef.current?.(),5000);
      return()=>clearTimeout(timer);
    },[running,status.state]);
    i18n.useLocale(React);const t=i18n.t;
    return h('div',{className:'paa-operation-feedback','data-state':status.state},
      !running&&['error','success','stopped'].includes(status.state)&&onDismiss?h('button',{type:'button',className:'paa-operation-feedback-close','aria-label':t('关闭'),onClick:onDismiss},'×'):null,
      h('p',{role:status.state==='error'?'alert':'status'},running&&status.state!=='error'?
        `${stopping?t('正在停止后续操作'):progress||t('正在执行编成')}${busy?t(' · {seconds} 秒',{seconds:elapsed.toFixed(1)}):''}`:status.state==='error'?displayFailure(status):t(status.text)),
      status.state==='error'?h('div',{className:'paa-error-actions'},
        h('button',{type:'button',onClick:()=>onCopy([displayFailure(status),detail].filter(Boolean).join('\n\n'))},t('复制错误')),
        copied?h('span',{className:'paa-muted',role:'status'},t(copied)):null):null,
      status.state==='error'&&detail?h('details',{className:'paa-diagnostic-disclosure'},h('summary',null,t('诊断信息'),disclosureCue(h)),
        h('pre',null,detail)):null);
  };
};
