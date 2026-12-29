'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {usePortraitFit}=require('./training_portraits');
const portraitModel=require('../../application/models/portrait');
const equivalentEquipment=require('../workbench/equivalent_equipment');
require('../i18n/readability');
require('../i18n/execution');
const {t,registerCatalog,useLocale}=require('../../shared/i18n');
const localeCatalog=require('../i18n/expedition_practice');
registerCatalog('ja',localeCatalog.ja);registerCatalog('zh-TW',localeCatalog.zhTW);
registerCatalog('ja',{'固定 {name} Lv.{level}（第 {fleet} 舰队）':'{name} Lv.{level}（第{fleet}艦隊）を固定',
  '已固定 {reason}，请重新一键补全':'{reason} を固定しました。もう一度一括補完してください',
  '已固定 {name}':'{name} を固定しました','舰娘资料已变化，请重新补全':'艦娘データが変わりました。もう一度一括補完してください',
  '舰娘正在远征，无法固定':'遠征中の艦娘は固定できません','舰娘正在入渠，无法固定':'入渠中の艦娘は固定できません',
  '草稿已有同舰的其他实例，请先调整':'編成案に同じ艦娘の別個体があります。先に調整してください',
  '舰队草稿已满，请先移除一艘舰娘':'編成案が満員です。先に艦娘を外してください',
  '任务要求的舰位已占用，请先调整草稿':'任務で指定された艦位が埋まっています。先に編成案を調整してください',
  '请先将该舰加入优先培养名单':'先にこの艦娘を優先育成リストに追加してください'});
registerCatalog('zh-TW',{'固定 {name} Lv.{level}（第 {fleet} 舰队）':'固定 {name} Lv.{level}（第 {fleet} 艦隊）',
  '已固定 {reason}，请重新一键补全':'已固定 {reason}，請重新一鍵補全',
  '已固定 {name}':'已固定 {name}','舰娘资料已变化，请重新补全':'艦娘資料已變化，請重新補全',
  '舰娘正在远征，无法固定':'艦娘正在遠征，無法固定','舰娘正在入渠，无法固定':'艦娘正在入渠，無法固定',
  '草稿已有同舰的其他实例，请先调整':'草稿已有同艦的其他實例，請先調整',
  '舰队草稿已满，请先移除一艘舰娘':'艦隊草稿已滿，請先移除一艘艦娘',
  '任务要求的舰位已占用，请先调整草稿':'任務要求的艦位已佔用，請先調整草稿',
  '请先将该舰加入优先培养名单':'請先將該艦加入優先培養名單'});
