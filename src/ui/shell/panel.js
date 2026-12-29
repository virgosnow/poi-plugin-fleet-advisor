'use strict';
const pluginTitle=require('../../host/plugin_title');
const recommendationFilterConfig=require('../../config/recommendation_filters');
const experimentalSettingsConfig=require('../../config/experimental_settings');
const M=require('./model'),css=require('./styles')+require('../battles/styles');
const {windowsFontLocale}=require('./typography');
const {realignEquipmentText}=require('../components/equipment_text_alignment');
const {t,useLocale,setLocale,registerCatalog}=require('../../shared/i18n');
const shellCatalog=require('../i18n/shell');
const battleText=require('../battles/catalog');
require('../i18n/readability');
registerCatalog('ja',shellCatalog.ja);registerCatalog('zh-TW',shellCatalog.zhTW);
const createWorkbench=require('../workbench/workbench');
const useNavigationMotion=require('./navigation_motion');
const useExecutionFeedbackPosition=require('../components/execution_feedback_position');
const {createUiWork,isUpdatePaused,useUpdatePaused}=require('../update_work');
const {copyText}=require('../components/copy_text');
const MIN_FAILURE_PRESENTATION_MS=500;
// React comes from poi's entry point, keeping a single host React instance.
module.exports=function createPanel(React,{getController,getStore,subscribe,appendLog,getMcpStatus,setMcpEnabled,setMcpHttpPort,setQuestPageActive}){
  const work=createUiWork(getController);
  const log=entry=>{try{if(appendLog)appendLog(entry);}catch(e){}};
  const Dropdown=require('../components/dropdown')(React);
  const h=React.createElement,settingFeedback=require('../settings/settings_feedback');
  const activity=require('../components/page_activity').pageActivity(React);
  const Workbench=createWorkbench(React,{getController,getStore,subscribe,setQuestPageActive});
  const CurrentFleet=require('../fleet/current_fleet')(React,{getStore,setQuestPageActive,getController,subscribe});
  const BattleHistory=require('../battles/history')(React,{getController,getStore});
  const PracticePage=require('../practice/practice_page')(React,{getStore,setQuestPageActive,getController,subscribe});
  const ExecutionFeedback=require('../components/execution_feedback')(React,{subscribe,getStore});
  const filterSettings=require('../settings/recommendation_settings')(React);
  const experimentalControls=require('../settings/experimental_settings')(React);
  const useTooltip=require('../components/tooltip');
  const ComputationSettings=require('../settings/computation_settings')(React,{getController});
  function PanelContents(){
    const [mode,setMode]=React.useState('manual');
    const [busy,setBusy]=React.useState(false);
    const locale=useLocale(React);
    const [status,setStatus]=React.useState({state:'idle',title:'准备方案',text:'读取当前配置作为起点，或粘贴已有方案。'});
    const [detail,setDetail]=React.useState('');
    const [copied,setCopied]=React.useState('');
    const [mcpEnabled,setMcpEnabledState]=React.useState(()=>getMcpStatus?.()?.mcpEnabled||false);
    const [externalJob,setExternalJob]=React.useState(null);
    const [mcpHttp,setMcpHttp]=React.useState(()=>getMcpStatus?.()?.mcpHttp||null);
    const [portDraft,setPortDraft]=React.useState(()=>String(getMcpStatus?.()?.mcpHttp?.wanted||''));
    const [mcpCopied,setMcpCopied]=React.useState(false);
    const [settingsFeedbacks,setSettingsFeedbacks]=React.useState({});
    const reportSetting=(target,kind,text)=>setSettingsFeedbacks(previous=>({...previous,[target]:{kind,text}}));
    const [resettingSettings,setResettingSettings]=React.useState(false),[resourceBusy,setResourceBusy]=React.useState(false),[resourceEpoch,setResourceEpoch]=React.useState(0);
    const tooltipRoot=React.useRef(null),feedbackOverlay=React.useRef(null),resetInFlight=React.useRef(false);
    useTooltip(React,tooltipRoot,mode,getStore);
    useNavigationMotion(React,tooltipRoot,mode);
    const updating=useUpdatePaused(React,getController,subscribe);
    React.useEffect(()=>{
      if(updating)return;
      work(()=>{pluginTitle.syncPluginTitle({host:typeof window==='undefined'?null:window,
        document:tooltipRoot.current?.ownerDocument,React,locale});})();
    },[locale,updating]);
    React.useEffect(()=>{
      const root=tooltipRoot.current;if(!root)return;
      const window=root.ownerDocument.defaultView;let idle;
      const mark=event=>{
        if(event.target!==root)return;
        root.dataset.scrolling='true';window.clearTimeout(idle);
        idle=window.setTimeout(()=>{delete root.dataset.scrolling;},700);
      };
      root.addEventListener('scroll',mark,{passive:true});
      return()=>{root.removeEventListener('scroll',mark);window.clearTimeout(idle);delete root.dataset.scrolling;};
    },[]);
    const [draftEpoch,setDraftEpoch]=React.useState(0);
    const [questNavigation,setQuestNavigation]=React.useState(null);
    const [recommendationFilters,setRecommendationFilters]=React.useState(()=>getController()?.getRecommendationFilters?.()||recommendationFilterConfig.normalize());
    const [experimentalSettings,setExperimentalSettings]=React.useState(()=>getController()?.getExperimentalSettings?.()||experimentalSettingsConfig.normalize());
    const [sauryUiEnabled,setSauryUiEnabled]=React.useState(()=>getController()?.getSauryUiEnabled?.()===true);
    const [narrowPanes,setNarrowPanes]=React.useState({});
    const historyEnabled=experimentalSettings.battleHistory===true;
    const [battleWarning,setBattleWarning]=React.useState(null);
    React.useEffect(()=>{
      if(!historyEnabled){
        if(mode==='battles')setMode('manual');
        return;
      }
      if(updating||busy||externalJob)return;
      const service=getController();
      const refresh=()=>setBattleWarning(service?.getBattleWarning?.()||null);
      refresh();return service?.subscribe?.(event=>{if(event?.type==='battleHistory')refresh();});
    },[historyEnabled,mode,updating,busy,!!externalJob]);
    const copyMcpAddress=work(async text=>{
      if(!await copyText(tooltipRoot.current?.ownerDocument,text))return;
      setMcpCopied(true);setTimeout(()=>setMcpCopied(false),2500);
    });
    const active=React.useRef(false),stopped=React.useRef(false),mounted=React.useRef(true),progressRef=React.useRef(''),executionPlan=React.useRef(null),executionSettled=React.useRef(false);
    // Hidden workbenches retain their button nodes. Switching back does not
    // reattach an unchanged ref, so each page must own its stop target.
    const stopButtons={manual:React.useRef(null),normal:React.useRef(null),expedition:React.useRef(null),practice:React.useRef(null)};
    const stopButton=stopButtons[mode],returnFocus=React.useRef(null),workspace=React.useRef(null),questNavigationId=React.useRef(0),running=busy||!!externalJob;
    React.useEffect(()=>{
      const root=tooltipRoot.current,content=workspace.current,host=root?.ownerDocument.defaultView;
      if(!content||!host?.ResizeObserver)return;
      let scale;
      const update=()=>{
        const top=content.getBoundingClientRect().top-root.getBoundingClientRect().top+root.scrollTop-root.clientTop;
        const available=Math.floor(root.clientHeight-top-parseFloat(host.getComputedStyle(root).paddingBottom));
        const nextScale=(host.devicePixelRatio||1)*(root.currentCSSZoom||1);
        if(nextScale!==scale){scale=nextScale;realignEquipmentText(root);}
        if(available>0)content.style.setProperty('--paa-workspace-height',`${available}px`);
      };
      const observer=new host.ResizeObserver(update),masthead=root.querySelector('.paa-masthead');
      observer.observe(root);
      if(masthead)observer.observe(masthead);
      host.addEventListener('resize',update);
      update();
      return ()=>{observer.disconnect();host.removeEventListener('resize',update);};
    },[]);
    React.useEffect(()=>{
      const document=workspace.current?.ownerDocument||tooltipRoot.current?.ownerDocument;if(!document)return;
      if(running){
        if(!stopButton){setMode('manual');return;}
        if(document.activeElement!==document.body&&document.activeElement!==stopButton.current)returnFocus.current=document.activeElement;
        // Inert every sibling along the stop button's ancestor path, so the
        // original apply button remains usable without duplicating/portaling it.
        const previous=new Map();
        const lock=()=>{
          for(let node=stopButton.current;node&&node!==workspace.current;node=node.parentElement){
            for(const sibling of node.parentElement?.children||[]){
              if(sibling===node)continue;
              if(!previous.has(sibling))previous.set(sibling,sibling.inert);
              if(!sibling.inert)sibling.inert=true;
            }
          }
        };
        lock();const observer=new document.defaultView.MutationObserver(lock);
        if(workspace.current)observer.observe(workspace.current,{childList:true,subtree:true});
        // The apply button becomes the stop button in place. Moving focus to
        // the workspace prevents unrelated Enter/Space presses from stopping
        // an operation; Tab still reaches the enabled stop button.
        workspace.current?.focus({preventScroll:true});
        return()=>{observer.disconnect();for(const [node,inert] of previous)node.inert=inert;};
      }else if(returnFocus.current){
        if(returnFocus.current.isConnected)returnFocus.current.focus({preventScroll:true});
        returnFocus.current=null;
      }
    },[running,mode]);
    React.useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
    React.useEffect(()=>{
      if(!externalJob?.jobId)return;
      setStatus({state:'idle',title:'准备方案',text:''});setDetail('');setCopied('');progressRef.current='';
    },[externalJob?.jobId]);
    React.useEffect(()=>{
      if(!getMcpStatus||updating)return;
      const refresh=()=>{
        const service=getController();if(!service||isUpdatePaused(service))return;
        const current=getMcpStatus();setMcpEnabledState(current.mcpEnabled);
        const experiments=current.experimentalSettings||service.getExperimentalSettings?.()||experimentalSettingsConfig.normalize();
        setExperimentalSettings(previous=>JSON.stringify(previous)===JSON.stringify(experiments)?previous:experiments);
        const http=current.mcpHttp||null;setMcpHttp(previous=>JSON.stringify(previous)===JSON.stringify(http)?previous:http);
        const id=current.activeJobId;
        const currentJob=id&&service.getJob?service.getJob({jobId:id}):null;
        // Local runs already own busy; a polled copy would delay their finish.
        const job=currentJob?.source==='panel'?null:currentJob;
        setExternalJob(previous=>previous?.jobId===job?.jobId&&previous?.state===job?.state?previous:job);
      };
      refresh();const timer=setInterval(refresh,1000);return()=>clearInterval(timer);
    },[updating]);
    const reset=()=>{setDetail('');progressRef.current='';setStatus({state:'idle',title:'准备方案',text:''});};
    const home=()=>{
      if(running||active.current||getMcpStatus?.()?.activeJobId)return;
      reset();setCopied('');setSettingsFeedbacks({});setMcpCopied(false);
      setPortDraft(String(getMcpStatus?.()?.mcpHttp?.wanted||''));
      setQuestNavigation(null);setNarrowPanes({});setMode('manual');setDraftEpoch(value=>value+1);
      workspace.current?.closest('.paa')?.scrollIntoView({block:'start'});
    };
    const fail=error=>{setStatus({state:'error',title:'未能完成',text:error.message,errorCode:error.code});setDetail(error.stack||error.message);};
    const navigateQuest=destination=>{
      if(running||active.current||!destination?.code||!['normal','expedition','practice'].includes(destination.kind))return;
      setNarrowPanes(previous=>({...previous,[destination.kind]:'details'}));
      setQuestNavigation({...destination,id:++questNavigationId.current});setMode(destination.kind);if(!['error','success','stopped'].includes(status.state))reset();
    };
    const copyDetail=work(async text=>{
      const copied=await copyText(tooltipRoot.current?.ownerDocument,text);
      setCopied(copied?'已复制到剪贴板':'复制失败，请在下方详细信息中手动选择');
      setTimeout(()=>setCopied(''),2500);
    });
    const action=work(async(execute,source,options)=>{
      if(execute&&!experimentalSettings.automaticOperations)return false;
      if(active.current||getMcpStatus?.()?.activeJobId)return false;
      stopped.current=false;
      let outcome=status,diagnostic=detail,startedAt=null;
      const reportStatus=value=>{outcome=value;setStatus(value);};
      const reportDetail=value=>{diagnostic=value;setDetail(value);};
      try {
        const controller=getController();if(!controller)throw Error('插件尚未启用，请在 poi 插件设置中检查状态。');
        const input=M.parse(source);if(input.error)throw Error('JSON 格式有误：'+input.error);
        const plan=controller.preview('fleet',input.value,options);
        reportDetail(M.format(plan));progressRef.current='';
        if(!execute){reportStatus({state:'preview',title:plan.done?'已符合方案':'预览已就绪',text:'预览未修改游戏；执行时会重新核对实时状态。'});return true;}
        returnFocus.current=tooltipRoot.current?.ownerDocument.activeElement;
        executionPlan.current={fleet:plan.fleet||input.value.fleet,targets:plan.organization?.targets||input.value.ships.map(s=>typeof s==='number'?s:s.id)};
        active.current=true;stopped.current=false;executionSettled.current=false;startedAt=Date.now();setBusy(true);
        reportStatus({state:'running',title:'正在执行',text:'正在准备识别与操作环境。'});
        const result=await controller.run('fleet',input.value,options);
        if(!mounted.current)return;
        reportDetail(M.format(result));
        if(result.ok&&result.done){reportStatus({state:'success',title:result.changed?'配置已完成':'已符合方案，无需变更',text:`已完成 ${result.changed||0} 次变更${result.metrics?` · ${(result.metrics.totalMs/1000).toFixed(1)} 秒`:''}`});}
        else throw Error('执行未返回完成状态，请查看诊断信息。');
        return true;
      }catch(error){
        // The executor has already stopped. Keep only the presentation in its
        // running state briefly so a fast failure cannot flash the run mask.
        executionSettled.current=true;
        if(startedAt!==null&&!stopped.current){
          const remaining=MIN_FAILURE_PRESENTATION_MS-(Date.now()-startedAt);
          if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));
        }
        if(mounted.current){if(stopped.current){reportStatus({state:'stopped',title:'已停止后续操作',text:'已发送的变更可能已经生效，请核对当前舰队与装备。'});reportDetail(error.stack||error.message);}else {reportStatus({state:'error',title:'未能完成',text:error.message,errorCode:error.code});reportDetail(error.stack||error.message);}}return false;
      }
      finally{
        active.current=false;executionSettled.current=false;if(mounted.current)setBusy(false);
        log({time:new Date().toISOString(),kind:'fleet',scheme:source.slice(0,4000),status:outcome.state+' · '+outcome.title+' · '+outcome.text,detail:diagnostic.slice(0,8000),progress:progressRef.current});
      }
    });
    const stop=event=>{
      if(executionSettled.current||isUpdatePaused(getController()))return;
      const native=event?.nativeEvent||event;
      try{getController()?.recordDiagnostic?.({phase:'execution',stage:'stop-request',source:'panel',page:mode,
        trusted:typeof native?.isTrusted==='boolean'?native.isTrusted:null,
        detail:Number.isFinite(native?.detail)?native.detail:null,
        pointerType:typeof native?.pointerType==='string'?native.pointerType:null});}catch(_){}
      if(!active.current&&externalJob?.source==='mcp'){
        if(externalJob.state==='stopping')return;
        try{getController()?.cancelJob({jobId:externalJob.jobId});setExternalJob(previous=>previous?{...previous,state:'stopping'}:previous);}catch(error){fail(error);}
        return;
      }
      if(!active.current||stopped.current)return;
      try{getController()?.stop();stopped.current=true;setStatus({state:'stopping',title:'正在停止',text:'正在结束后续操作并释放资源。'});}catch(error){fail(error);}
    };
    const resetSettings=work(async()=>{
      if(running||resourceBusy||resetInFlight.current)return;
      resetInFlight.current=true;setResettingSettings(true);reportSetting('reset','pending','正在恢复默认…');
      try{
        const result=await getController().resetRecommendationSettings();if(!mounted.current)return;
        setRecommendationFilters(result.filters);setResourceEpoch(v=>v+1);
        const maintenance=result.computation.maintenance;
        setSettingsFeedbacks(previous=>Object.fromEntries(Object.entries(previous).filter(([key])=>key.startsWith('agent'))));
        reportSetting('reset',maintenance?.failed||maintenance?.error?'error':'success',maintenance?.failed||maintenance?.error?
          '默认设置已恢复，部分缓存未能整理：'+(maintenance.error||`${maintenance.failed} 个文件被占用`):'已恢复出击、远征、演习、计算和缓存默认设置');
      }catch(e){if(mounted.current)reportSetting('reset','error',e.message);}
      finally{resetInFlight.current=false;if(mounted.current)setResettingSettings(false);}
    });
    const saveMcp=work(async(target,save)=>{
      reportSetting(target,'pending',t('正在保存…'));
      try{
        const applied=await save();
        reportSetting(target,'success',t(target==='agentSwitch'?'已保存':applied?.active?'端口已保存并生效。':'端口已保存，将在开启 MCP 后生效。'));
      }catch(error){reportSetting(target,'error',error.message);}
    });
    const stopping=status.state==='stopping'||externalJob?.state==='stopping';
    const feedbackStatus=externalJob&&['error','success','stopped'].includes(status.state)?{state:'running',title:'正在执行',text:''}:status;
    const feedback=running||['error','success','stopped'].includes(status.state)?h(ExecutionFeedback,
      {running,busy,stopping,status:feedbackStatus,job:externalJob,detail,copied,onCopy:copyDetail,onDismiss:reset,progressRef}):null;
    const floatingFeedback=running||['error','success','stopped'].includes(status.state);
    useExecutionFeedbackPosition(React,tooltipRoot,feedbackOverlay,{mode,running,state:status.state,visible:floatingFeedback});
    const narrowPane=running?'fleet':narrowPanes[mode]||(mode==='manual'?'fleet':'details');
    const switchNarrowPane=pane=>{
      setNarrowPanes(previous=>({...previous,[mode]:pane}));
      if(tooltipRoot.current)tooltipRoot.current.scrollTop=0;
    };
    return h('section',{className:'paa',ref:tooltipRoot,'aria-label':t('舰队参谋'),lang:locale,inert:updating?'':undefined,
      'data-narrow-pane':stopButton?narrowPane:undefined,
      'data-windows-font':windowsFontLocale(locale,typeof process==='object'?process.platform:undefined)},
      h('style',null,css),
      h('div',{className:'paa-masthead','data-running':running},
      h('nav',{className:'paa-tabs','aria-label':t('编成方式')},
        h('button',{type:'button',className:'paa-home-toggle','aria-label':t('回到主页'),'data-tooltip':t('回到主页：重置三页临时选项与编成'),disabled:running,onClick:home},
          h('svg',{width:18,height:18,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
            h('path',{d:'m3 10 9-7 9 7M5 9v12h5v-7h4v7h5V9'}))),
        h('span',{className:'paa-tab-indicator','aria-hidden':true}),
        ...[
          ['manual','当前舰队','M3 13h18l-2 5H7l-4-5ZM7 13V9h10v4M10 9V6h4v3M4 21c1.5 0 1.5-1 3-1s1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1'],
          ['normal','常规海域','M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm3.5 5.5L13 14l-4.5 1.5L11 10l4.5-1.5Z'],
          ['expedition','远征','M5 21V4m0 1c3-2 5 2 8 0s5 2 6 1v9c-2 1-3-3-6-1s-5-2-8 0'],
          ['practice','演习','M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM12 1v4m0 14v4M1 12h4m14 0h4']
        ].map(([value,label,icon])=>
          h('button',{key:value,type:'button',className:'paa-mode-tab','aria-pressed':mode===value,disabled:busy||!!externalJob,
            onClick:()=>{setMode(value);if(mode!=='settings'&&!['error','success','stopped'].includes(status.state))reset();}},t(label),
            h('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,focusable:false},h('path',{d:icon})))),
        ...(historyEnabled?[h('div',{className:'paa-battle-tools'},
          h('button',{type:'button','aria-label':battleText('title'),'data-tooltip':battleText(battleWarning||'title'),'aria-pressed':mode==='battles',disabled:running,onClick:()=>setMode('battles')},
            h('svg',{width:18,height:18,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
              h('path',{d:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 17v-3m4 3v-6m4 6v-4'})),h('span',null,battleText('tab')),
            battleWarning?h('b',{role:'alert',className:'paa-error','aria-label':battleText(battleWarning)},'!'):null))]:[]),
        h('div',{className:'paa-settings-tools',role:'group','aria-label':t('设置操作'),'data-expanded':mode==='settings'},
        h('button',{type:'button',className:'paa-settings-toggle','aria-label':t('设置'),'data-tooltip':t('设置'),'aria-pressed':mode==='settings',disabled:busy||!!externalJob,onClick:()=>setMode('settings')},
          h('svg',{width:18,height:18,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
            h('path',{d:'M9.5 3h5l.6 2.4 1.5.9 2.4-.7 2.5 4.3-1.8 1.7v1.8l1.8 1.7-2.5 4.3-2.4-.7-1.5.9-.6 2.4h-5l-.6-2.4-1.5-.9-2.4.7-2.5-4.3 1.8-1.7v-1.8L2 9.9l2.5-4.3 2.4.7 1.5-.9z'}),h('circle',{cx:12,cy:12,r:3})),...(mode==='settings'?[t('设置')]:[])),
        ...(mode==='settings'?[h('div',{className:'paa-settings-reset-actions'},
          h('button',{type:'button',className:'paa-settings-reset','aria-label':t('恢复默认设置'),'data-tooltip':t('恢复默认：恢复出击、远征、演习、计算和缓存设置，不改变实验功能开关和 MCP 端口。'),disabled:running||resettingSettings||resourceBusy,onClick:resetSettings},
            h('svg',{width:18,height:18,viewBox:'0 0 20 20',fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
              h('path',{d:'M4 7a6 6 0 1 1 0 6M4 3v4h4'})),t('恢复默认')),
          settingFeedback(React,settingsFeedbacks.reset))]:[])))),
      h('div',{className:'paa-workspace','aria-busy':running},
      h('div',{className:'paa-workspace-content',ref:workspace,tabIndex:-1},
      !stopButton?null:h('div',{className:'paa-narrow-panes',role:'group','aria-label':t('显示区域')},
        ...[['details',mode==='manual'?'舰队总览':mode==='normal'?'海域':mode==='expedition'?'远征':'演习对手'],['fleet','舰娘与装备']].map(([pane,label])=>
          h('button',{key:pane,type:'button','aria-pressed':narrowPane===pane,disabled:running,onClick:()=>switchNarrowPane(pane)},t(label)))),
      ...['normal','practice','expedition','manual'].map(kind=>{
        const key=`${kind}:${draftEpoch}`,visible=mode===kind;
        const page=h(kind==='manual'?CurrentFleet:kind==='practice'?PracticePage:Workbench,{
          key,kind,locale,...(kind==='normal'?{sauryUiEnabled,historyEnabled}:{}),automaticFilters:recommendationFilters[kind],automaticOperations:experimentalSettings.automaticOperations,
          hidden:!visible,busy:running,stopping,onStop:stop,stopButtonRef:stopButtons[kind],operationFeedback:visible&&!floatingFeedback?feedback:null,
          executionPlan:busy?executionPlan.current:null,onNavigateQuest:navigateQuest,...(kind!=='manual'?{
            onApply:(candidate,options)=>action(true,M.format(candidate),options),navigationIntent:questNavigation?.kind===kind?questNavigation:null
          }:{onViewFleet:()=>{if(tooltipRoot.current?.querySelector('.paa-narrow-panes')?.getClientRects().length)switchNarrowPane('fleet');}})
        });
        return activity?h(activity.Provider,{key,value:visible&&!running&&!updating},page):page;
      }),
      historyEnabled?h(BattleHistory,{active:mode==='battles'&&!running&&!updating}):null,
      h('section',{className:'paa-settings-page',hidden:mode!=='settings','aria-label':t('设置面板')},
      h('section',{className:'paa-settings-card'},h('div',{className:'paa-settings-row'},
        h('label',{className:'paa-settings-label',htmlFor:'paa-language'},t('语言')),
        h('div',{className:'paa-settings-value'},h(Dropdown,{id:'paa-language',value:locale,disabled:running,'aria-label':t('语言设置'),onChange:value=>{
          try{const language=getController()?.setLanguage?.(value);if(language){setLocale(language);reportSetting('language','success',t('已保存'));}}
          catch(e){reportSetting('language','error',e.message);}
        },options:[['zh-CN','简体中文'],['zh-TW','繁體中文'],['ja-JP','日本語']]}),settingFeedback(React,settingsFeedbacks.language)))),
      filterSettings({value:recommendationFilters,disabled:running||resettingSettings,feedbacks:settingsFeedbacks,onChange:(value,target)=>{
        try{setRecommendationFilters(getController().setRecommendationFilters(value));reportSetting(target,'success',t('已保存'));}
        catch(e){reportSetting(target,'error',e.message);}
      }}),
      h(ComputationSettings,{key:resourceEpoch,active:mode==='settings'&&!updating,disabled:running||resettingSettings||updating,onBusyChange:setResourceBusy}),
      experimentalControls({value:experimentalSettings,disabled:running||resettingSettings,
        extraControls:h('div',{className:'paa-settings-row'},
          h('span',{className:'paa-settings-label'},t('秋刀鱼活动界面'),settingFeedback(React,undefined,{label:t('秋刀鱼活动界面'),text:t('关闭后隐藏打捞路线和渔场信息，不影响任务显示、预选或渔获记录。')})),
          h('div',{className:'paa-settings-value'},h('button',{type:'button',role:'switch',className:'paa-switch',disabled:running||resettingSettings,
            'aria-label':t('秋刀鱼活动界面'),'aria-checked':String(sauryUiEnabled),onClick:()=>{
              try{setSauryUiEnabled(getController().setSauryUiEnabled(!sauryUiEnabled));reportSetting('saury','success',t('已保存'));}
              catch(e){reportSetting('saury','error',e.message);}}},
            h('span',{className:'paa-switch-track','aria-hidden':true},h('span',{className:'paa-switch-knob'})),h('span',{className:'paa-switch-label'},t(sauryUiEnabled?'已开启':'已关闭'))),settingFeedback(React,settingsFeedbacks.saury))),
        statuses:{automaticOperations:settingsFeedbacks['experimental.automaticOperations'],operationWaitMs:settingsFeedbacks['experimental.operationWaitMs'],
          battleHistory:settingsFeedbacks['experimental.battleHistory']},onChange:value=>{
        const target='experimental.'+Object.keys(value)[0];
        try{setExperimentalSettings(getController().setExperimentalSettings(value));reportSetting(target,'success',t('已保存'));}
        catch(e){reportSetting(target,'error',e.message);}
      },mcpControls:getMcpStatus?h('section',{className:'paa-experimental-mcp','aria-label':t('AI 工具接入（MCP）')},
        h('div',{className:'paa-settings-row paa-experimental-mcp-head'},
          h('div',{className:'paa-settings-label'},h('span',null,t('AI 工具接入（MCP）')),settingFeedback(React,undefined,{label:t('AI 工具接入（MCP）'),text:t('readability.mcpHelp')})),
          h('div',{className:'paa-settings-value'},h('button',{type:'button',role:'switch','aria-checked':String(mcpEnabled),className:'paa-switch',disabled:busy||settingsFeedbacks.agentSwitch?.kind==='pending',
            'aria-label':t('MCP 接入开关'),onClick:()=>saveMcp('agentSwitch',()=>setMcpEnabled?.(!mcpEnabled))},
            h('span',{className:'paa-switch-track','aria-hidden':true},h('span',{className:'paa-switch-knob'})),
            h('span',{className:'paa-switch-label'},t(mcpEnabled?'已开启':'已关闭'))),settingFeedback(React,settingsFeedbacks.agentSwitch))),
        h('div',{className:'paa-agent-connection'},
          h('div',{className:'paa-settings-row paa-agent-port'},
            h('label',{htmlFor:'paa-agent-http-port',className:'paa-agent-label'},t('HTTP 端口')),
            h('div',{className:'paa-agent-control'},
              h('input',{id:'paa-agent-http-port',type:'number',min:1,max:65535,value:portDraft,disabled:busy||settingsFeedbacks.agentPort?.kind==='pending','aria-label':t('MCP HTTP 端口'),onChange:e=>setPortDraft(e.target.value)}),
              h('button',{type:'button',disabled:busy||!portDraft||settingsFeedbacks.agentPort?.kind==='pending',
                onClick:()=>saveMcp('agentPort',()=>setMcpHttpPort(Number(portDraft)))},t('应用端口')),settingFeedback(React,settingsFeedbacks.agentPort))),
          h('div',{className:'paa-settings-row paa-agent-endpoint'},
            h('span',{className:'paa-settings-label'},h('span',{className:'paa-agent-label'},t('连接地址'))),
            h('div',{className:'paa-agent-address','data-active':!!(mcpEnabled&&mcpHttp?.active&&mcpHttp?.address)},
              mcpEnabled&&mcpHttp?.active&&mcpHttp?.address?
                h(React.Fragment,null,h('code',null,mcpHttp.address),
                  h('button',{type:'button',onClick:()=>{void copyMcpAddress(mcpHttp.address);}},t(mcpCopied?'已复制':'复制地址'))):
                h('span',{className:mcpEnabled&&mcpHttp?.error?'paa-error paa-agent-connection-error':'paa-muted','data-tooltip':mcpEnabled?mcpHttp?.error:undefined,role:mcpEnabled&&mcpHttp?.error?'alert':undefined},mcpEnabled?(mcpHttp?.error||t('正在准备连接…')):t('开启后显示连接地址')))))):null}))),
      running?h('div',{className:'paa-run-mask','aria-hidden':true}):null,
      floatingFeedback&&feedback?h('div',{className:'paa-execution-overlay','data-state':feedbackStatus.state,ref:feedbackOverlay},feedback):null));
  }
  // poi can render its plugin host after every game response. This panel does
  // not consume host props; its own subscriptions update the relevant data.
  if(!React.memo)return PanelContents;
  const StablePanel=React.memo(PanelContents);
  return function FleetAdvisorPanel(){return h(StablePanel);};
};