const W=require('../workbench/workbench_model'),V=require('../models/presentation_model');
const {withMoraleBadges}=require('../../application/models/expedition_model');
const {draftSupply,supplySignature}=require('../../application/models/draft_supply');
const {opponentProfile}=require('../../recommendation/practice');
const {fleetMechanisms,fleetSpeed,aircraftCapacity}=require('../../domain/combat/ship_mechanisms');
const practiceForecast=require('../../domain/combat/practice_forecast');
const practiceResources=require('../../domain/combat/practice_resources');
const usePracticeForecast=require('./use_practice_forecast');
const {createUiWork,isUpdatePaused}=require('../update_work');
const {projectShip,airPower}=require('../../domain/fleet/fleet_metrics');
const {remodelExperience,compareRemodelExperience}=require('../../domain/fleet/remodel_experience');
const metricTooltips=require('../models/metric_tooltips');
const details=require('../components/ship_details'),statIcon=require('../components/stat_icon'),collapse=require('../components/collapse');
const proficiency=require('../components/aircraft_proficiency');
const disclosureCue=require('../components/disclosure_cue');
const drag=require('../components/ship_drag');
const shipPicker=require('../components/ship_picker');
const shipPortrait=require('../components/ship_portrait');
const unopenedExpansionSlot=require('../components/unopened_expansion_slot');
const {selectBadges,withSpeedBadges}=require('../components/mechanism_badge_policy');
const usePickerToggle=require('../components/picker_hover');
const useOpponentMotion=require('./opponent_motion');
const {normalizeName}=require('../../shared/name_matching');
const equipmentPicker=require('../components/equipment_picker');
const {withoutClaimed,updateClaimBaselines,withoutFreshClaims,completedSelection,applySelectionError}=require('../components/quest_selection');
const {practiceError,formatError}=require('../models/recommendation_error');
const {pinShip}=require('./practice_error_actions');
const {createShipPickerCache}=require('../workbench/ship_picker_cache');
const {useEquipmentPickerCache}=require('../workbench/equipment_picker_cache');
const {practiceDataKey}=require('./practice_signature');
const {createCalculationProgress,createProgressComponent}=require('../components/calculation_progress');
const empty=()=>Array(6).fill(null);
const TRAINING_ROW_STEP=53,TRAINING_OVERSCAN=4,TRAINING_VISIBLE=8;
const isRemodelSort=sort=>sort==='remodel-exp'||sort==='remodel-exp-desc';
function trainingPortraitTooltip(master,ship,name){
  const level=Number(ship?.api_lv),target=Number(master?.api_afterlv),experience=remodelExperience(master,ship);
  const lines=[`${name} · Lv.${Number.isFinite(level)&&level>0?level:'—'}`];
  if(experience.status==='none')lines.push(t('无后续改造'));
  else{
    lines.push(Number.isInteger(target)&&target>0?t('下一改造 Lv.{level}{ready}',{level:target,ready:experience.status==='ready'?t('（已达）'):''}):t('改造等级待确认'));
    lines.push(experience.status==='remaining'||experience.status==='ready'?t('还需 {value} 经验',{value:experience.remaining.toLocaleString()}):t('经验待确认'));
  }
  return lines.join('\n');
}
const rankText=rank=>`${rank}${t(['SS','S','A','B'].includes(rank)?'胜':'败')}`;
const {listPracticeQuests:practiceTasks,countPracticeQuests}=require('../../domain/quests/practice_quests');
const {factoryPlacement}=require('../../domain/quests/factory_equipment');
module.exports=(React,{getStore,getController,setQuestPageActive,subscribe})=>{
  const Dropdown=require('../components/dropdown')(React);
  const h=React.createElement,EquipmentIcon=require('../components/equipment_icon')(React),ResourceIcon=require('../components/resource_icon')(React),badges=require('../components/mechanism_badges')(React),QuestSection=require('../components/quest_section')(React,{getController,subscribe}),ShipPicker=shipPicker(React),EquipmentPicker=equipmentPicker(React);
  const work=createUiWork(getController);
  const BadgeRow=require('../components/mechanism_badge_row')(React);
  const CalculationProgress=createProgressComponent(React),placementEffect=React.useLayoutEffect||React.useEffect;
  const FleetTargetPicker=require('../components/fleet_target_picker')(React);
  const FleetImportPicker=require('../components/fleet_import_picker')(React);
  const ExecutionCard=require('../components/execution_card')(React,{subscribe,getStore});
  const questFocus=require('../components/quest_focus'),useQuestFocus=questFocus.createQuestFocus(React);
  const useSectionMotion=require('../components/section_motion').createSectionMotion(React);
  function TrainingList({rows,selected,store,graphs,listRef,onChange,search,type,sort,lock}){
    const [scroll,setScroll]=React.useState(0),pending=React.useRef(null),portraitCache=React.useRef(null);
    if(!portraitCache.current||portraitCache.current.graphs!==graphs||portraitCache.current.server!==store.info?.server?.ip)
      portraitCache.current={graphs,server:store.info?.server?.ip,urls:new Map()};
    React.useEffect(()=>{if(listRef.current)listRef.current.scrollTop=0;pending.current=null;setScroll(0);},[search,type,sort,lock]);
    React.useEffect(()=>{const index=pending.current;if(index==null)return;
      listRef.current?.querySelector(`[data-index="${index}"] input`)?.focus();pending.current=null;},[scroll]);
    const start=Math.min(Math.max(0,Math.floor(scroll/TRAINING_ROW_STEP)-TRAINING_OVERSCAN),Math.max(0,rows.length-1));
    const end=Math.min(rows.length,start+TRAINING_VISIBLE+TRAINING_OVERSCAN*2);
    const keys=event=>{
      if(event.key!=='Tab')return;const label=event.target.closest?.('[data-index]');if(!label)return;
      let next=Number(label.dataset.index)+(event.shiftKey?-1:1);
      while(next>=0&&next<rows.length&&rows[next].unavailable&&!selected.has(rows[next].id))next+=event.shiftKey?-1:1;
      if(next<0||next>=rows.length||next>=start&&next<end)return;
      event.preventDefault();pending.current=next;
      const top=Math.max(0,next*TRAINING_ROW_STEP-(event.shiftKey?0:TRAINING_ROW_STEP*3));
      listRef.current.scrollTop=top;setScroll(top);
    };
    const portrait=ship=>{const cache=portraitCache.current.urls,key=`${ship?.api_ship_id}:${portraitModel.damageState(ship)||'normal'}`;
      if(!cache.has(key))cache.set(key,V.shipPortrait(store,ship,undefined,graphs));return cache.get(key);};
    const displayRemodel=row=>{
      const ship=store.info.ships[row.id],master=store.const.$ships[ship?.api_ship_id];
      const next=Number(master?.api_aftershipid),level=Number(master?.api_afterlv);
      if(master?.api_aftershipid==null)return t('改造等级待确认');
      if(next<=0)return t('无后续改造');
      const label=Number.isFinite(level)&&level>0?t('下一改造 Lv.{level}{ready}',{level,ready:Number(ship?.api_lv)>=level?t('（已达）'):''}):t('改造等级待确认');
      if(isRemodelSort(sort)&&row.remodelExperience?.status==='remaining')return `${label} · ${t('还需 {value} 经验',{value:row.remodelExperience.remaining.toLocaleString()})}`;
      return isRemodelSort(sort)&&row.remodelExperience?.status==='unknown'?`${label} · ${t('经验待确认')}`:label;
    };
    return h('div',{className:'paa-practice-training-list',ref:listRef,onScroll:event=>setScroll(event.currentTarget.scrollTop),onKeyDown:keys},
      h('div',{className:'paa-practice-training-window',style:{height:rows.length*TRAINING_ROW_STEP}},...rows.slice(start,end).map((row,offset)=>{
        const index=start+offset,checked=selected.has(row.id),unavailable=!!row.unavailable,image=portrait(store.info.ships[row.id]);
        return h('label',{key:row.id,className:'paa-practice-training-option','data-index':index,'data-selected':checked,'data-unavailable':unavailable&&!checked,style:{top:index*TRAINING_ROW_STEP}},
          h('input',{type:'checkbox',checked,disabled:unavailable&&!checked,onChange:()=>{if(!unavailable||checked)onChange(previous=>checked?previous.filter(id=>id!==row.id):previous.concat(row.id));}}),
          shipPortrait(h,{name:row.name,...image,sparkled:shipPortrait.isSparkled(row.cond)},{tag:'span',props:{className:'paa-wb-portrait'},lazy:true}),
          h('span',{className:'paa-practice-training-identity'},h('strong',{className:'paa-practice-training-name'},row.name),
            h('small',null,`${W.TYPES[row.typeId]?t(W.TYPES[row.typeId]):row.type} · Lv.${row.level} · ${row.unavailable?t(row.unavailable):displayRemodel(row)}`)),
          row.locked?h('svg',{className:'paa-practice-training-lock','data-locked':true,viewBox:'0 0 16 16',role:'img','aria-label':t('已锁定')},
            h('rect',{x:3,y:7,width:10,height:7,rx:1.5,fill:'none',stroke:'currentColor',strokeWidth:1.5}),
            h('path',{d:'M5 7V5a3 3 0 0 1 6 0v2',fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round'})):null);
      })),rows.length?null:h('div',{className:'paa-practice-training-empty'},t('没有匹配舰娘，请调整筛选或搜索。')));
  }
  return function PracticePage({kind='practice',hidden:pageHidden=false,busy=false,stopping=false,onStop,stopButtonRef,onApply,onNavigateQuest,operationFeedback,executionPlan,automaticOperations,automaticFilters,navigationIntent}){
    const [slots,setSlots]=React.useState(empty),[fleet,setFleet]=React.useState(1),[opponentId,setOpponentId]=React.useState(null);
    const [attributeDetails,setAttributeDetails]=React.useState({}),[popup,setPopup]=React.useState(null),[search,setSearch]=React.useState('');
    const updateSlots=next=>{setAttributeDetails(previous=>details.retainDetails(previous,next));setSlots(next);};
    const [revision,setRevision]=React.useState(0),[working,setWorking]=React.useState(false),[message,setMessageValue]=React.useState(''),[questsOpen,setQuestsOpen]=React.useState(false);
    const [shipLock,setShipLock]=React.useState('locked'),[shipType,setShipType]=React.useState('all'),[shipSort,setShipSort]=React.useState('level-desc');
    const [equipmentGroup,setEquipmentGroup]=React.useState('all'),[equipmentCategory,setEquipmentCategory]=React.useState('all'),[equipmentSort,setEquipmentSort]=React.useState('default');
    const [openOpponents,setOpenOpponents]=React.useState({});
    const [practiceFormation,setPracticeFormation]=React.useState('auto');
    const [trainingShipIds,setTrainingShipIds]=React.useState([]),[trainingOpen,setTrainingOpen]=React.useState(false),[trainingSearch,setTrainingSearch]=React.useState('');
    const [trainingType,setTrainingType]=React.useState('all'),[trainingSort,setTrainingSort]=React.useState('level-asc');
    const [selectedQuests,setSelectedQuests]=React.useState([]);
    const [trainingLock,setTrainingLock]=React.useState(true);
    const [messageCopied,setMessageCopied]=React.useState('');
    const [completedQuests,setCompletedQuests]=React.useState([]);
    const [errorRevision,setErrorRevision]=React.useState(0);
    const [errorActionStatus,setErrorActionStatus]=React.useState(null);
    const selectedQuestsRef=React.useRef(selectedQuests),claimBaselines=React.useRef(new Map());
    // Hot reload can restore state through React's dispatch, bypassing selectQuests.
    // Start restored selections at the current watermark, never at historical claims.
    if(selectedQuestsRef.current!==selectedQuests){
      claimBaselines.current=updateClaimBaselines(claimBaselines.current,selectedQuests,getStore().questState?.claimEvents);
      selectedQuestsRef.current=selectedQuests;
    }
    const selectQuests=(codes,state=getStore().questState)=>{
      claimBaselines.current=updateClaimBaselines(claimBaselines.current,codes,state?.claimEvents);
      selectedQuestsRef.current=codes;setSelectedQuests(codes);
    };
    const freshQuests=(codes,state)=>withoutFreshClaims(withoutClaimed(codes,state),state,claimBaselines.current);
    const pruneQuests=state=>{
      const current=selectedQuestsRef.current,next=freshQuests(current,state);
      if(next!==current)selectQuests(next,state);
      return next;
    };
    const setMessage=value=>{setMessageValue(value);if(value?.error)setErrorRevision(current=>current+1);};
    useLocale(React);
    const updating=isUpdatePaused(getController()),hidden=pageHidden||updating;
    const observed=React.useRef(null),previewRef=React.useRef(null),handledNavigation=React.useRef(null),moraleSnapshot=React.useRef(new Map());
    if(!busy||!observed.current)observed.current=getStore();
    const grid=React.useRef(null),popupList=React.useRef(null),opponentList=React.useRef(null),attributeCache=React.useRef(new Map()),closingEnemy=React.useRef(null),store=observed.current,practice=store.practiceState||{},quest=store.questState||{};
    React.useEffect(()=>{details.retainStats(attributeCache.current,slots);},[slots]);
    React.useEffect(()=>{if(!hidden&&!busy&&!working)pruneQuests(getStore().questState);},[quest,hidden,busy,working]);
    const trainingAnchor=React.useRef(null),trainingDialog=React.useRef(null),trainingTrigger=React.useRef(null),trainingPointerInside=React.useRef(false),trainingList=React.useRef(null),editingTrainingSearch=React.useRef(false);
    const calculationChannel=React.useRef({value:'',listeners:new Set()}),progressTimer=React.useRef(null);
    React.useEffect(()=>()=>clearInterval(progressTimer.current),[]);
    const shipPickerCache=React.useRef(null);if(!shipPickerCache.current)shipPickerCache.current=createShipPickerCache();
    const equipmentCache=useEquipmentPickerCache(React,popup);
    const pickerDataKey=state=>(equipmentCache?practiceDataKey(state,slots,fleet,{picker:trainingOpen})+'|'+equipmentCache.observe(state,slots):
      practiceDataKey(state,slots,fleet,{picker:!!popup||trainingOpen}))+'|'+supplySignature(state,slots);
    const {ref:questFocusRef,change:changeQuestFocus}=useQuestFocus(questsOpen,hidden,setQuestsOpen);
    useSectionMotion(questFocusRef,hidden);
    const trainingPicker=usePickerToggle(React,{enabled:!hidden&&!busy&&!working,open:trainingOpen,anchor:trainingAnchor,
      // The remounted scroll element starts at the top; reset its virtual window too.
      onOpen:()=>setTrainingOpen(true),
      onClose:()=>{editingTrainingSearch.current=false;setTrainingOpen(false);},
      shouldHoldOpen:()=>editingTrainingSearch.current&&trainingAnchor.current?.ownerDocument?.activeElement===trainingDialog.current?.querySelector('input[type=search]')});
    const trainingHoverMove=event=>{
      if(event.pointerType!=='mouse')return;
      const target=event.target;
      if(target===trainingAnchor.current||target===trainingTrigger.current||target?.classList?.contains('paa-practice-training-portraits')||
        target?.closest?.('.paa-practice-training-title,.paa-practice-training-empty-hint,.paa-practice-training-panel'))trainingPicker.enter(event);
      else{trainingPicker.cancelPendingHover();if(trainingPicker.isHover())trainingPicker.leave(event);}
    };
    const closeTraining=()=>{editingTrainingSearch.current=false;trainingPicker.dismiss();setTrainingOpen(false);trainingTrigger.current?.focus();};
    React.useEffect(()=>{setQuestPageActive?.('practice',!hidden&&!busy&&!working);return()=>setQuestPageActive?.('practice',false);},[hidden,busy,working]);
    React.useEffect(()=>{
      const intent=navigationIntent;
      if(hidden||busy||working||intent?.kind!=='practice'||handledNavigation.current===intent.id)return;
      handledNavigation.current=intent.id;
      const current=getStore(),related=practiceTasks({state:current,slots,deckId:fleet,questState:current.questState});
      if(related.status!=='ready'||!related.tasks.some(task=>task.code===intent.code&&task.supported&&[2,3].includes(task.state))){
        setMessage({error:true,reason:'任务已变化或未同步，请重新选择任务'});setMessageCopied('');return;
      }
      const previous=pruneQuests(current.questState);
      selectQuests(previous.includes(intent.code)?previous:[...previous,intent.code].sort(),current.questState);
      changeQuestFocus(false);setMessage('');
    },[navigationIntent,hidden,busy,working]);
    React.useEffect(()=>{if(hidden||busy)return;let previous=getStore(),signature=pickerDataKey(previous);const timer=setInterval(()=>{
      if(isUpdatePaused(getController()))return;
      const next=getStore();
      const nextSignature=pickerDataKey(next);
      if(next.questState!==previous.questState||nextSignature!==signature){
        previous=next;signature=nextSignature;setRevision(v=>v+1);}},1000);return()=>clearInterval(timer);},[hidden,busy,slots,fleet,popup,trainingOpen]);
    React.useEffect(()=>drag(grid.current,(a,b)=>{
      setSlots(previous=>{const next=previous.slice();[next[a],next[b]]=[next[b],next[a]];return next;});
    },hidden||busy||working),[hidden,busy,working,slots]);
    React.useEffect(()=>{if(popupList.current)popupList.current.scrollTop=0;},[popup,search,shipType,shipLock,shipSort,equipmentGroup,equipmentCategory,equipmentSort]);
    // An opponent must be selected explicitly before generating a recommendation.
    const opponents=practice.opponents||[],selected=opponents.find(o=>o.id===opponentId)||null;
    const opponentKey=opponents.map(opponent=>opponent.id).join(',');
    useOpponentMotion(React,opponentList,hidden,!!practice.known,opponentKey,selected?.id);
    const selectionRef=React.useRef(null);selectionRef.current={opponentId:selected?.id??null,opponentKey};
    const lastOpponentList=React.useRef(null),accountId=store.info?.basic?.api_member_id??null;
    React.useEffect(()=>{if(updating||!practice.known)return;const previous=lastOpponentList.current;
      if(previous&&(previous.key!==opponentKey||previous.accountId!==accountId)){
        setOpenOpponents({});
        if(previous.selectedId!==(selected?.id??null)||previous.accountId!==accountId){
          setPracticeFormation('auto');
          if(previous.selectedId!=null){setPopup(null);setMessage('');}
        }
      }
      lastOpponentList.current={key:opponentKey,accountId,selectedId:selected?.id??null};},[practice.known,opponentKey,accountId,selected?.id,updating]);
    React.useEffect(()=>{if(hidden||busy||working){trainingPicker.dismiss();setTrainingOpen(false);}},[hidden,busy,working]);
    placementEffect(()=>{if(!trainingOpen||hidden||busy||working)return;const root=trainingAnchor.current,panel=trainingDialog.current;if(!root||!panel)return;
      const doc=root.ownerDocument,win=doc.defaultView;
      const place=()=>{const r=root.getBoundingClientRect(),width=Math.max(0,Math.min(r.width,doc.documentElement.clientWidth-24));panel.style.width=`${width}px`;
        panel.style.left=`${Math.max(12-r.left,Math.min(0,doc.documentElement.clientWidth-12-r.left-width))}px`;
        panel.style.maxHeight=`${Math.max(100,Math.min(560,doc.documentElement.clientHeight-r.bottom-18))}px`;};
      const outside=e=>{if(!root.contains(e.target)){trainingPicker.dismiss();setTrainingOpen(false);}};
      place();if(!trainingPicker.isHover())panel.querySelector('input[type=search]')?.focus({preventScroll:true});
      const pointerEnd=()=>setTimeout(()=>{trainingPointerInside.current=false;},0);
      doc.addEventListener('pointerdown',outside,true);doc.addEventListener('pointerup',pointerEnd,true);doc.addEventListener('pointercancel',pointerEnd,true);
      win.addEventListener('resize',place);doc.addEventListener('scroll',place,true);
      return()=>{trainingPointerInside.current=false;doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('pointerup',pointerEnd,true);
        doc.removeEventListener('pointercancel',pointerEnd,true);win.removeEventListener('resize',place);doc.removeEventListener('scroll',place,true);};
    },[trainingOpen,hidden,busy,working]);
    void revision;
    const trainingFit=usePortraitFit(React,trainingShipIds.length,hidden);
    const enemy=hidden?null:opponentProfile(store,selected),disabled=busy||working;
    const {forecast,experience,beginForecast,apply}=usePracticeForecast(React,{getStore,getController,store,slots,fleet,
      opponentId,selected,known:!!enemy?.known,ownFormation:practiceFormation,hidden,busy,working});
    // poi may mutate the observed store in place even while execution is busy.
    // Keep the displayed supply observation stable until the page resumes.
    const supplySnapshot=React.useRef({state:'unknown'});
    if(!hidden&&!busy)supplySnapshot.current=draftSupply(store,slots);
    if(hidden)return h('div',{className:'paa-workbench paa-practice','data-kind':'practice',hidden:true});
    if(selected)closingEnemy.current=enemy;
    const displayedEnemy=selected?enemy:closingEnemy.current||enemy;
    const filled=slots.filter(Boolean),scheme=W.scheme(slots,fleet),rows=V.fleetRows(store,scheme),rowById=new Map(rows.map(r=>[r.id,r]));
    if(!busy)moraleSnapshot.current=withMoraleBadges(store,filled,new Map());
    const targetFleet=store.info?.fleets?.[fleet-1],targetUnavailable=!targetFleet||!Array.isArray(targetFleet.api_mission)||Number(targetFleet.api_mission[0])!==0;
    const trainingSelected=new Set(trainingShipIds);
    const trainingAvailability=new Map((trainingOpen||trainingShipIds.length?V.rosterRows(store):[]).map(row=>[row.id,row.unavailable]));
    const trainingRows=(trainingOpen||trainingShipIds.length?Object.values(store.info.ships||{}):[]).map(ship=>{
      const master=store.const.$ships[ship.api_ship_id];if(!master)return null;
      const remodel=shipPicker.nextRemodel(master,ship);
      const id=Number(ship.api_id),typeId=Number(master.api_stype);
      return {id,name:master.api_name||'舰娘',level:Number(ship.api_lv)||0,remodel,typeId,remodelExperience:isRemodelSort(trainingSort)?remodelExperience(master,ship):null,locked:ship.api_locked==null?null:Number(ship.api_locked)===1,
        type:W.TYPES[typeId]||store.const.$shipTypes?.[typeId]?.api_name||'未知舰种',cond:Number(ship.api_cond)||0,masterId:ship.api_ship_id,unavailable:trainingAvailability.get(id)};
    }).filter(Boolean);
    const trainingQuery=normalizeName(trainingSearch).toLowerCase();
    const trainingMatches=trainingRows.filter(row=>(!trainingQuery||normalizeName(`${row.name} ${row.type} ${W.TYPES[row.typeId]?t(W.TYPES[row.typeId]):row.type} ${row.id} ${row.level} ${row.remodel}`).toLowerCase().includes(trainingQuery))&&
      (trainingType==='all'||shipPicker.shipGroup(row.typeId)===trainingType)&&
      (!trainingLock||row.locked===true))
      .sort((a,b)=>isRemodelSort(trainingSort)?compareRemodelExperience(a,b,trainingSort==='remodel-exp-desc'):trainingSort==='level-asc'?a.level-b.level||a.id-b.id:
        trainingSort==='name'?a.name.localeCompare(b.name,'ja')||b.level-a.level||a.id-b.id:b.level-a.level||a.id-b.id);
    const selectedNames=trainingShipIds.map(id=>trainingRows.find(row=>row.id===id)?.name||t('舰娘资料待同步'));
    const trainingLabel=selectedNames.length?selectedNames.join('、'):t('无特别指定');
    const trainingGraphs=trainingOpen&&Array.isArray(store.const?.$shipgraph)?new Map(store.const.$shipgraph.map(graph=>[Number(graph.api_id),graph])):null;
    let consumption;try{consumption=practiceResources.estimate(store,scheme,{enemy});}catch(_){consumption={status:'unknown',reason:'补给资料不足'};}
    const colors={S:'#e3bc65',A:'#7bc8a6',B:'#6aa6d8',C:'#d39b69',D:'#d87e80'};
    const summaryRows=forecast?.status==='estimated'?forecast.rows.slice(0,2):[];
    const forecastSummary=summaryRows.length?h('span',{className:'paa-practice-forecast-summary'},...summaryRows.flatMap((row,index)=>[
      ...(index?[' · ']:[]),h('span',{key:`${row.label}-${index}`,className:'paa-practice-forecast-summary-rank','data-rank':row.label,style:{'--paa-practice-rank-color':colors[row.label]||'var(--paa-muted)'}},`${rankText(row.label)} ${row.percent||t('少于 1')}%`)
    ])):null;
    const forecastChart=()=>{
      let start=0;const stops=forecast.rows.map(row=>{const end=start+row.count/forecast.samples*100,color=colors[row.label];const segment=`${color} ${start}% ${end}%`;start=end;return segment;});
      return h('div',{className:'paa-practice-forecast'},h('div',{className:'paa-practice-pie',role:'img',
        'aria-label':forecast.rows.map(row=>`${rankText(row.label)} ${row.percent||t('少于 1')}%`).join('，'),
        style:{background:`conic-gradient(${stops.join(',')})`}}),
      h('div',{className:'paa-practice-forecast-legend'},...forecast.rows.map(row=>h('div',{key:row.label},
        h('span',{className:'paa-practice-forecast-dot',style:{background:colors[row.label]}}),h('span',null,rankText(row.label)),
        h('span',{className:'paa-practice-forecast-bar','aria-hidden':true},h('span',{className:'paa-practice-forecast-bar-fill',style:{width:`${Math.max(0,Math.min(100,row.count/forecast.samples*100))}%`,background:colors[row.label]}})),
        h('strong',null,row.percent?`${row.percent}%`:'<1%')))));
    };
    const resourceSummary=()=>{
      if(consumption.status!=='known')return {items:[],detail:t(consumption.status==='empty'?'添加舰娘后计算':consumption.reason||'补给资料待确认')};
      const range=value=>value===null?t('待确认'):value.min===value.max?String(value.min):`${value.min}–${value.max}`;
      const referenceAir=forecast?.air?.status==='estimated'?forecast.air:null,referenceLoss=referenceAir?.bauxite;
      const items=[['燃料',String(consumption.fuel)],['弹药',range({min:consumption.ammoDay,max:consumption.ammoNight})],
        ['铝土',referenceLoss?range(referenceLoss):consumption.bauxite===null?t('待确认'):consumption.bauxite.max===0?'0':`≤${consumption.bauxite.max}`],...(consumption.hasJets?[['钢材',range(consumption.steel)]]:[])];
      const airNote=referenceLoss?'铝土按假设配装估算，实际受敌方防空与制空影响。':
        consumption.bauxite===null?'铝土消耗待确认。':consumption.bauxite.max===0?'无需补充舰载机。':'铝土为理论上限，并非平均消耗。';
      return {items,detail:[t('readability.resourceFull'),t(airNote),consumption.hasJets?t('喷式强袭可能额外消耗钢材。'):''].filter(Boolean).join('\n')};
    };
    const fmtRange=value=>!value?'—':value.min===value.max?String(value.min):`${value.min}–${value.max}`;
    let mechanisms=new Map(),speed=null,preview=null,ownAir=null;
    if(filled.length){
      try{speed=fleetSpeed(store,filled);mechanisms=fleetMechanisms(store,filled,speed,undefined,{conditionalGroundDouble:true,practice:true});}catch(_){}
      if(filled.some(slot=>!mechanisms.get(slot.id)?.some(badge=>badge.key==='speed')))mechanisms=withSpeedBadges(store,filled,mechanisms);
      if(busy){preview=previewRef.current?.value||null;if(previewRef.current)previewRef.current.wasBusy=true;}
      else if(!previewRef.current?.wasBusy&&previewRef.current?.slots===slots&&previewRef.current?.fleet===fleet)preview=previewRef.current.value;
      else{try{preview=getController()?.preview('fleet',scheme);}catch(_){}previewRef.current={slots,fleet,value:preview};}
      try{
        const projected=filled.map(entry=>{
          const target=projectShip(store,entry.id,{slots:entry.slots,ex:entry.ex??-1});
          // Practice assumes a full resupply. Ordinary patrol planes do not
          // contribute to air power; the 20th Squadron is a special case.
          const aircraft=target.after.slots.map(id=>{
            const item=store.info.equips[id],master=store.const.$equips[item?.api_slotitem_id],type=Number(master?.api_type?.[2]);
            return type===26&&![489,491].includes(Number(item?.api_slotitem_id))&&!/20戦隊/.test(master?.api_name||'')?-1:id;
          });
          return {...target,ship:{...target.ship,api_onslot:target.master.api_maxeq},before:{...target.before,slots:aircraft},after:{...target.after,slots:aircraft}};
        });
        ownAir=airPower(store,projected);
      }catch(_){ownAir={status:'unknown',reason:'航空资料不足'};}
    }
    const applyDisabled=disabled||targetUnavailable||!preview||filled.some(slot=>!store.info?.ships?.[slot.id]);
    const applyDraft=e=>{
      if(busy){if(!stopping)onStop?.(e);return;}
      if(applyDisabled)return;
      const current=getStore(),activeQuests=pruneQuests(current.questState);
      const fail=reason=>{setMessage({error:true,reason});setMessageCopied('');};
      const questError=applySelectionError(activeQuests,completedQuests,current.questState);
      if(questError)return fail(questError);
      let submitted=equivalentEquipment.equivalentEquipmentScheme(current,slots,fleet);
      if(activeQuests.length){
        const goals=practiceTasks({state:current,slots,deckId:fleet}).tasks.filter(task=>activeQuests.includes(task.code))
          .flatMap(task=>task.goals.filter(goal=>goal.kind==='factoryEquip'));
        const ready=plan=>goals.every(goal=>factoryPlacement(goal,current,plan)?.complete);
        // A retained equivalent item may be locked and ineligible for exchange.
        if(!ready(scheme))return fail(t('演习方案未满足第一舰队旗舰的装备要求，请重新补全'));
        if(!ready(submitted))submitted=scheme;
      }
      setMessage('');return apply(current,submitted,onApply);
    };
    const supply=supplySnapshot.current,canAutoSupply=automaticOperations&&!busy&&!applyDisabled&&getController()?.getExperimentalSettings?.()?.recognitionMode==='controls';
    const supplyHint=filled.length&&supply.state==='unknown'?'配装后补给需求待确认':canAutoSupply&&supply.state==='low'?'点击应用将尝试自动补给；完成后请核对舰队状态':undefined;
    const metrics=()=>{
      const airValue=ownAir?.status==='range'?fmtRange(ownAir):filled.length?t('待确认'):'—';
      const opponentAir=forecast?.air?.status==='estimated'?forecast.air:null;
      const stateNames={supremacy:'空确',superiority:'空优',parity:'空均',disadvantage:'空劣',loss:'空丧',noAirBattle:'无航空战'};
      const stateText=opponentAir?.states?.length?opponentAir.states.map(state=>t(stateNames[state]||'待确认')).join('～'):null;
      const airWarning=!!opponentAir?.states?.some(state=>state==='loss'||state==='disadvantage');
      const metricIcon=(kind)=>h('svg',{viewBox:'0 0 16 16','aria-hidden':true},kind==='warning'?
        h('path',{d:'M8 2 15 14H1ZM8 6v4m0 2v.1'}):
        [h('circle',{key:'outline',cx:8,cy:8,r:6}),h('path',{key:'mark',d:kind==='check'?'m5 8 2 2 4-4':'M5 8h6'})]);
      const airHint=opponentAir?t('假设对手配装 · 敌方 {value}',{value:fmtRange(opponentAir.enemyAirPower)}):t(!selected?'选择对手后可参考制空状态':!enemy.known?'对手舰队资料待同步':'对手制空待确认');
      const airDetail=[filled.length?t('我方制空：{value}（满载）',{value:airValue}):t('添加舰娘后显示我方制空'),ownAir?.reason&&t(ownAir.reason),
        opponentAir?t('敌方制空：{value}（假设可开发装备）',{value:fmtRange(opponentAir.enemyAirPower)}):airHint,
        stateText?t('预计：{value}',{value:stateText}):''].filter(Boolean).join('\n');
      const flag=experience?.status==='estimated'?experience.ships.find(row=>row.flagship):null;
      const escorts=experience?.status==='estimated'?experience.ships.filter(row=>!row.flagship&&row.normal):[];
      const escort=escorts.length?{min:Math.min(...escorts.map(row=>row.normal.min)),max:Math.max(...escorts.map(row=>row.normal.max))}:null;
      const expRows=(experience?.ships||[]).map(row=>{const ship=store.info.ships[row.id],master=store.const.$ships[ship?.api_ship_id];
        return [`${master?.api_name||t('舰娘')}${row.flagship?t('（旗舰）'):''}`,fmtRange(row.normal),fmtRange(row.mvp)];});
      const expDetail=experience?.status==='estimated'?metricTooltips.attributes({title:t('经验参考'),sections:[{title:t('模拟战果范围'),columns:[t('舰娘'),t('普通'),'MVP'],rows:expRows}],
        notes:[t('根据模拟战果估算；普通经验不含 MVP，被击沉无经验。'),...(experience.sOnly?[t('S 胜显示参考值，实际可能波动。')]:[]),...(experience.notes?.some(note=>note.includes('练巡'))?[t('练巡加成按资料估算。')]:[])]}):{'data-tooltip':t(experience?.reason||(!selected?'选择对手后计算':!filled.length?'添加舰娘后计算':'经验资料待确认'))};
      const xpValue=flag?.normal?(experience.sOnly?t('约 {value}',{value:flag.representativeNormal}):fmtRange(flag.normal)):selected&&filled.length?t('待确认'):'—';
      const xpHint=escort?t('随伴 {value}',{value:fmtRange(escort)}):t(experience?.status==='estimated'?'参考模拟战果':!selected?'选择对手后计算':!filled.length?'添加舰娘后计算':experience?.reason||'经验资料待确认');
      const resources=resourceSummary();
      return h('div',{className:'paa-wb-metrics','data-columns':3,'aria-label':t('经验、制空与资源消耗'),'aria-live':'polite'},
        h('div',{className:'paa-wb-metric speed','data-tier':experience?.status==='estimated'?'2':'0','data-has-requirement':'true',tabIndex:0,'aria-label':t('旗舰经验参考：{value}',{value:xpValue}),...expDetail},
          h('svg',{viewBox:'0 0 16 16','aria-hidden':true},h('circle',{cx:8,cy:8,r:5,fill:'none',stroke:'currentColor',strokeWidth:1.6}),h('path',{d:'m5.5 8 1.5 1.5 3-3',fill:'none',stroke:'currentColor',strokeWidth:1.4})),
          h('strong',null,t('旗舰经验 {value}',{value:xpValue})),h('small',null,xpHint)),
        h('div',{className:'paa-wb-metric air','data-tone':stateText?(airWarning?'warning':'blue'):'neutral',tabIndex:0,'aria-label':t('综合制空 {value}',{value:airValue})+(stateText?'，'+t('预计{value}',{value:stateText}):''),'data-tooltip':airDetail},
          h('span',{className:'paa-wb-metric-state'},metricIcon(airWarning?'warning':stateText?'check':'neutral'),stateText?t('预计{value}',{value:stateText}):t('综合制空')),h('strong',{'data-label':t('我方')},airValue),h('small',null,airHint)),
        h('div',{className:'paa-wb-metric los paa-practice-resources','data-tone':resources.items.length?'green':'neutral',tabIndex:0,'aria-label':t('预计资源消耗'),'data-tooltip':resources.detail},
          h('span',{className:'paa-wb-metric-state'},metricIcon(resources.items.length?'check':'neutral'),t('预计消耗')),
          h('small',{className:'paa-practice-resource-items'},resources.items.length?resources.items.map(([name,value])=>h('span',{className:'paa-practice-consumption-item',key:name,'aria-label':`${t(name)} ${value}`},
            h(ResourceIcon,{name,size:14}),h('span',null,value))):resources.detail)));
    };
    const enemyShip=(s,index)=>{
      const name=s.master.api_name||t('舰娘'),portrait=V.portraitUrl(store,s.masterId),typeId=s.master.api_stype,knownType=W.TYPES[typeId],type=knownType?t(knownType):store.const.$shipTypes?.[typeId]?.api_name||t('未知舰种');
      return h('div',{className:'paa-practice-enemy-ship',key:index},
        h('div',{className:'paa-practice-enemy-head'},h('span',{className:'paa-practice-enemy-index','aria-hidden':true},index+1),h('span',{className:'paa-practice-enemy-portrait'},h('span',null,name.slice(0,2)),portrait?h('img',{src:portrait,alt:'',draggable:false,onError:e=>{e.currentTarget.style.display='none';}}):null),
          h('div',{className:'paa-practice-enemy-identity'},h('strong',null,name),h('small',null,`${type} · ${s.level?`Lv.${s.level}`:t('等级待同步')}`))));
    };
    const choose=(index,slot)=>{setSearch('');if(slot===undefined){const ship=store.info.ships[slots[index]?.id],type=store.const.$ships[ship?.api_ship_id]?.api_stype;
      setShipType(type!=null?`type:${type}`:'all');setShipSort('level-desc');}else{
      setEquipmentCategory(null);setEquipmentGroup(null);setEquipmentSort('default');}setPopup({index,slot});};
    const replacementShip=popup?.slot===undefined&&slots[popup?.index]?store.info.ships[slots[popup.index].id]:null;
    const replacementType=replacementShip&&store.const.$ships[replacementShip.api_ship_id]?.api_stype;
    const replacementTypeLabel=W.TYPES[replacementType]||store.const.$shipTypes?.[replacementType]?.api_name||'未知舰种';
    const selection={kind:'practice',filters:automaticFilters,fleet};
    const equipmentView=equipmentCache&&!busy?equipmentCache.get(store,slots,search,selection):null;
    const pickRows=popup&&popup.slot===undefined?W.replacementCandidates(store,slots,popup.index,search,'all',selection,shipPickerCache.current.get(store,selection),{sortFirstFleet:false})
      .filter(row=>(shipType==='all'||(shipType.startsWith('type:')?String(row.typeId)===shipType.slice(5):shipPicker.shipGroup(row.typeId)===shipType))&&shipPicker.matchesLock(store,row.id,shipLock))
      .map(row=>isRemodelSort(shipSort)?{...row,remodelExperience:remodelExperience(store.const.$ships[store.info.ships[row.id]?.api_ship_id],store.info.ships[row.id])}:row)
      .sort((a,b)=>isRemodelSort(shipSort)?compareRemodelExperience(a,b,shipSort==='remodel-exp-desc'):shipSort==='level-asc'?a.level-b.level||a.id-b.id:
        shipSort==='name'?a.name.localeCompare(b.name,'ja')||b.level-a.level||a.id-b.id:b.level-a.level||a.id-b.id):[];
    const currentEquipment=popup?.slot!==undefined?(popup.slot==='ex'?slots[popup.index]?.ex:slots[popup.index]?.slots[popup.slot]):null;
    const refreshEquipment=work(async(next)=>{
      const acceptForecast=beginForecast();
      const initialStore=getStore(),startSelection={...selectionRef.current},channel=calculationChannel.current;
      const progress=createCalculationProgress();let active=true;
      const publish=value=>{channel.progress=progress.snapshot();channel.value=value;for(const listener of channel.listeners)listener(value);};
      publish(progress.update({stage:'prepareEquipment'}));
      progressTimer.current=setInterval(()=>{const value=progress.tick();if(value)publish(value);},1000);
      setWorking(true);
      await new Promise(resolve=>setTimeout(resolve,20));
      try{
        const service=getController(),{snapshotId}=service.createSnapshot();
        const held=next.filter(Boolean).map(slot=>({...slot,pin:true}));
        const questCodes=pruneQuests(getStore().questState);
        const result=await service.recommendPracticeFleet({snapshotId,fleet,slots:held,opponent:selected,
          ...questCodes.length?{questCodes}:{},
          capacity:held.length,trainingShipIds:[],equipmentOnly:true,includeForecast:true,ownFormation:practiceFormation},value=>{if(active)publish(progress.update(value));});
        if(selectionRef.current.opponentId!==startSelection.opponentId||selectionRef.current.opponentKey!==startSelection.opponentKey)return;
        const current=getStore();
        if(current.info!==initialStore.info||current.const!==initialStore.const)throw Error('舰队资料已变化，请重新补全');
        const updated=W.withEquipment(next,result.scheme);
        service.preview('fleet',W.scheme(updated,fleet));
        acceptForecast(updated,result.practiceCombat);
        updateSlots(updated);
      }catch(error){setMessage({error:true,key:'自动配装未完成：{reason}',reason:practiceError(error,'请重新补全')});setMessageCopied('');}
      finally{active=false;clearInterval(progressTimer.current);progressTimer.current=null;setWorking(false);}
    });
    const pick=row=>{const next=slots.slice(),replacing=popup.slot===undefined&&!!next[popup.index];
      if(popup.slot===undefined){if(next[popup.index]?.id===row.id){setPopup(null);return;}next[popup.index]={...W.entry(store,row.id),pin:true};}
      else{const old=next[popup.index],s={...old,slots:old.slots.slice(),keep:{...old.keep,[popup.slot]:true}};if(popup.slot==='ex')s.ex=row.id;else s.slots[popup.slot]=row.id;next[popup.index]=s;}
      const hint=Number.isInteger(popup.slot)?W.manualSlotHint(store,next[popup.index]):'';
      updateSlots(next);setPopup(null);setMessage(hint?{error:true,reason:hint}:'');if(replacing)return refreshEquipment(next);};
    const errorShips=message?.reason?.code==='PRACTICE_QUEST_NO_FLEET'&&Array.isArray(message.reason.details?.excludedFleetShips)?
      message.reason.details.excludedFleetShips.filter(ship=>Number.isSafeInteger(ship.id)&&ship.id>0):[];
    const pinErrorShip=ship=>{
      if(disabled)return;
      const result=pinShip(getStore(),slots,ship,trainingShipIds);
      if(result.status!=='ok'){setErrorActionStatus({status:result.status,revision:errorRevision});return;}
      updateSlots(result.slots);setCompletedQuests([]);setMessageCopied('');
      const remaining=errorShips.filter(item=>item.id!==ship.id&&(!ship.requirementKey||item.requirementKey!==ship.requirementKey));
      if(!remaining.length){setMessage({key:'已固定 {reason}，请重新一键补全',reason:ship.name});return;}
      setMessageValue({...message,reason:{...message.reason,details:{...message.reason.details,excludedFleetShips:remaining}}});
      setErrorActionStatus({status:'ok',name:ship.name,revision:errorRevision});
    };
    const errorActionText=status=>status?.status==='ok'?t('已固定 {name}',status):t(({stale:'舰娘资料已变化，请重新补全',
      expedition:'舰娘正在远征，无法固定',repairing:'舰娘正在入渠，无法固定',family:'草稿已有同舰的其他实例，请先调整',
      full:'舰队草稿已满，请先移除一艘舰娘',position:'任务要求的舰位已占用，请先调整草稿',pool:'请先将该舰加入优先培养名单'})[status?.status]||'舰娘资料已变化，请重新补全');
    const complete=work(async()=>{if(disabled||!selected)return;const startSelection={...selectionRef.current},acceptForecast=beginForecast();
      let activeQuestCodes=pruneQuests(getStore().questState);
      let completedTasks=[];
      const progress=createCalculationProgress(),channel=calculationChannel.current;
      const publish=value=>{channel.progress=progress.snapshot();channel.value=value;for(const listener of channel.listeners)listener(value);};
      publish(progress.update({stage:'prepare'}));
      progressTimer.current=setInterval(()=>{const value=progress.tick();if(value)publish(value);},1000);
      setWorking(true);setMessage('');
      // Allow React to display the stable calculation overlay before snapshot preparation.
      await new Promise(resolve=>setTimeout(resolve,20));
      try{
      activeQuestCodes=freshQuests(activeQuestCodes,getStore().questState);
      if(activeQuestCodes.length){
        const current=getStore(),related=practiceTasks({state:current,slots,deckId:fleet,questState:current.questState});
        if(related.status!=='ready'||activeQuestCodes.some(code=>!related.tasks.some(task=>task.code===code)))throw Error('所选任务已变化或尚未同步，请重新选择');
        if(activeQuestCodes.some(code=>!related.tasks.find(task=>task.code===code)?.supported))throw Error('所选演习任务的编成资料尚未收录，暂无法按任务补全');
        completedTasks=completedSelection(activeQuestCodes,related.tasks);
      }
      const service=getController(),{snapshotId}=service.createSnapshot();
      // Snapshot creation may observe a claim after the initial validation.
      if(freshQuests(activeQuestCodes,getStore().questState)!==activeQuestCodes)return;
      const result=await service.recommendPracticeFleet({snapshotId,fleet,slots,opponent:selected,capacity:6,trainingShipIds,includeForecast:true,...activeQuestCodes.length?{questCodes:activeQuestCodes}: {}},value=>publish(progress.update(value)));
      if(activeQuestCodes.length){const current=getStore(),related=practiceTasks({state:current,slots,deckId:fleet,questState:current.questState});
        if(freshQuests(activeQuestCodes,current.questState)!==activeQuestCodes)return;
        if(related.status!=='ready'||activeQuestCodes.some(code=>!related.tasks.some(task=>task.code===code)))throw Error('所选任务已变化，请重新选择');}
      if(selectionRef.current.opponentId!==startSelection.opponentId||selectionRef.current.opponentKey!==startSelection.opponentKey)return;
      const old=new Map(slots.filter(Boolean).map(s=>[s.id,s]));
      const next=result.scheme.ships.map(s=>({...s,pin:!!old.get(s.id)?.pin,keep:old.get(s.id)?.keep||{}})).concat(Array(Math.max(0,6-result.scheme.ships.length)).fill(null));
      acceptForecast(next,result.practiceCombat);updateSlots(next);setCompletedQuests(completedTasks);
      if(selectionRef.current.opponentId===startSelection.opponentId&&selectionRef.current.opponentKey===startSelection.opponentKey){
        let recommendation=null;try{recommendation=practiceForecast.recommendFormation(store,result.scheme,enemy);}catch(_){}
        setPracticeFormation(recommendation||'auto');
      }
      if(result.planningOnly)setMessage('方案包含目前不能编入的舰娘，请等待远征或入渠结束。');
      else if(!result.enemyKnown)setMessage('尚未取得完整对手编成，已按通用演习配装。');
    }catch(error){setMessage({error:true,reason:practiceError(error,'未找到可用编成')});setMessageCopied('');}finally{clearInterval(progressTimer.current);progressTimer.current=null;setWorking(false);}});
    const card=(slot,index)=>{
      if(!slot)return h('button',{type:'button',className:'paa-wb-empty',key:`empty-${index}`,'data-fleet-slot':index,'data-empty':'true',disabled,onClick:()=>choose(index)},h('span',null,'＋'),t('第 {n} 位 · 选择舰娘',{n:index+1}));
      const ship=store.info.ships[slot.id],master=ownedShipMaster(store,ship),row=rowById.get(slot.id);if(!ship||!master||!row)return h('div',{key:slot.id,className:'paa-wb-empty'},t('舰娘资料待同步'));
      const detailId=`paa-practice-stats-${slot.id}`;
      const gear=k=>{const eq=row.gearIcons.find(x=>x.slot===k),type=store.const.$equips[store.info.equips[eq?.id]?.api_slotitem_id],capacity=aircraftCapacity(master,type,k);
        const tooltip=V.equipmentTooltipProps(eq);
        return h('button',{key:k,type:'button',disabled,className:'paa-wb-gear',...tooltip,'data-tooltip-focus-only':true,'data-equipment-tooltip-group':eq?true:undefined,onClick:()=>choose(index,k)},
          h('span',{className:'paa-wb-slot-label'},k==='ex'?t('增'):k+1),eq?h(EquipmentIcon,{item:eq}):h('span',{className:'paa-wb-gear-empty'},'＋'),
          proficiency.slotName(h,eq,t('空槽'),{className:'paa-wb-gear-name',...(eq?tooltip:{})}),
          capacity!==undefined?h('span',{className:'paa-wb-aircraft-count'},t('{n} 架',{n:capacity??'—'})):null);};
      return h('article',{key:slot.id,className:'paa-wb-ship','data-fleet-slot':index,'data-ship-id':slot.id},h('div',{className:'paa-fleet-ship-heading'},
        h('div',{className:'paa-wb-ship-head'},shipPortrait(h,{...row,sparkled:shipPortrait.hasSparkle(moraleSnapshot.current.get(slot.id))},{tag:'button',props:{type:'button',className:'paa-wb-portrait paa-fleet-portrait-toggle',disabled,'aria-expanded':!!attributeDetails[slot.id],
          'aria-controls':detailId,'aria-label':t('{name}：属性',{name:row.name}),'data-tooltip':attributeDetails[slot.id]?undefined:t('查看属性'),onClick:e=>details.toggle(setAttributeDetails,slot.id,e)}}),
          h('div',{className:'paa-wb-identity'},h('strong',null,row.name),h('small',null,`${index===0?t('旗舰'):t('第 {n} 位',{n:index+1})} · ${W.TYPES[master.api_stype]?t(W.TYPES[master.api_stype]):row.type} · Lv.${row.level}`)),
          h('div',{className:'paa-wb-ship-actions'},h('button',{type:'button',className:'paa-wb-replace',disabled,onClick:()=>choose(index)},t('换船')),
            h('button',{type:'button',className:'paa-wb-remove',disabled,onClick:()=>updateSlots(slots.filter((_,i)=>i!==index).concat(null))},t('移除')))),
        collapse(h,{open:attributeDetails[slot.id],id:detailId},h('dl',{className:'paa-fleet-ship-stats','aria-label':t('草稿配装属性')},
          ...details.displayStats(attributeCache.current,store,slot,attributeDetails[slot.id]).map(s=>h('div',{key:s.label},h('dt',null,statIcon.react(React,s.label),t(s.label)),details.value(h,s,t)))))),
        h(BadgeRow,{className:'paa-wb-mechanisms',label:t('当前配装机制')},...badges(selectBadges('practice',[...(moraleSnapshot.current.get(slot.id)||[]),...(mechanisms.get(slot.id)||[])]))),
        h('div',{className:'paa-wb-gears'},...slot.slots.map((_,i)=>gear(i)),ship.api_slot_ex!==0?gear('ex'):unopenedExpansionSlot(h,t)),
        h(ExecutionCard,{running:!!(busy&&!hidden&&executionPlan?.fleet===fleet&&executionPlan.targets?.[index]===slot.id),stopping,fleet,index,ship:slot.id}));
    };
    const chooseOpponent=o=>{
      if(disabled)return;
      if(o.id===selected?.id){setOpenOpponents(previous=>({...previous,[o.id]:!previous[o.id]}));return;}
      // Keep the outgoing and incoming IDs open during the synchronous
      // selection change so the fixed panel never briefly closes.
      setOpenOpponents(previous=>({...previous,[o.id]:true}));
      selectionRef.current={opponentId:o.id,opponentKey};updateSlots(empty());setCompletedQuests([]);setPopup(null);setMessage('');setPracticeFormation('auto');setOpponentId(o.id);
    };
    const clearOpponent=()=>{
      if(disabled||!selected)return;
      selectionRef.current={opponentId:null,opponentKey};setOpenOpponents({});setOpponentId(0);
    };
    const calculationOverlay=extra=>working?h('div',{className:'paa-wb-calculating paa-wb-fleet-overlay'+(extra?' '+extra:''),role:'status','data-activity':'complete'},
      h('span',{className:'paa-wb-calculation-label'},h('span',{className:'paa-wb-calculation-heading'},
        h('span',{className:'paa-wb-calculation-spinner','aria-hidden':true}),t('计算中')),
        h(CalculationProgress,{channel:calculationChannel.current}))):null;
    return h('div',{className:'paa-workbench paa-practice','data-kind':kind,'data-calculating':working},h('div',{className:'paa-wb-columns'},
      h('section',{className:'paa-wb-left',ref:questFocusRef,'data-quest-focus':questsOpen||undefined,'aria-busy':working,inert:working?'':undefined},
        questFocus.rows(h,[{key:'training',label:t('优先培养舰娘'),value:selectedNames.join('、')||t('无特别指定')},
          {key:'opponent',label:t('演习对手'),value:selected?.name||'—'},
          {key:'forecast',label:t('战况预测'),value:forecastSummary||'—'}],()=>changeQuestFocus(false),questsOpen),
        h('div',{className:'paa-wb-context-controls paa-practice-context'},
        h('div',{className:'paa-practice-training',ref:trainingAnchor,onPointerEnter:trainingHoverMove,onPointerMove:trainingHoverMove,onPointerLeave:trainingPicker.leave,
          onClickCapture:event=>{if(trainingPicker.isHover()&&!event.target?.closest?.('.paa-practice-training-clear,.paa-practice-training-portrait'))trainingPicker.guardClick(event);},
          onKeyDown:e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeTraining();}},
          onBlur:e=>{const anchor=e.currentTarget;if(anchor.contains(e.relatedTarget))return;
            setTimeout(()=>{if(!trainingPointerInside.current&&(!anchor.isConnected||!anchor.contains(anchor.ownerDocument.activeElement))){
              trainingPicker.dismiss();setTrainingOpen(false);}},0);}},
          h('div',{role:'button',tabIndex:disabled?-1:0,ref:trainingTrigger,className:'paa-practice-training-trigger','aria-disabled':disabled||undefined,'aria-label':t('优先培养舰娘：{name}',{name:trainingLabel}),'aria-haspopup':'dialog','aria-expanded':trainingOpen,
            onClick:trainingPicker.click,onKeyDown:event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();trainingPicker.click();}}},
            h('span',{className:'paa-practice-training-title'},h('span',{className:'paa-practice-training-title-label'},t('优先培养舰娘')),h('span',{className:'paa-area-chevron','aria-hidden':true})),
            trainingShipIds.length?h('span',{className:'paa-practice-training-portraits',ref:trainingFit.row,'data-compact':trainingFit.compact||undefined,'aria-label':trainingLabel},
              ...trainingShipIds.slice(0,trainingFit.visible).map((id,index)=>{const ship=store.info.ships[id];return shipPortrait(h,{name:selectedNames[index],...V.shipPortrait(store,ship),sparkled:shipPortrait.isSparkled(ship?.api_cond)},
                {tag:'span',fallbackText:selectedNames[index],props:{className:'paa-practice-training-portrait',key:id,'data-tooltip':trainingPortraitTooltip(store.const.$ships[ship?.api_ship_id],ship,selectedNames[index]),'data-tooltip-anchor-self':true},extra:[h('button',{type:'button',className:'paa-practice-training-remove',disabled,'aria-label':t('移除{name}',{name:selectedNames[index]}),
                  onClick:event=>{event.stopPropagation();setTrainingShipIds(previous=>previous.filter(shipId=>shipId!==id));}},'×')]});}),
              trainingShipIds.length>trainingFit.visible?h('span',{className:'paa-practice-training-more',key:'more','aria-hidden':true},`+${trainingShipIds.length-trainingFit.visible}`):null):
              h('span',{className:'paa-practice-training-empty-hint'},trainingLabel)),
          h('button',{type:'button',className:'paa-practice-training-clear',disabled:disabled||!trainingShipIds.length,'aria-label':t('清空优先培养舰娘'),
            onClick:event=>{event.stopPropagation();setTrainingShipIds([]);}},t('一键清空')),
          trainingOpen&&!disabled?h('section',{ref:trainingDialog,className:'paa-practice-training-panel',role:'dialog','aria-label':t('选择要培养的舰娘'),
            onKeyDownCapture:trainingPicker.engageKeyboard,onPointerDownCapture:event=>{trainingPointerInside.current=true;trainingPicker.engagePointer(event);}},
            h('div',{className:'paa-mission-controls paa-practice-training-controls'},
              h('input',{type:'search',className:'paa-practice-training-search',value:trainingSearch,placeholder:t('舰名 / 舰种 / ID'),'aria-label':t('搜索舰娘'),
                onPointerDown:()=>{editingTrainingSearch.current=true;},onCompositionStart:()=>{editingTrainingSearch.current=true;},
                onBlur:()=>{editingTrainingSearch.current=false;},onChange:e=>{editingTrainingSearch.current=true;setTrainingSearch(e.target.value);}}),
              h(Dropdown,{'aria-label':t('排序方式'),value:trainingSort,onChange:setTrainingSort,
                options:[['level-asc','等级从低到高'],['level-desc','等级从高到低'],['remodel-exp','距改造经验由少到多'],['remodel-exp-desc','距改造经验由多到少'],['name','舰名排序']].map(([key,label])=>[key,t(label)])}),
              h('div',{className:'paa-practice-training-checks'},
                h('label',null,h('input',{type:'checkbox','aria-label':t('已锁定'),checked:trainingLock,onChange:e=>setTrainingLock(e.target.checked)}),t('已锁定')))),
            h('div',{className:'paa-practice-training-tabs',role:'group','aria-label':t('舰种筛选')},
              h('div',{className:'paa-practice-training-filter-options'},
              ...[['all','全部'],...shipPicker.SHIP_GROUPS].map(([key,label])=>
                h('button',{key,type:'button','aria-pressed':trainingType===key,onClick:()=>setTrainingType(key)},t(label))))),
            trainingShipIds.length>6?h('p',{className:'paa-practice-training-pool-note'},t('仅从已选舰娘中补全')):null,
            h(TrainingList,{rows:trainingMatches,selected:trainingSelected,store,graphs:trainingGraphs,listRef:trainingList,onChange:setTrainingShipIds,
              search:trainingSearch,type:trainingType,sort:trainingSort,lock:trainingLock})):null)),
        h('section',{className:'paa-practice-block paa-practice-opponent-section','data-known':!!practice.known},h('div',{className:'paa-practice-opponent-header'},h('h3',{'data-tooltip':practice.known?t('舰队可能随时变化，显示最近同步的资料。'):undefined},t('演习对手')),
          h('button',{type:'button',className:'paa-practice-opponent-clear',disabled:disabled||!selected,'aria-label':t('取消选择演习对手'),onClick:clearOpponent},t('取消选择'))),
        h('p',{className:'paa-muted paa-practice-cache-note'},t(practice.known?'舰队可能随时变化，显示最近同步的资料。':'等待游戏空闲后同步演习对手。')),
        h('div',{className:'paa-practice-opponent-layout','data-open':practice.known&&!!selected&&!!openOpponents[selected.id],'data-has-opponents':practice.known&&opponents.length>0},
        h('div',{className:'paa-practice-opponents',ref:opponentList},
        h('span',{className:'paa-practice-opponent-indicator','aria-hidden':true}),...(practice.known?opponents:[]).map(o=>{
          const master=store.const.$ships[o.flagship],img=master?V.portraitUrl(store,o.flagship):null;
          const rank=/^(SS|S|A|B|C|D|E)$/.test(o.rank||'')?o.rank:null,win=rank&&['SS','S','A','B'].includes(rank);
          const result=rank?rankText(rank):null,open=o.id===selected?.id&&!!openOpponents[o.id],detailId='paa-practice-opponent-detail',shipCount=Array.isArray(o.ships)?o.ships.length:null;
          const visualSelected=o.id===selected?.id;
          return h('div',{key:o.id,className:'paa-practice-opponent-item','data-selected':visualSelected,'data-expanded':open,'data-disabled':!!disabled,onClick:()=>chooseOpponent(o)},h('div',{className:'paa-practice-opponent-row'},
            h('button',{type:'button',className:'paa-practice-opponent-select',disabled,'aria-pressed':visualSelected,
            'aria-expanded':visualSelected?open:undefined,'aria-controls':visualSelected?detailId:undefined,
            'aria-label':t('{n} 号对手 {name}，{rank}，Lv.{level}，{comment}{result}',{n:o.index,name:o.name||t('对手'),rank:o.admiralRank||t('军衔待同步'),level:o.level??t('未知'),comment:o.comment==null?t('签名待同步'):o.comment||t('无签名'),result:result?`，${result}`:''}),onClick:event=>{event?.stopPropagation?.();chooseOpponent(o);}},
            h('span',{className:'paa-practice-opponent-portrait','aria-hidden':true},img?h('img',{src:img,alt:'',draggable:false}):null),
            h('span',{className:'paa-practice-opponent-body'},
              h('span',{className:'paa-practice-opponent-heading'},h('strong',null,o.name||t('对手')),
                h('small',null,o.admiralRank||t('军衔待同步')),h('small',null,`Lv.${o.level??'—'}`)),
              h('small',{className:'paa-practice-opponent-comment','data-tooltip':o.comment??undefined},o.comment==null?t('签名待同步'):o.comment||t('无签名'))),
            h('span',{className:'paa-practice-rank','data-outcome':rank?(win?'win':'loss'):undefined,'aria-hidden':true},
              rank?h('span',null,t(win?'胜利':'败北')):null,rank?h('strong',null,rank):null)),
            visualSelected&&open?null:h('button',{type:'button',className:'paa-practice-opponent-toggle',disabled,'aria-expanded':open,'aria-controls':detailId,
              'aria-label':t('{verb}{name}的舰队，{count}',{verb:t(open?'收起':'展开'),name:o.name||t('第 {n} 位对手',{n:o.index}),count:shipCount===null?t('舰船数量待同步'):t('{n} 艘',{n:shipCount})}),onClick:event=>{event?.stopPropagation?.();chooseOpponent(o);}},
              h('span',{className:'paa-practice-opponent-count','aria-hidden':true},shipCount===null?'—':t('{n}艘',{n:shipCount})),
              h('svg',{viewBox:'0 0 16 16','aria-hidden':true},h('path',{d:'m6 4 4 4-4 4'})))));
        }),...Array.from({length:Math.max(0,5-(practice.known?opponents.length:0))},(_,index)=>
          h('div',{key:`placeholder-${index}`,className:'paa-practice-opponent-placeholder','aria-hidden':true}))),
        h('aside',{id:'paa-practice-opponent-detail',className:'paa-practice-enemy-detail','data-open':practice.known&&!!selected&&!!openOpponents[selected.id],
          'aria-hidden':!practice.known||!selected||!openOpponents[selected.id],inert:!practice.known||!selected||!openOpponents[selected.id]?'':undefined},
          h('div',{className:'paa-practice-enemy-content'},!displayedEnemy.known?h('p',{className:'paa-muted'},t('对手舰队资料待同步。')):
            h('div',{className:'paa-practice-enemy-ships','aria-label':t('对手编成')},...displayedEnemy.ships.map(enemyShip)))))),
        h('section',{className:'paa-practice-block paa-practice-forecast-section'},forecast?.status==='estimated'?
          h('div',{className:'paa-practice-forecast-detail'},h('h3',null,t('战况预测')),
            h('div',null,forecastChart())):
          h(React.Fragment,null,h('h3',null,t('战况预测')),
            h('p',{className:'paa-muted'},t(!selected?'选择对手后查看。':!enemy.known?'对手舰队资料待同步。':!filled.length?'添加己方舰娘后查看。':forecast?.reason||'战斗资料不足。')))),
        h(QuestSection,{state:store,slots,deckId:fleet,kind:'practice',onNavigateQuest,questState:quest,paused:hidden||busy,disabled,open:questsOpen,onOpenChange:changeQuestFocus,listTasks:practiceTasks,countTasks:countPracticeQuests,
          selectedQuests,onToggleQuest:code=>{if(!disabled){const state=getStore().questState,current=pruneQuests(state);selectQuests(current.includes(code)?current.filter(item=>item!==code):[...current,code].sort(),state);setCompletedQuests(current=>current.filter(task=>task.code!==code));setMessage('');}},
          onClearQuests:()=>{if(!disabled){selectQuests([]);setCompletedQuests([]);setMessage('');}}})),
      h('section',{className:'paa-wb-right'},h('div',{className:'paa-wb-command-area','data-running':!!busy},h('div',{className:'paa-wb-command-row'},
        h('div',{className:'paa-wb-edit-controls'},h('button',{type:'button',className:'paa-wb-complete',disabled:disabled||!selected,onClick:complete},
          h('svg',{width:15,height:15,viewBox:'0 0 20 20',fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:'m4 16 9-9 3 3-9 9zM4 3v4M2 5h4M14 1v3M12.5 2.5h3'})),t(working?'计算中…':'一键补全')),
          h('button',{type:'button',className:'paa-wb-quiet',disabled,onClick:()=>{updateSlots(empty());setCompletedQuests([]);setMessage('');setShipLock('locked');}},t('一键清空')),
          h(FleetImportPicker,{store,disabled,hidden,onImport:number=>{const current=getStore(),imported=W.importFleet(current,number);
            if(imported.status!=='ready'){setMessage({error:true,reason:({empty:'空舰队',unsynced:'舰队资料未同步',unsupported:'超过六艘'})[imported.status]||'舰队资料未同步'});setMessageCopied('');return;}updateSlots(imported.slots);setCompletedQuests([]);setPopup(null);setMessage('');}})),
        automaticOperations||busy?h('div',{className:'paa-wb-apply-controls'},h(FleetTargetPicker,{value:fleet,disabled,hidden,onChange:setFleet,
          options:[1,2,3,4].map(n=>{const f=store.info?.fleets?.[n-1],unavailable=!f||!Array.isArray(f.api_mission),away=f&&!unavailable&&Number(f.api_mission[0])!==0;return {value:n,label:t('第 {n} 舰队',{n})+(unavailable?t('（未同步）'):away?t('（远征中）'):''),disabled:unavailable||away};})}),
          h('button',{type:'button',className:'paa-primary paa-wb-apply',ref:stopButtonRef,'data-running':!!busy,disabled:busy?stopping:applyDisabled,'data-tooltip':busy?t('停止后续操作，已发送的操作会正常完成'):supplyHint?t(supplyHint):undefined,onClick:applyDraft},t(busy?(stopping?'正在停止…':'停止操作'):canAutoSupply&&supply.state==='low'?'应用并补给':'应用编成'))):null)),
        operationFeedback,message?.error?h('div',{className:'paa-error-toast',key:errorRevision},
          h('button',{type:'button',className:'paa-error-toast-close','aria-label':t('关闭'),onClick:()=>{setMessage('');setMessageCopied('');}},'×'),
          h('p',{className:'paa-operation-feedback','data-state':'error',role:'alert'},message.key?t(message.key,{reason:formatError(message.reason)}):formatError(message.reason)),
          h('div',{className:'paa-error-actions paa-practice-error-actions'},...errorShips.map(ship=>h('button',{type:'button',key:ship.id,disabled,
            'data-practice-pin-ship':ship.id,onClick:()=>pinErrorShip(ship)},t('固定 {name} Lv.{level}（第 {fleet} 舰队）',ship))),h('button',{type:'button',onClick:work(async event=>{
            const text=message.key?t(message.key,{reason:formatError(message.reason)}):formatError(message.reason);
            const copied=await require('../components/copy_text').copyText(event.currentTarget.ownerDocument,text);setMessageCopied(copied?'已复制':'复制失败');
          })},t('复制错误')),messageCopied?h('span',{className:'paa-muted',role:'status'},t(messageCopied)):null),
          errorActionStatus?.revision===errorRevision?h('p',{className:'paa-practice-error-action-status',role:'status'},errorActionText(errorActionStatus)):null):
          message?h('p',{className:'paa-fleet-warning',role:'status'},message.key?t(message.key,{reason:formatError(message.reason)}):formatError(message)):null,
        !message&&filled.some(slot=>slot.imported)&&!preview?h('p',{className:'paa-fleet-warning',role:'status'},t('导入舰队当前仅供参考，暂不可应用')):null,
        h('div',{className:'paa-wb-fleet-results','aria-busy':working},
          h('div',{className:'paa-wb-fleet-results-content','aria-hidden':working||undefined,inert:working?'':undefined},
            metrics(),h('div',{className:'paa-wb-ships',ref:grid},...slots.map(card),calculationOverlay('paa-practice-narrow-overlay'))),
          calculationOverlay()))),
      popup&&popup.slot===undefined?ShipPicker({index:popup.index,rows:pickRows,search,setSearch,shipLock,setShipLock,shipType,setShipType,shipSort,setShipSort,replacementType,replacementTypeLabel,disabled,onClose:()=>setPopup(null),onPick:pick,listRef:popupList,store,kind:'practice'}):
      equipmentView&&slots[popup.index]?EquipmentPicker({...equipmentView,index:popup.index,slot:popup.slot,search,setSearch,group:equipmentGroup,setGroup:setEquipmentGroup,
        category:equipmentCategory,setCategory:setEquipmentCategory,sort:equipmentSort,setSort:setEquipmentSort,currentEquipment,shipEntry:slots[popup.index],disabled,listRef:popupList,
        onClose:()=>setPopup(null),onPick:pick,onClear:()=>pick({id:-1})}):null);
  };
};
