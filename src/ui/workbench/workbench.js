'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
const {pendingUnlock}=require('../../domain/routes/target_nodes');
const {clearedGaugeCount}=require('../../domain/routes/map_gauge');
const W=require('./workbench_model'),V=require('../models/presentation_model');
const E=require('../expedition/expedition_model');
const {supportLabels,supportTarget,withSupportGoal}=require('../../domain/expeditions/support');
const {forecastSupport}=require('../../domain/expeditions/support_damage');
const T=require('../models/metric_tooltips');
const {arrivalNote}=require('../models/route_presentation');
const {describeCondition,conciseCondition}=require('../models/route_conditions');
const {formatMissingRoutingShips,formatBlockedRoute}=require('../models/route_warnings');
const {fleetMechanisms,fleetSpeed,aircraftCapacity}=require('../../domain/combat/ship_mechanisms');
const routePreview=require('../maps/route_preview'),shipDrag=require('../components/ship_drag');
const enemyAir=require('../../domain/combat/enemy_land_air');
const mapLocalization=require('../maps/map_localization'),metricDisplay=require('../i18n/metric_display');
const airbaseView=require('./airbase_view');
const airbaseEditor=require('./airbase_editor');
const {retain,hiddenPage}=require('../components/retained_view');
const {createUiWork,deferUiWork,isUpdatePaused}=require('../update_work');
const renderCombatBalance=require('../components/combat_balance');
const enemyThreatCard=require('../components/enemy_threat_card');
const {withThreatMechanisms}=require('../models/enemy_threat_evidence');
const collapse=require('../components/collapse');
const disclosureCue=require('../components/disclosure_cue');
const shipDetailsView=require('../components/ship_details');
const shipPortrait=require('../components/ship_portrait');
const unopenedExpansionSlot=require('../components/unopened_expansion_slot');
const {selectBadges,withSpeedBadges}=require('../components/mechanism_badge_policy');
require('../i18n/readability');
require('../i18n/execution');
const statIcon=require('../components/stat_icon');
const proficiency=require('../components/aircraft_proficiency');
const {draftSupply,supplySignature}=require('../../application/models/draft_supply');
const {assessCombat}=require('../../application/combat_assessment');
const {departureAircraft}=require('../../application/battle_prediction');
const {assessRouteChoices}=require('../../application/route_combat_assessments');
const {FINAL,finalForecast}=require('../../domain/combat/forecast_samples');
const {runRouteCombatBatch}=require('./route_combat_batch');
const {createShipPickerCache}=require('./ship_picker_cache');
const {useEquipmentPickerCache}=require('./equipment_picker_cache');
const {matchesType,matchesLock,compareShipRows}=require('../components/ship_picker');
const equipmentPicker=require('../components/equipment_picker');
const {withoutClaimed,updateClaimBaselines,withoutFreshClaims,completedSelection,applySelectionError}=require('../components/quest_selection');
const {recommendationError,formatError}=require('../models/recommendation_error');
const blank=()=>Array(6).fill(null),pad=rows=>rows.concat(Array(Math.max(0,6-rows.length)).fill(null));
const {createCalculationProgress,createProgressComponent}=require('../components/calculation_progress');
const {t,useLocale,getLocale}=require('../../shared/i18n');
require('../i18n/workbench_catalog');
// A prepared raid-only route has formations but no comparative combat tier.
const finalReading=value=>value?.samples>=FINAL&&(value.status==='estimated'||
  value.status==='unknown'&&value.reasonCode==='airRaidOnly');
// Retain the chosen branches and support settings, never an old fleet or score.
const forecastPolicy=option=>({
  bossSupport:option.bossSupport,routeSupport:option.routeSupport,questRank:option.questRank,tpReference:option.tpReference,
  ...(option.adaptivePlan?{adaptivePlan:option.adaptivePlan,nodes:option.nodes}:{})
});
function arrivalValue(arrival){
  return arrival.probabilityText?t('到达概率 {chance}',{chance:arrival.probabilityText}):t(arrival.value);
}
function gaugeDisplay(gauge){
  if(getLocale()==='zh-CN')return {label:gauge.label,detail:gauge.detail};
  const label=t('{nodes} 点',{nodes:gauge.node});
  const detail=gauge.state==='locked'?t('未解锁'):gauge.state==='complete'?t('已完成'):gauge.state==='pending'?t('未开始'):
    gauge.remaining!==null?t('剩余 {remaining} / {total}{unit}',{remaining:gauge.remaining,total:gauge.total,unit:gauge.unitKind==='transport'?' TP':''}):t('进度未知');
  return {label,detail};
}
function renderGauge(h,gauge){
  const {label,detail}=gaugeDisplay(gauge);
  return h('div',{key:gauge.node,className:'paa-wb-progress','data-state':gauge.state,'data-unit':gauge.unitKind,'aria-current':gauge.isCurrent?'step':undefined},
    h('span',{className:'paa-wb-progress-heading'},routePreview.bossIcon(h,{width:18,height:18}),label),
    gauge.remaining!==null&&gauge.total!==null?h('progress',{max:gauge.total,value:gauge.remaining,'aria-label':`${label} · ${detail}`}):
      h('span',{className:'paa-wb-progress-unknown',role:'img','aria-label':t('{label} · 进度未知',{label})}),
    h('span',{className:'paa-wb-progress-value'},detail));
}
const {normalSnapshotKeys,normalAirbaseSyncKey,normalDraftWatchKey,normalForecastKey,normalApplicationKey}=require('./state_signature');
// Only fields consumed by mapProgress belong here. In-place poi updates must
// also be noticed without invalidating route or combat calculations.
const inSortie=state=>Array.isArray(state?.sortie?.sortieStatus)&&state.sortie.sortieStatus.some(Boolean);
function mapProgressKey(store,area){
  const id=Number(String(area).replace('-','')),maps=store?.info?.maps,row=maps?.[id];
  return JSON.stringify([area,!!row,row?.api_id,row?.api_cleared,row?.api_gauge_num,row?.api_gauge_type,
    clearedGaugeCount(store,area),pendingUnlock(area,store)?.target,
    row?.api_defeat_count,row?.api_required_defeat_count,maps?.[11]?.api_id,store?.const?.$maps?.[id]?.api_id]);
}
function expeditionDraftKey(store,slots){
  return JSON.stringify(slots.map(slot=>{
    if(!slot)return null;
    const ship=store.info?.ships?.[slot.id],master=store.const?.$ships?.[ship?.api_ship_id];
    const items=[...slot.slots||[],slot.ex,...ship?.api_slot||[],ship?.api_slot_ex].filter(id=>id>0)
      .map(id=>{const item=store.info?.equips?.[id];return [item,store.const?.$equips?.[item?.api_slotitem_id]];});
    return [slot.id,slot.slots,slot.ex,ship,master,items];
  }));
}
function expeditionInputs(store,slots,fleet,missionId){
  const expeditionResultKey=JSON.stringify([store.info?.server,store.info?.basic?.api_member_id,missionId,
    store.const?.$missions?.[missionId],expeditionDraftKey(store,slots)]);
  // After the target follows an idle fleet, the original fleet can still
  // hold draft ships or borrowed gear. Observe its return as well.
  const ships=new Set(slots.filter(Boolean).map(slot=>slot.id));
  const items=new Set(slots.flatMap(slot=>slot?[...slot.slots||[],slot.ex]:[]).filter(id=>id>0));
  const related=id=>{
    if(ships.has(id))return true;
    const ship=store.info?.ships?.[id];
    return items.size>0&&(items.has(ship?.api_slot_ex)||ship?.api_slot?.some(item=>items.has(item)));
  };
  const fleets=store.info?.fleets?.map((row,i)=>{
    const ids=i===fleet-1?row?.api_ship:row?.api_ship?.filter(related);
    return i===fleet-1||ids?.length?[row?.api_mission?.[0],ids]:null;
  });
  const repairs=store.info?.repairs?.map(row=>Number(row?.api_ship_id??row)).filter(related);
  return {expeditionResultKey,expeditionInput:expeditionResultKey+JSON.stringify([fleet,fleets,repairs])};
}
function expeditionDisplayKey(store,slots,fleet,missionId){
  return expeditionInputs(store,slots,fleet,missionId).expeditionInput+
    JSON.stringify([store.info?.fleets?.map(row=>row?.api_mission),store.expeditionProgress]);
}
module.exports=function createWorkbench(React,{getController,getStore,subscribe,setQuestPageActive}){
  const routePlans=require('../../domain/routes/route_plans');
  const encounterStage=require('../../domain/combat/encounter_stage');
  const questRequirements=require('../../domain/quests/quest_requirements');
  const fleetTargetSelection=require('./fleet_target_selection');
  const landBaseProposalCache=require('../../application/land_base_proposal_cache');
  const landBaseCombatChoice=require('../../application/land_base_combat_choice');
  const snapshots=require('../../application/snapshots');
  const routePickerModule=require('../components/route_picker');
  const landBaseRecommendation=require('../../recommendation/land_base');
  const equivalentEquipment=require('./equivalent_equipment');
  const mapLocalizationModule=require('../maps/map_localization');
  const airRecon=require('../../domain/routes/air_recon');
  const reconView=require('../components/air_recon');
  const sauryHistory=require('../components/saury_history');
  const sauryPointTooltip=require('../components/saury_point_tooltip');
  const sauryRegistry=require('../../domain/routes/saury');
  const {points:fishingReferences}=require('../../domain/routes/saury_rate_reference');
  const expeditionView=require('../expedition/expedition_view')(React);
  const {runningTime,createExpeditionClock}=require('../expedition/expedition_clock');
  const ExpeditionClock=createExpeditionClock(React);
  const h=React.createElement,EquipmentIcon=require('../components/equipment_icon')(React);
  const mechanismBadges=require('../components/mechanism_badges')(React);
  const BadgeRow=require('../components/mechanism_badge_row')(React);
  const ExecutionCard=require('../components/execution_card')(React,{subscribe,getStore});
  const QuestSection=require('../components/quest_section')(React,{getController,subscribe});
  const questFocus=require('../components/quest_focus'),useQuestFocus=questFocus.createQuestFocus(React);
  const {createSectionMotion,detailCardClick}=require('../components/section_motion');
  const useSectionMotion=createSectionMotion(React);
  const useExpeditionRewardFit=require('../expedition/reward_fit').createRewardFit(React);
  const useMapFit=require('../components/map_fit')(React);
  const useResultMotion=require('../components/result_motion').createResultMotion(React);
  const Dropdown=require('../components/dropdown')(React);
  const FlightLayer=require('../maps/airstrike_overlay').createFlightLayer(React);
  const AreaPicker=require('../components/area_picker')(React);
  const RoutePicker=routePickerModule(React);
  const FleetTargetPicker=require('../components/fleet_target_picker')(React);
  const FleetImportPicker=require('../components/fleet_import_picker')(React);
  const ShipPicker=require('../components/ship_picker')(React);
  const EquipmentPicker=equipmentPicker(React);
  const work=createUiWork(getController);
  const useMapLoading=require('../maps/map_loading')(React,{getStore,getController});
  const CalculationProgress=createProgressComponent(React);
  const summaryMetric=(reading,kind,{unselected=false}={})=>{
    const good=kind==='air'?['supremacy','superiority','bossSupremacy','bossSuperiority'].includes(reading.stateCode):['meets','notRequired'].includes(reading.stateCode);
    const warning=reading.bad||reading.uncertain||reading.stateCode==='estimatedMeets';
    const caution=kind==='air'&&(reading.stateCode==='bossPartial'||reading.state?.endsWith('空优临界'));
    const tone=caution?'gold':warning?'warning':good?['supremacy','bossSupremacy'].includes(reading.stateCode)?'green':kind==='air'?'blue':'green':'neutral';
    const icon=h('svg',{viewBox:'0 0 16 16','aria-hidden':true},warning?
      h('path',{d:'M8 2 15 14H1ZM8 6v4m0 2v.1'}):
      [h('circle',{key:'circle',cx:8,cy:8,r:6}),h('path',{key:'mark',d:good?'m5 8 2 2 4-4':'M5 8h6'})]);
    const label=kind==='air'?metricDisplay.airState(reading.state):t(reading.state);
    const state=unselected?t(kind==='air'?'制空':'索敌'):label;
    return h('div',{className:'paa-wb-metric '+kind+(reading.bad?' insufficient':''),'data-tone':tone,
      'data-tooltip':[reading.hint,reading.detail].filter(Boolean).join('\n'),
      'data-tooltip-content':reading.tooltipContent,tabIndex:0,
      'aria-label':t(kind==='air'?'制空 {value}，{state}':'33式索敌 {value}，{state}',{value:reading.value,state:label})},
      h('span',{className:'paa-wb-metric-state'},icon,state),
      h('strong',{'data-label':t(kind==='air'?'我方':'33 式')},reading.value),
      unselected?null:h('small',null,metricDisplay.compactHint(reading.compactHint||reading.hint)));
  };
  const arrivalIcon=tone=>['good','warning','bad'].includes(tone)?h('svg',{className:'paa-wb-arrival-icon','data-kind':tone==='good'?'check':'warning',viewBox:'0 0 16 16',width:14,height:14,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,focusable:false},
    tone==='good'?[h('circle',{key:'outline',cx:8,cy:8,r:6}),h('path',{key:'mark',d:'m5 8 2 2 4-4'})]:h('path',{d:'M8 2 15 14H1ZM8 6v4m0 2v.1'})):null;
  const conditionView=(node,active,number)=>{
    if(!node.operator)return h('span',null,describeCondition(node));
    const concise=conciseCondition(node);
    if(concise)return h('span',null,concise);
    // Keep deep composite rules readable within the narrow map column.
    // Their complete AND/OR text remains visible without endless indentation.
    if(number.split('.').length>=3)return h('span',null,describeCondition(node));
    if(node.operator==='all'&&node.children.every(c=>!c.operator))return h('span',null,describeCondition(node));
    return h('div',{className:'paa-wb-rule-condition'},
      h('span',{className:'paa-wb-rule-logic'},t(node.operator==='all'?'同时满足：':node.operator==='any'?'满足任一组：':'不满足以下条件：')),
      h('ul',{className:'paa-wb-rule-children'},...node.children.map((child,i)=>h('li',{key:i,
        'data-met':active&&node.operator==='any'?(child.met===true?'yes':'no'):undefined},
        h('span',{className:'paa-wb-rule-number'},`${number}.${i+1}`),
        h('div',null,conditionView(child,active&&child.met===true,`${number}.${i+1}`))))));
  };
  return function Workbench({kind,busy,automaticFilters,automaticOperations=false,stopping=false,onStop,stopButtonRef,onApply,onActivity,onNavigateQuest,operationFeedback,executionPlan,hidden:pageHidden=false,navigationIntent,sauryUiEnabled=false,historyEnabled=false}){
    const updating=isUpdatePaused(getController()),hidden=pageHidden||updating;
    const selectionSettings=automaticFilters||getController()?.getRecommendationFilters?.()?.[kind];
    const defaultGoal=kind==='expedition'?'success':'great';
    const [slots,setSlots]=React.useState(blank),[fleet,setFleet]=React.useState(kind==='expedition'?2:1);
    const [catalog,setCatalog]=React.useState([]),[area,setArea]=React.useState('1-1');
    const [purpose,setPurpose]=React.useState('clear'),[target,setTarget]=React.useState('boss'),[phase,setPhase]=React.useState('');
    const [missionId,setMissionId]=React.useState(1),[goal,setGoal]=React.useState(defaultGoal);
    const [incomeUnit,setIncomeUnit]=React.useState('trip');
    const [style,setStyle]=React.useState('lower'),[choices,setChoices]=React.useState([]);
    const [routeCombatResults,setRouteCombatResults]=React.useState({}),[batchRouteChoices,setBatchRouteChoices]=React.useState({});
    const [combatDeferredPhase,setCombatDeferredPhase]=React.useState('');
    const [routePhaseAnchor,setRoutePhaseAnchor]=React.useState('');
    const [excluded,setExcluded]=React.useState([]);
    const [working,setWorking]=React.useState(false),[report,setReport]=React.useState({valid:false});
    const [error,setErrorValue]=React.useState('');
    const [popup,setPopup]=React.useState(null),[search,setSearch]=React.useState('');
    const [equipmentCategory,setEquipmentCategory]=React.useState('all');
    const [shipType,setShipType]=React.useState('all'),[draftContext,setDraftContext]=React.useState(null);
    const [pathIndex,setPathIndex]=React.useState(0),[nodeId,setNodeId]=React.useState(null);
    const [revision,setRevision]=React.useState(0);
    const [pickerRevision,setPickerRevision]=React.useState(0);
    const [combatRevision,setCombatRevision]=React.useState(0);
    const [returnRefresh,setReturnRefresh]=React.useState(0);
    const [progressRevision,setProgressRevision]=React.useState(0);
    const [supplyRevision,setSupplyRevision]=React.useState(0);
    const [activity,setActivity]=React.useState(''),[notice,setNotice]=React.useState('');
    const [mapRoute,setMapRoute]=React.useState('');
    const [mapExpanded,setMapExpanded]=React.useState(false);
    const [mapFormationIndex,setMapFormationIndex]=React.useState(0);
    const [mapAirRevision,setMapAirRevision]=React.useState(0);
    const [questState,setQuestState]=React.useState(()=>getStore().questState);
    const [routeRulesOpen,setRouteRulesOpen]=React.useState(false);
    const [combatDetailsOpen,setCombatDetailsOpen]=React.useState(false);
    const [shipLock,setShipLock]=React.useState('locked'),[shipSort,setShipSort]=React.useState('level-desc');
    const [routeDrafts,setRouteDrafts]=React.useState({});
    const [selectedQuests,setSelectedQuests]=React.useState([]);
    const [noPlan,setNoPlan]=React.useState('');
    const [expeditionCompleted,setExpeditionCompleted]=React.useState(false);
    const [attributeDetails,setAttributeDetails]=React.useState({});
    const updateSlots=next=>{setAttributeDetails(previous=>shipDetailsView.retainDetails(previous,next));setSlots(next);};
    const [equipmentGroup,setEquipmentGroup]=React.useState('all'),[equipmentSort,setEquipmentSort]=React.useState('default');
    const [landBaseDrafts,setLandBaseDrafts]=React.useState({});
    const [questFocusOpen,setQuestFocusOpen]=React.useState(false);
    const [airstrikePreview,setAirstrikePreview]=React.useState(null);
    const [errorCopied,setErrorCopied]=React.useState('');
    const [completedQuests,setCompletedQuests]=React.useState([]);
    const [includeLandBase,setIncludeLandBase]=React.useState(true);
    const [calculationStopping,setCalculationStopping]=React.useState(false);
    const [errorRevision,setErrorRevision]=React.useState(0);
    const [sauryClock,setSauryClock]=React.useState(0);
    // A displayed winner is not a player preference. Old drafts that only
    // contain mapRoute still behave like a deliberate preselection.
    const [autoRouteKey,setAutoRouteKey]=React.useState('');
    const displayRoute=(key,automatic=false)=>{setMapRoute(key);setAutoRouteKey(automatic?key:'');};
    const claimBaselines=React.useRef(new Map()),selectedQuestsRef=React.useRef(selectedQuests);
    // Hot reload may restore selections directly through React's dispatch.
    if(selectedQuestsRef.current!==selectedQuests){
      claimBaselines.current=updateClaimBaselines(claimBaselines.current,selectedQuests,getStore().questState?.claimEvents);
      selectedQuestsRef.current=selectedQuests;
    }
    const selectQuests=(codes,state=getStore().questState)=>{
      claimBaselines.current=updateClaimBaselines(claimBaselines.current,codes,state?.claimEvents);
      selectedQuestsRef.current=codes;setSelectedQuests(codes);
    };
    const unclaimedQuests=(codes,state)=>withoutFreshClaims(withoutClaimed(codes,state),state,claimBaselines.current);
    const fishingView=React.useRef(null);
    const setError=value=>{setErrorValue(value);if(value)setErrorRevision(current=>current+1);};
    const {ref:questFocusRef,change:changeQuestFocus}=useQuestFocus(questFocusOpen,hidden,setQuestFocusOpen);
    useSectionMotion(questFocusRef,hidden);
    useExpeditionRewardFit(questFocusRef,{kind,hidden});
    useMapFit(questFocusRef,{kind,hidden,questOpen:questFocusOpen,area,route:mapRoute});
    const locale=useLocale(React);
    React.useEffect(()=>{setErrorCopied('');},[error]);
    const grid=React.useRef(null),alive=React.useRef(true),positions=React.useRef(new Map()),popupList=React.useRef(null),attributeCache=React.useRef(new Map());
    React.useEffect(()=>subscribe?.(event=>{
      if(event?.type==='recommendationCacheCleared'){
        routeCache.current=null;basePlanner.current=null;baseSelector.current=null;
        if(kind==='normal')invalidateRouteCombat();
      }
      if(event?.type!=='sauryHistory'||kind!=='normal'||hidden||busy||isUpdatePaused(getController()))return;
      const sortie=getStore()?.sortie?.sortieStatus;
      if(!(Array.isArray(sortie)&&sortie.some(Boolean)))setReturnRefresh(value=>value+1);
    }),[kind,hidden,busy]);
    React.useEffect(()=>{
      if(kind!=='normal'||hidden||busy||!sauryUiEnabled||!sauryRegistry.nodes[area])return;
      const timer=setInterval(()=>{
        if(isUpdatePaused(getController()))return;
        const sortie=getStore()?.sortie?.sortieStatus;
        if(!(Array.isArray(sortie)&&sortie.some(Boolean)))setSauryClock(value=>value+1);
      },5*60*1000);
      timer.unref?.();
      return()=>clearInterval(timer);
    },[kind,hidden,busy,sauryUiEnabled,area]);
    React.useEffect(()=>{shipDetailsView.retainStats(attributeCache.current,slots);},[slots]);
    const resultViews=React.useRef(new Map());
    const pendingShipView=React.useRef(null);
    const asyncCombat=React.useRef(null),applyingDraft=React.useRef(null),appliedForecast=React.useRef(null);
    const [receiptRevision,setReceiptRevision]=React.useState(0);
    const sortieRevision=state=>getController()?.getSortieReturn?.()?.revision??state.sortieReturnRevision??0;
    React.useEffect(()=>{
      // A receipt belongs only to this local busy interval, never another
      // page's application or a later job that interrupted the resume check.
      const run=applyingDraft.current;
      if(!busy||!run)return;
      if(run.started)applyingDraft.current=null;
      else{
        run.started=true;
        // The preview must not survive a failed or interrupted application.
        if(historyEnabled)try{const service=getController();if(!isUpdatePaused(service))service?.invalidateBattlePrediction?.(run.report.scheme.fleet);}catch(_){}
      }
    },[busy]);
    const returnPresentation=React.useRef(null),expeditionPresentation=React.useRef(null),expeditionObservation=React.useRef(null);
    const seenSortieReturn=React.useRef(null);
    const pickerCache=React.useRef(null),pickerRowsCache=React.useRef(null);
    if(!pickerCache.current)pickerCache.current=createShipPickerCache();
    const equipmentCache=useEquipmentPickerCache(React,popup);
    const calculationChannel=React.useRef({value:'',listeners:new Set()});
    const mapDialog=React.useRef(null),noPlanDialog=React.useRef(null),mapAirSnapshot=React.useRef(null);
    const operation=React.useRef(0),routeCache=React.useRef(null),latest=React.useRef(null),prepared=React.useRef(false);
    const routeCombatGeneration=React.useRef(0),routeCombatContext=React.useRef(null),routeCombatSnapshot=React.useRef(null),routeRequests=React.useRef(new Map());
    const routeCombatRelease=React.useRef(null);
    // Non-serializable, snapshot-bound results from the initial route assessment.
    const preparedRoutes=React.useRef(new Map());
    const basePlanner=React.useRef(null),baseSelector=React.useRef(null);
    const handledNavigation=React.useRef(null),pendingRouteTarget=React.useRef(null),pendingRouteApply=React.useRef(null);
    // Store references must stay outside serializable drafts (hot reload backs
    // drafts up on disk); an old or restored draft simply gets reassessed.
    const routeDraftCombatSnapshots=React.useRef(new WeakMap());
    const expiredReport=React.useRef(null),forecastRefresh=React.useRef(null);
    const observed=React.useRef(null),view=React.useRef(null),page=React.useRef(null),resumePending=React.useRef(false),initialized=React.useRef(false),routeSelection=React.useRef(null),airbaseSnapshot=React.useRef(null),progressView=React.useRef(null),progressKey=React.useRef(null);
    React.useEffect(()=>setMapFormationIndex(0),[area,nodeId]);
    const restoring=React.useRef(updating),paused=busy||hidden;
    // A maintenance pause can start after this hidden page mounted.
    if(updating)restoring.current=true;
    React.useEffect(()=>{
      getController()?.setRecommendationPageActive?.(kind,!paused);
      return()=>getController()?.setRecommendationPageActive?.(kind,false);
    },[kind,paused]);
    React.useEffect(()=>{
      setQuestPageActive?.(kind,!paused&&!working);
      return()=>setQuestPageActive?.(kind,false);
    },[kind,paused,working]);
    if(busy)resumePending.current=true;
    const wasHidden=React.useRef(false),resuming=wasHidden.current&&!paused&&!resumePending.current;
    wasHidden.current=hidden;
    if(!observed.current||resuming)observed.current=getStore();
    if(kind==='normal'&&seenSortieReturn.current===null)
      seenSortieReturn.current=sortieRevision(observed.current);
    // Persist the completion state with manually selected ships across reloads.
    if(kind==='normal'&&!prepared.current&&slots.some(Boolean)&&slots.every(s=>!s||s.preselectionComplete!==false&&(!s.preselected||s.preselectionComplete)))prepared.current=true;
    const disabled=busy||working||updating,store=observed.current;
    const progress=retain(progressView,paused,[kind,area,slots,progressRevision],()=>{
      if(kind!=='normal')return null;
      const current=getStore();progressKey.current=mapProgressKey(current,area);
      return {gauges:W.mapProgress(current,area),currentPhase:routePlans.currentPhase(area,current),
        unlockTarget:pendingUnlock(area,current)?.target};
    });
    React.useEffect(()=>{
      if(paused||working)return;
      const current=unclaimedQuests(selectedQuests,questState);
      if(current!==selectedQuests)selectQuests(current,questState);
    },[questState,selectedQuests,paused,working]);
    React.useEffect(()=>{
      if(sauryUiEnabled||kind!=='normal'||updating)return;
      const selected=routePlans.routeOptions(area,target).find(option=>option.key===mapRoute);
      if(selected?.saury){displayRoute('');setTarget('boss');setChoices([]);setReport({valid:false});}
    },[sauryUiEnabled,kind,area,target,mapRoute,updating]);
    const landBaseEntry=kind==='normal'?landBaseDrafts[area]:null;
    const landBases=kind==='normal'?(landBaseEntry?.bases||airbaseEditor.observedDraft(store,area)):null;
    const landBaseItems=[...new Set((landBaseEntry?.bases||[]).flatMap(base=>base.slots||[]).map(slot=>slot.itemId).filter(id=>id>0))];
    // Route metadata is static. A progress update can still change the live
    // phase, but rendering the map need not rebuild the whole route catalog.
    const phaseOptions=React.useRef(null);
    const phaseForRoute=(value,current=store)=>phase||(kind==='normal'?
      (value?retain(phaseOptions,false,[area,target],()=>routePlans.routeOptions(area,target)).find(row=>row.key===value)?.phase:routePhaseAnchor)||
      (target==='boss'?routePlans.currentPhase(area,current):routePlans.targetPhase(area,target)):'')||'';
    // A restored Boss draft can predate the unlock evidence. Follow the picker
    // on an unbound chart without changing the draft's search target or options.
    const followProgress=kind==='normal'&&target==='boss'&&!phase&&!mapRoute&&!routePhaseAnchor;
    const currentPhase=progress?.unlockTarget?'gimmick':progress?.currentPhase;
    const previewUnlock=followProgress&&progress?.unlockTarget;
    const chartPhase=followProgress?currentPhase:paused?routeSelection.current?.value:phaseForRoute(mapRoute);
    const mapAsset=useMapLoading(kind==='normal'?area:null,!paused,chartPhase);
    const gauge=chartPhase==='gimmick'?null:progress?.gauges?.find(row=>!row.phase||row.phase===(chartPhase||progress.currentPhase));
    React.useEffect(()=>{
      const dialog=mapDialog.current;
      if(!mapExpanded||busy||hidden){if(dialog?.open)dialog.close();if(mapExpanded)setMapExpanded(false);return;}
      const opener=dialog?.ownerDocument.activeElement;
      if(dialog&&!dialog.open){dialog.showModal();dialog.querySelector('button')?.focus();}
      return ()=>{if(dialog?.open)dialog.close();if(opener?.isConnected)opener.focus({preventScroll:true});};
    },[mapExpanded,busy,hidden]);
    React.useEffect(()=>{
      const dialog=noPlanDialog.current;
      if(!noPlan||disabled||hidden){if(dialog?.open)dialog.close();return;}
      const opener=dialog?.ownerDocument.activeElement;
      if(dialog&&!dialog.open){dialog.showModal();dialog.querySelector('button')?.focus();}
      return()=>{if(dialog?.open)dialog.close();if(opener?.isConnected)opener.focus({preventScroll:true});};
    },[noPlan,disabled,hidden]);
    const selectedMap=store.info?.maps?.[Number(String(area).replace('-',''))];
    const effectivePhase=retain(routeSelection,paused,[kind,area,target,phase,mapRoute,routePhaseAnchor,
      kind==='normal'?revision:store.info?.maps,kind==='normal'?null:selectedMap?.api_gauge_num],()=>phaseForRoute(mapRoute),
      {revalidateOnResume:kind!=='normal'||busy});
    const settings={kind,fleet,area,target,phase:effectivePhase,missionId,revision};
    const filterKey=kind==='normal'&&!sauryUiEnabled?JSON.stringify([selectionSettings,false]):
      selectionSettings?JSON.stringify(selectionSettings):null;
    const conditionKey=JSON.stringify([kind,area,target,phase,'clear',style,missionId,goal,filterKey,...(selectedQuests.length?[selectedQuests]:[])]);
    latest.current=conditionKey;
    routeCombatContext.current=JSON.stringify([conditionKey,fleet,excluded]);
    React.useEffect(()=>{
      if(paused||working)return;
      // Precompute only plain data; images are requested lazily on opening.
      const host=grid.current?.ownerDocument?.defaultView;let idle;
      const prepare=work(()=>{try{pickerCache.current.get(getStore(),{kind,filters:selectionSettings,fleet});}catch(_){}});
      const timer=setTimeout(()=>{
        if(isUpdatePaused(getController()))return;
        if(host?.requestIdleCallback)idle=host.requestIdleCallback(prepare,{timeout:1200});else prepare();
      },200);
      return()=>{clearTimeout(timer);if(idle!==undefined)host?.cancelIdleCallback?.(idle);};
    },[paused,working,revision,filterKey,kind,fleet]);
    const commit=(next,inspection)=>{
      const unchanged=report.valid&&report.settingsKey===JSON.stringify(settings)&&
        (kind!=='normal'||report.route?.encounterStage===encounterStage.encounterStage(getStore(),area,effectivePhase))&&
        JSON.stringify(report.scheme)===JSON.stringify(W.scheme(next,fleet));
      if(!next.some(Boolean))setDraftContext(null);else if(!slots.some(Boolean))setDraftContext(conditionKey);
      setNotice('');updateSlots(next);setError('');setReport(inspection||(unchanged?report:{valid:false}));
    };
    // Retain only last-search failures until clear or a new search. Successful
    // recommendations and their fleet-specific labels are stale after an edit.
    const invalidateRouteCombat=()=>{routeCombatGeneration.current++;routeCombatSnapshot.current=null;
      routeCombatRelease.current?.();routeCombatRelease.current=null;
      preparedRoutes.current.clear();setRouteCombatResults({});setBatchRouteChoices({});};
    const retireForecast=inspection=>{
      const displayed=view.current?.value;
      if(displayed?.report===inspection&&displayed.selectedRoute){
        forecastRefresh.current={report:inspection,key:displayed.selectedRoute.key,context:displayed.contextKey,
          policy:forecastPolicy(displayed.selectedRoute)};
      }
      expiredReport.current=inspection;
      asyncCombat.current=null;appliedForecast.current=null;
    };
    const forecastKeyFor=(current,entry)=>normalForecastKey(current,entry.slots,
      {area,fleet,phase:entry.phase,landBases:entry.landBaseProposal?.bases});
    const draftMatches=(current,draft,saved)=>saved?.inputKey&&
      saved.inputKey===normalForecastKey(current,draft.slots,{area,fleet,phase:saved.phase,landBases:saved.bases});
    // Guard active searches by their inputs. A completed forecast only
    // depends on the ships, gear and dispatch in that particular draft.
    const expireRouteResults=(current,checkDraft=false)=>{
      const snapshot=routeCombatSnapshot.current,displayed=view.current?.value;
      const fingerprint=snapshot&&normalSnapshotKeys(current,area).inputs;
      const returned=snapshot&&snapshot.sortie!==sortieRevision(current);
      const staleBatch=snapshot&&(returned||fingerprint!==snapshot.observed);
      if(!staleBatch&&!checkDraft)return false;
      const staleDraft=displayed?.selectedRoute&&displayed.report?.valid&&expiredReport.current!==displayed.report&&
        displayed.combatInputKey!==normalForecastKey(current,displayed.slots,{area,fleet,phase:displayed.effectivePhase,landBases:displayed.routeBases});
      let changed=false;
      for(const draft of Object.values(routeDrafts)){
        const saved=routeDraftCombatSnapshots.current.get(draft);
        if(saved?.inputKey&&!draftMatches(current,draft,saved)){
          routeDraftCombatSnapshots.current.delete(draft);changed=true;
        }
      }
      if(changed)setCombatRevision(x=>x+1);
      if(!staleBatch&&!staleDraft)return false;
      if(staleDraft){observed.current=current;retireForecast(displayed.report);}
      routeCache.current=null;
      if(snapshot?.published&&!returned&&!inSortie(current)){
        // Only advance the observer. The original search fingerprint on
        // every prepared plan remains mandatory in preparedRoute().
        snapshot.observed=fingerprint;
        const keep=new Set();
        for(const [key,entry] of preparedRoutes.current){
          if(!entry.dispatchOption&&entry.inputKey===forecastKeyFor(current,entry))keep.add(key);
          else preparedRoutes.current.delete(key);
        }
        if(keep.size){
          const retained=values=>Object.keys(values).every(key=>keep.has(key))?values:
            Object.fromEntries(Object.entries(values).filter(([key])=>keep.has(key)));
          setRouteCombatResults(retained);setBatchRouteChoices(retained);
          setChoices(previous=>previous.every(option=>keep.has(option.key))?previous:previous.filter(option=>keep.has(option.key)));
          if(staleDraft)setCombatRevision(x=>x+1);
          return !!staleDraft;
        }
      }
      if(returned||inSortie(current))routeDraftCombatSnapshots.current=new WeakMap();
      invalidateRouteCombat();
      // The chosen exits are part of the displayed journey, not a score from
      // the old inventory. An application restores them only after verification.
      const selected=displayed?.selectedRoute;
      setChoices(!staleDraft&&selected?.adaptivePlan?[{key:selected.key,nodes:selected.nodes,
        adaptivePlan:selected.adaptivePlan,questContext:displayed.contextKey}]:[]);
      return true;
    };
    const stopCalculation=async()=>{
      if(!working||calculationStopping||busy)return;
      const token=++operation.current;invalidateRouteCombat();routeRequests.current.clear();
      setCalculationStopping(true);
      try{await getController()?.cancelStaleWorkbenchRecommendation?.();}
      catch(error){if(alive.current&&token===operation.current)setError(error?.message||String(error));}
      finally{if(alive.current&&token===operation.current){setWorking(false);setActivity('');setCalculationStopping(false);}}
    };
    const invalidateRouteChoices=()=>{if(kind==='normal'){
      invalidateRouteCombat();
      setChoices(current=>current.filter(c=>['notFound','unconfirmed'].includes(c.status)).map(({key,phase,status})=>({key,phase,status})));
      routeCache.current=null;
    }};
    const inspectSelection=value=>{
      if(kind!=='normal'||!prepared.current||!slots.some(Boolean))return;
      const current=getStore(),nextSettings={...settings,phase:phaseForRoute(value)};
      if(report.valid&&report.settingsKey===JSON.stringify(nextSettings)&&
        report.route?.encounterStage===encounterStage.encounterStage(current,area,nextSettings.phase)&&
        JSON.stringify(report.scheme)===JSON.stringify(W.scheme(slots,fleet))&&current.info===store.info&&current.const===store.const)return;
      observed.current=current;setReport(W.inspect(getController(),current,slots,nextSettings));
    };
    const changeArea=value=>{
      if(value===area)return;
      pendingRouteTarget.current=null;
      // Retire pending recommendations before clearing the old map's draft.
      operation.current++;routeCache.current=null;prepared.current=false;
      invalidateRouteCombat();
      commit(blank());setChoices([]);setRouteDrafts({});setLandBaseDrafts({});selectQuests([]);setCompletedQuests([]);setExcluded([]);setPopup(null);setNoPlan('');setSearch('');setShipLock('locked');
      setWorking(false);setActivity('');
      setArea(value);const selected=catalog.find(m=>m.area===value);
      observed.current=getStore();
      setTarget(pendingUnlock(value,observed.current)?.target||(selected?.bossNodes?.length?'boss':selected?.terminalNodes?.[0]||'boss'));
      setPhase('');setCombatDeferredPhase('');setRoutePhaseAnchor('');setPurpose('clear');displayRoute('');setPathIndex(0);setNodeId(null);
    };
    const changeMission=(value,{preserveDraft=false}={})=>{
      value=Number(value);if(value===missionId)return;
      operation.current++;routeCache.current=null;prepared.current=false;resultViews.current.clear();
      setExpeditionCompleted(false);
      if(preserveDraft){setReport({valid:false});setError('');setNotice('');}else{commit(blank());setShipLock('locked');}
      setChoices([]);selectQuests([]);setCompletedQuests([]);setExcluded([]);setPopup(null);setNoPlan('');setSearch('');
      setWorking(false);setActivity('');
      setShipType('all');setEquipmentCategory('all');setMissionId(value);setGoal(supportTarget(value)?'shelling':defaultGoal);
    };
    React.useEffect(()=>{
      const intent=navigationIntent;
      if(paused||working||!intent||intent.kind!==kind||handledNavigation.current===intent.id)return;
      handledNavigation.current=intent.id;
      const current=getStore(),nextArea=intent.area||area,nextMission=intent.missionId??missionId;
      const related=questRequirements.listRelatedQuests({state:current,slots,deckId:fleet,
        mapId:kind==='normal'?nextArea:undefined,missionId:kind==='expedition'?nextMission:undefined,questState:current.questState});
      if(related.status!=='ready'||!related.tasks.some(task=>task.code===intent.code)){
        setError('任务已变化或未同步，请重新选择任务');return;
      }
      // changeArea clears the old draft and its task selection. Capture the
      // existing selection first, retaining only quests related to the new map.
      const carriedQuests=kind==='normal'?selectedQuests.filter(code=>related.tasks.some(task=>task.code===code)):[];
      const previousBaselines=claimBaselines.current;
      observed.current=current;setQuestState(current.questState);
      let changed=false;
      if(kind==='normal'){
        const nextTarget=intent.area?(intent.target||'boss'):target,nextPhase=intent.area?(intent.phase||''):phase;
        changed=nextArea!==area||nextTarget!==target||nextPhase!==phase;
        if(nextArea!==area)changeArea(nextArea);
        else if(changed){
          operation.current++;routeCache.current=null;prepared.current=false;invalidateRouteCombat();resultViews.current.clear();
          commit(blank());setChoices([]);setRouteDrafts({});setExcluded([]);setPopup(null);setNoPlan('');setSearch('');setShipLock('locked');
          setWorking(false);setActivity('');displayRoute('');setPathIndex(0);setNodeId(null);
        }
        if(changed){setTarget(nextTarget);setPhase(nextPhase);setCombatDeferredPhase(nextPhase);setRoutePhaseAnchor(nextPhase);setPurpose('clear');}
        if(intent.routeKey&&(sauryUiEnabled||!routePlans.routeOptions(nextArea,nextTarget).some(o=>o.key===intent.routeKey&&o.saury)))displayRoute(intent.routeKey);
      }else if(Number(nextMission)!==missionId){changed=true;changeMission(nextMission);}
      const nextQuests=changed?kind==='normal'?[...new Set([...carriedQuests,intent.code])].sort():[intent.code]:
        selectedQuests.includes(intent.code)?selectedQuests:[...selectedQuests,intent.code].sort();
      claimBaselines.current=previousBaselines;
      selectQuests(nextQuests,current.questState);
      changeQuestFocus(false);setError('');
    },[navigationIntent,paused,working]);
    React.useEffect(()=>{
      alive.current=true;
      return()=>{alive.current=false;operation.current++;routeCombatGeneration.current++;routeCombatRelease.current?.();};
    },[]);
    React.useEffect(()=>{
      if(paused||initialized.current)return;
      initialized.current=true;
      try{const service=getController(),{snapshotId}=service.createSnapshot();
        setCatalog(kind==='normal'?service.listNormalMaps({snapshotId}).maps:kind==='expedition'?service.listExpeditions({snapshotId}).missions:[]);
        // A restored fleet may deliberately be away. Do not replace it when
        // the deferred first catalog read finally runs, even on a hidden tab.
        if(kind==='expedition'&&!restoring.current)setFleet(previous=>fleetTargetSelection.initialExpeditionFleet(getStore().info?.fleets,previous));
      }catch(e){setError(e.message);}
    },[paused]);
    const expeditionFleetStates=React.useRef(null);
    React.useEffect(()=>{if(kind==='normal')invalidateRouteChoices();},[revision,filterKey,fleet]);
    React.useEffect(()=>{
      if(kind!=='normal'||paused||!routeCombatSnapshot.current)return;
      expireRouteResults(getStore());
    },[paused]);
    React.useEffect(()=>{
      if(paused)return;
      let previous=getStore();
      const observeDeparture=state=>{
        // Preserve a value snapshot: poi also updates missions in place.
        const missions=(state.info?.fleets||[]).map(f=>({api_mission:Array.isArray(f?.api_mission)?f.api_mission.slice():null}));
        if(expeditionFleetStates.current){
          const target=fleetTargetSelection.afterExpeditionDeparture(expeditionFleetStates.current,missions,fleet);
          if(target!==fleet)setFleet(target);
        }
        expeditionFleetStates.current=missions;
      };
      let shownStage=view.current?.value?.mapProfile?.area===area?view.current.value.mapProfile.encounterStage:null;
      const refreshProgress=state=>{
        if(kind!=='normal')return;
        // A mapinfo replacement can remove both EO counters without touching
        // the displayed hulls. Refresh the inspection, not the fleet search.
        if(!inSortie(state)&&!working&&(area==='5-5'||shownStage==='after'||clearedGaugeCount(state,area))){
          const stage=encounterStage.encounterStage(state,area,effectivePhase);
          if(shownStage&&stage!==shownStage){
            observed.current=state;routeCache.current=null;setMapFormationIndex(0);
            expireRouteResults(state,true);setRevision(value=>value+1);
          }
          shownStage=stage;
        }
        const next=mapProgressKey(state,area);
        if(next!==progressKey.current){progressKey.current=next;setProgressRevision(value=>value+1);}
      };
      refreshProgress(previous);
      const pickerKey=state=>equipmentCache?equipmentCache.observe(state,slots):
        popup?JSON.stringify([state.info?.ships,state.info?.equips,state.info?.fleets,state.info?.repairs,state.info?.airbase]):null;
      const moraleKey=state=>JSON.stringify(slots.map(slot=>slot?state.info?.ships?.[slot.id]?.api_cond:null));
      const baseKey=state=>{
        const bases=airbaseEditor.observedDraft(state,area);
        const ids=new Set([...landBaseItems,...(bases||[]).flatMap(base=>base.slots.map(slot=>slot.itemId)),
          ...slots.flatMap(slot=>slot?[...slot.slots||[],slot.ex]:[])].filter(id=>id>0));
        return JSON.stringify([bases?.map(base=>[base.rid,base.mode,base.slots.map(slot=>[slot.itemId,slot.state,slot.count])]),
          (state.info?.airbaseRelocations||[]).filter(row=>ids.has(row.itemId)),
          (state.info?.airbase||[]).flatMap(base=>(base.api_plane_info||[]).filter(plane=>ids.has(plane.api_slotid))
            .map(plane=>[base.api_area_id,base.api_rid,plane.api_slotid]))]);
      };
      let previousPicker=pickerKey(previous),previousExpedition=kind==='expedition'?expeditionDisplayKey(previous,slots,fleet,missionId):null,previousMorale=moraleKey(previous);
      let previousBase=kind==='normal'?baseKey(previous):null;
      let previousSync=normalAirbaseSyncKey(previous,area);
      let previousSupply=kind==='normal'?supplySignature(previous,slots):null;
      if(kind==='expedition'){
        observeDeparture(previous);
        if(expeditionObservation.current!==null&&expeditionObservation.current!==previousExpedition){observed.current=previous;setPickerRevision(x=>x+1);}
        expeditionObservation.current=previousExpedition;
      }
      let deferred=inSortie(previous);
      const refreshAfterReturn=state=>{
        const event=getController()?.getSortieReturn?.()||{revision:state.sortieReturnRevision||0,at:state.sortieReturnAt};
        const sequence=event.revision||0;
        if(kind!=='normal'||sequence===seenSortieReturn.current)return false;
        // Allow poi's store reducer to finish applying the observed port packet.
        if(Number.isFinite(event.at)&&Date.now()-event.at<250)return false;
        seenSortieReturn.current=sequence;observed.current=state;setReturnRefresh(value=>value+1);return true;
      };
      refreshAfterReturn(previous);
      // A hidden page may have missed task-list responses. Show the latest
      // statuses on resume instead of flashing the old synchronization hint.
      setQuestState(previous.questState);
      const timer=setInterval(()=>{
        if(isUpdatePaused(getController()))return;
        const next=getStore();
        refreshProgress(next);
        // Quest changes update this small read-only section without invalidating
        // the route/loadout inspection or the recommendation caches.
        setQuestState(previous=>previous===next.questState?previous:next.questState);
        if(kind==='normal'){
          const nextPicker=pickerKey(next),returned=refreshAfterReturn(next);
          // Check in-place master changes only while an enlarged node is open.
          const visibleIndex=mapAirSnapshot.current?.value;
          if(visibleIndex&&visibleIndex.signature!==enemyAir.equipmentIndex(next).signature){
            observed.current=next;setMapAirRevision(value=>value+1);
          }
          const nextMorale=moraleKey(next);
          if(!inSortie(next)){
            const nextSupply=supplySignature(next,slots);
            if(nextSupply!==previousSupply){previousSupply=nextSupply;observed.current=next;setSupplyRevision(value=>value+1);}
          }
          const displayed=view.current?.value,applied=appliedForecast.current;
          const nextBase=baseKey(next),sync=normalAirbaseSyncKey(next,area),syncChanged=!inSortie(next)&&sync!==previousSync;
          const baseChanged=!inSortie(next)&&(nextBase!==previousBase||syncChanged&&!displayed?.report?.valid);
          if(syncChanged){
            previousSync=sync;observed.current=next;
            if(displayed?.routeBases&&!baseChanged)setPickerRevision(value=>value+1);
          }
          // The original comparison batch is gone after application. Watch the
          // verified fleet independently, including in-place damage and refits.
          if(applied&&!resumePending.current&&!inSortie(next)){
            if(returned||applied.inputKey!==normalForecastKey(next,slots,{area,fleet,phase:effectivePhase,landBases:applied.bases})){
              observed.current=next;retireForecast(applied.report);setCombatRevision(value=>value+1);
            }else if(baseChanged&&displayed?.routeBases)applyingDraft.current={...applied,transferRefresh:true};
          }
          // A single-route refresh has no recommendation batch to watch it.
          if(!applied&&displayed?.report===forecastRefresh.current?.report&&forecastRefresh.current?.requested&&
            !resumePending.current&&!inSortie(next)&&displayed.combatInputKey!==normalForecastKey(next,displayed.slots,
              {area,fleet,phase:displayed.effectivePhase,landBases:displayed.routeBases})){
            observed.current=next;retireForecast(displayed.report);setCombatRevision(value=>value+1);
          }
          // A map-info sync changes global base flags even on maps without bases.
          // An unavailable draft still needs inspection when the inventory returns.
          if(baseChanged&&(displayed?.routeBases||!displayed?.report?.valid)){
            observed.current=next;routeCache.current=null;preparedRoutes.current.clear();
            if(routeCombatSnapshot.current){routeCombatGeneration.current++;routeCombatSnapshot.current=null;}
            setRevision(value=>value+1);
          }
          if(baseChanged)previousBase=nextBase;
          if(!returned&&!inSortie(next)&&nextMorale!==previousMorale){observed.current=next;setReturnRefresh(value=>value+1);}
          if(!returned&&!inSortie(next)&&next.info?.useitems!==previous.info?.useitems){observed.current=next;setReturnRefresh(value=>value+1);}
          if(!inSortie(next))previousMorale=nextMorale;
          // In-place edits are also checked on opening the picker and before
          // switching routes. Do not re-score unaffected routes.
          if(routeCombatSnapshot.current&&(returned||['ships','equips','fleets','repairs'].some(k=>next.info?.[k]!==previous.info?.[k])||
            next.info?.basic?.api_member_id!==previous.info?.basic?.api_member_id))expireRouteResults(next);
          if(!returned&&nextPicker!==previousPicker){observed.current=next;setPickerRevision(x=>x+1);}
          previous=next;previousPicker=nextPicker;return;
        }
        if(kind==='expedition'){
          observeDeparture(next);
          const nextPicker=pickerKey(next),nextDisplay=expeditionDisplayKey(next,slots,fleet,missionId);
          if(nextDisplay!==previousExpedition||nextPicker!==previousPicker){observed.current=next;setPickerRevision(x=>x+1);}
          previous=next;previousPicker=nextPicker;previousExpedition=nextDisplay;expeditionObservation.current=nextDisplay;return;
        }
        // Battle packets repeatedly replace ship and map data. Keep the draft
        // and its visible results stable until the fleet returns; explicit user
        // actions still inspect the latest store through their own paths.
        const ongoing=inSortie(next),sameAccount=(next.info?.basic?.api_member_id??null)===(previous.info?.basic?.api_member_id??null);
        if(ongoing&&sameAccount){deferred=true;return;}
        const nextPicker=pickerKey(next);
        const changed=['ships','equips','fleets','repairs','basic','maps'].some(k=>next.info?.[k]!==previous.info?.[k])||
          next.const!==previous.const||next.expeditionProgress!==previous.expeditionProgress;
        if(deferred||changed)setRevision(x=>x+1);
        else if(nextPicker!==previousPicker){observed.current=next;setPickerRevision(x=>x+1);}
        previous=next;previousPicker=nextPicker;deferred=ongoing;
      },1000);return()=>clearInterval(timer);
    },[paused,kind,area,effectivePhase,slots,fleet,missionId,popup,landBaseEntry,area==='5-5'&&working]);
    const {expeditionResultKey:estimateKey,expeditionInput:expeditionWatchKey}=kind==='expedition'?expeditionInputs(store,slots,fleet,missionId):{};
    React.useEffect(()=>{
      if(paused)return;
      // Prepared route changes already inspected the exact merged draft.
      // Avoid clearing it or repeating the same work after the debounce.
      if(!resumePending.current&&report.valid&&report.settingsKey===JSON.stringify(settings)&&
        (kind!=='expedition'||report.expeditionInput===expeditionWatchKey)&&
        (kind!=='normal'||report.route?.encounterStage===encounterStage.encounterStage(getStore(),area,effectivePhase))&&
        JSON.stringify(report.scheme)===JSON.stringify(W.scheme(slots,fleet)))return;
      return deferUiWork(getController,80,()=>{if(alive.current){
        const run=applyingDraft.current;
        // React may show the idle panel before onApply settles. Do not consume
        // this run until its own receipt arrives, or poll for it on a timer.
        if(run?.started&&run.success===undefined){run.awaitingReceipt=true;return;}
        const current=getStore(),next=kind==='normal'&&!prepared.current?{valid:false}:W.inspect(getController(),current,slots,settings);
        const displayed=view.current?.value;
        if(kind==='normal'&&!run&&resumePending.current&&next.valid&&displayed?.report===report&&
          finalReading(displayed.combat)&&expiredReport.current!==report&&next.settingsKey===report.settingsKey&&
          displayed.combatInputKey===normalForecastKey(current,slots,{area,fleet,phase:effectivePhase,landBases:displayed.routeBases})){
          // Another page used the execution lock. Its receipt does not belong
          // to us, but our own unchanged forecast can follow the new preview.
          asyncCombat.current={report:next,key:displayed.combatKey,value:displayed.combat};
        }
        applyingDraft.current=null;appliedForecast.current=null;
        if(run?.key&&run.started&&run.success&&run.report===report&&run.token===operation.current&&
          next.valid&&!next.planningOnly&&next.route?.encounterStage===report.route?.encounterStage&&
          (run.transferRefresh||resumePending.current&&next.settingsKey===report.settingsKey)&&
          !inSortie(current)&&run.sortie===sortieRevision(current)){
          // The game may have retained equivalent equipment rather than the
          // draft's original IDs. Compare with what we actually submitted.
          const live=W.importFleet(current,fleet),observedBases=airbaseEditor.observedDraft(current,area);
          if(live.status==='ready'&&run.key===normalApplicationKey(current,W.scheme(live.slots,fleet),next.scheme,run.bases,observedBases)&&
            (run.includesBase||run.baseKey===JSON.stringify(observedBases)))appliedForecast.current={...run,report:next,
              inputKey:normalForecastKey(current,slots,{area,fleet,phase:effectivePhase,landBases:run.bases})};
        }
        observed.current=current;resumePending.current=false;
        setReport(kind==='expedition'?{...next,...expeditionInputs(current,slots,fleet,missionId)}:next);
      }});
    },[slots,fleet,area,target,effectivePhase,missionId,revision,paused,expeditionWatchKey,receiptRevision]);
    React.useEffect(()=>shipDrag(grid.current,(a,b)=>{
      // Capture positions only for an explicit drag swap, relative to the grid.
      // Equipment edits and scrolling must never replay old viewport offsets.
      const origin=grid.current.getBoundingClientRect();
      positions.current=new Map([...grid.current.querySelectorAll('[data-ship-id]')].map(card=>{
        const box=card.getBoundingClientRect();return [card.dataset.shipId,{x:box.x-origin.x,y:box.y-origin.y}];
      }));
      const next=slots.slice();[next[a],next[b]]=[next[b],next[a]];
      if((a===0||b===0)&&next[0]?.automaticFlagship)next[0]={...next[0],automaticFlagship:false};
      invalidateRouteChoices();commit(next);
    },disabled||hidden),[slots,disabled,hidden,fleet]);
    React.useEffect(()=>{
      const previous=positions.current;positions.current=new Map();
      if(!previous.size||!grid.current||grid.current.ownerDocument?.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
      const origin=grid.current.getBoundingClientRect();
      grid.current.querySelectorAll('[data-ship-id]').forEach(card=>{
        const box=card.getBoundingClientRect(),old=previous.get(card.dataset.shipId);
        const x=box.x-origin.x,y=box.y-origin.y;
        if(old&&card.animate&&(old.x!==x||old.y!==y))card.animate([
          {transform:`translate(${old.x-x}px,${old.y-y}px)`},{transform:'translate(0,0)'}],{duration:220,easing:'ease-out'});
      });
    },[slots]);
    React.useEffect(()=>{if(disabled)setPopup(null);},[disabled]);
    React.useEffect(()=>{if(!popup)return;const document=popupList.current?.ownerDocument||grid.current?.ownerDocument;if(!document)return;
      const escape=e=>{if(e.key==='Escape')setPopup(null);};
      document.addEventListener('keydown',escape);return()=>document.removeEventListener('keydown',escape);
    },[popup]);
    const open=(index,slot)=>{
      observed.current=getStore();
      const ship=slot===undefined&&slots[index]?observed.current.info?.ships?.[slots[index].id]:null;
      const type=ship&&observed.current.const?.$ships?.[ship.api_ship_id]?.api_stype;
      setSearch('');setEquipmentCategory(null);setEquipmentGroup(null);setEquipmentSort('default');
      setShipType(type!=null?`type:${type}`:'all');setShipSort('level-desc');setPopup({index,slot});
    };
    React.useEffect(()=>{if(popupList.current)popupList.current.scrollTop=0;},[popup,search,equipmentCategory,equipmentGroup,equipmentSort,shipType,shipLock,shipSort]);
    const choosePlan=(row,key=conditionKey,selectedRoute='',ready)=>{
      const current=getStore(),next=W.merge(current,slots,row.scheme,{preservePositions:kind!=='normal'||area==='5-2'&&target==='C'}),
        nextRoute=row.routeKey||selectedRoute||'';
      const nextSettings={...settings,phase:phaseForRoute(nextRoute)};
      const sameInspection=kind!=='expedition'&&ready?.report?.valid&&(row.planningOnly||!ready.report.planningOnly)&&ready.report.settingsKey===JSON.stringify(nextSettings)&&
        JSON.stringify(ready.report.scheme)===JSON.stringify(W.scheme(next,fleet));
      if(!sameInspection&&!row.planningOnly)getController().preview('fleet',W.scheme(next,fleet));
      const inspection=sameInspection?ready.report:W.inspect(getController(),current,next,nextSettings);
      observed.current=current;commit(next,kind==='expedition'?{...inspection,...expeditionInputs(current,next,fleet,missionId)}:inspection);prepared.current=true;setDraftContext(key);setPathIndex(0);setNodeId(null);setNotice('路线与编成已同步');
      if(kind==='expedition')setExpeditionCompleted(true);
      displayRoute(nextRoute,nextRoute!==selectedRoute);
    };
    const importCurrentFleet=number=>{
      if(disabled)return;
      const current=getStore(),imported=W.importFleet(current,number);
      if(imported.status!=='ready'){setError(({empty:'空舰队',unsynced:'舰队资料未同步',unsupported:'超过六艘'})[imported.status]||'舰队资料未同步');return;}
      const next=kind==='normal'?imported.slots.map(slot=>slot?{...slot,preselected:true,preselectionComplete:true}:slot):imported.slots;
      operation.current++;routeCache.current=null;invalidateRouteCombat();resultViews.current.clear();
      setChoices([]);setRouteDrafts({});setCompletedQuests([]);setExcluded([]);setPopup(null);setNoPlan('');setPathIndex(0);setNodeId(null);
      observed.current=current;prepared.current=kind==='normal';
      // An imported fleet is a fixed draft to inspect, not a recommendation
      // for whichever curated fleet strategy happened to be selected before.
      if(kind==='normal'){
        const adaptive=routePlans.recommendedOptions(area,target,effectivePhase,selectionSettings,current).find(option=>option.fallback);
        displayRoute(adaptive?.key||'',true);
      }
      const inspection=W.inspect(getController(),current,next,settings);
      commit(next,kind==='expedition'?{...inspection,...expeditionInputs(current,next,fleet,missionId)}:inspection);setDraftContext(conditionKey);
      if(kind==='expedition')setExpeditionCompleted(false);
    };
    const cacheKey=(requestedGoal=goal,requestedPhase=phase,reserved=landBaseItems)=>JSON.stringify([kind,area,target,requestedPhase,purpose,missionId,requestedGoal,fleet,excluded,filterKey,reserved,
      slots.map((s,i)=>s&&(s.pin||Object.keys(s.keep).length)?[i,s.id,s.pin,!!s.automaticFlagship,Object.keys(s.keep).map(k=>[k,k==='ex'?s.ex:s.slots[k]])]:null),...(selectedQuests.length?[selectedQuests]:[])]);
    const trainingPositions=area==='5-2'&&target==='C';
    const normalSearchHolds=rows=>W.recommendationHolds(rows,{preservePositions:trainingPositions,preserveFlagship:true});
    const baseInputs=(state,draft)=>{
      const planningBases=kind==='normal'?airbaseEditor.rebaseDraft(state,area,draft):null;
      const planningItems=[...new Set((planningBases||[]).flatMap(base=>base.slots||[]).map(slot=>slot.itemId).filter(id=>id>0))].sort((a,b)=>a-b);
      const bossBases=target==='boss'&&planningBases?.length?planningBases:null;
      return {planningBases,planningItems,bossBases};
    };
    const normalQuery=(query,requestedPhase,routeKey,bossBases,planningItems)=>({
      ...query,area,target,phase:requestedPhase||undefined,...(routeKey?{routeKey}:{}),
      ...(bossBases?{landBases:bossBases}:{}),...(planningItems.length?{landBaseEquipmentIds:planningItems}:{}),
      airGoal:'superiority',heldSlots:normalSearchHolds(slots)
    });
    // The shared cache has no map or draft inputs. Changing routes must
    // neither cancel a running pass nor schedule a new one.
    React.useEffect(()=>{
      if(paused||working||kind!=='normal')return;
      const service=getController();
      if(!service?.precomputeShared)return;
      let stopped=false,timer;
      const current=()=>!stopped&&alive.current&&!globalThis.document?.hidden&&!isUpdatePaused(service);
      const attempt=async()=>{
        if(stopped||!alive.current||isUpdatePaused(service))return;
        try{
          if(current()&&await service.precomputeShared(current))return;
        }catch(_){return;}
        if(!stopped)timer=setTimeout(attempt,2000);
      };
      timer=setTimeout(attempt,2000);
      return ()=>{stopped=true;clearTimeout(timer);service.cancelNormalPrecompute();};
    },[paused,working,kind,revision,kind==='normal'&&!paused?sortieRevision(store):null]);
    const normalHolds=rows=>{
      const holds=normalSearchHolds(rows).map(hold=>hold&&
        ({...hold,keep:Object.fromEntries(Object.entries(hold.keep).sort(([a],[b])=>a.localeCompare(b)))}));
      return trainingPositions?holds:holds.filter(Boolean).sort((a,b)=>a.id-b.id);
    };
    const preparedRoute=(key,current,rows=slots)=>{
      const entry=preparedRoutes.current.get(key);
      if(!entry||
        entry.signature!==JSON.stringify([kind,area,target,purpose,missionId,goal,fleet,excluded,filterKey,normalHolds(rows),selectedQuests])||
        entry.fingerprint!==normalSnapshotKeys(current,area).full||
        entry.baseSignature!==null&&entry.baseSignature!==airbaseView.planningSignature(current)||
        entry.report.settingsKey!==JSON.stringify({...settings,phase:phaseForRoute(key,current)}))return null;
      return entry;
    };
    const publishCalculation=(value,progress)=>{const channel=calculationChannel.current;channel.progress=progress.snapshot();channel.value=value;for(const listener of channel.listeners)listener(value);};
    const startProgressTimer=(progress,isActive)=>{
      const timer=setInterval(()=>{
        if(!isActive()){clearInterval(timer);return;}
        const value=progress.tick();if(value)publishCalculation(value,progress);
      },1000);
      return timer;
    };
    const requestNormalRoute=(service,query,signature,initialStore,sourceFingerprint,onProgress,isCurrent)=>{
      const pending=routeRequests.current.get(signature);
      if(pending&&pending.info===initialStore.info&&pending.master===initialStore.const&&pending.fingerprint===sourceFingerprint)return pending.promise;
      const promise=(async()=>{const {snapshotId}=service.createSnapshot();return service.recommendNormalFleet({...query,snapshotId},onProgress,isCurrent);})();
      const entry={info:initialStore.info,master:initialStore.const,fingerprint:sourceFingerprint,promise};routeRequests.current.set(signature,entry);
      const clear=()=>{if(routeRequests.current.get(signature)===entry)routeRequests.current.delete(signature);};
      promise.then(clear,clear);return promise;
    };
    const assessedOption=(option,ready)=>{
      if(!ready||!option.row)return option;
      const scheme=W.scheme(ready.slots,fleet),row=option.row;
      // A manual lock can change the merged fit. Its forecast is still valid,
      // but the recommendation's victory rate belonged to the original fit.
      const same=JSON.stringify(scheme)===JSON.stringify(row.scheme);
      return {...option,row:{...row,scheme,questPlan:same?row.questPlan:null,sortieScore:same?row.sortieScore:null}};
    };
    const isFishingRoute=key=>!!key&&routeOptions.some(option=>option.key===key&&option.saury);
    const routeVisible=key=>sauryUiEnabled||!isFishingRoute(key);
    const startRouteCombat=(found,options,requestedPhase,initialStore,baseStore,baseSignature,sourceKeys,signature,proposalFor,selectLandBaseCombat,timings,priorityKey,onProgress,routeOnly)=>{
      const generation=++routeCombatGeneration.current,context=routeCombatContext.current,service=getController();
      const initialInfo=initialStore.info,initialMaster=initialStore.const;
      const prepared=routeOnly?new Map(preparedRoutes.current):new Map();
      if(routeOnly)prepared.delete(priorityKey);
      preparedRoutes.current=prepared;
      const snapshot=routeCombatSnapshot.current={observed:sourceKeys.inputs,sortie:sortieRevision(initialStore)};
      const fishing=isFishingRoute(priorityKey);
      const routeChoices=options.filter(option=>isFishingRoute(option.key)===fishing);
      const routeOptions=routeOnly?routeChoices:routePlans.recommendedOptions(area,target,undefined,selectionSettings,initialStore)
        .filter(option=>!!option.saury===fishing&&routeVisible(option.key)&&(!option.fallback||found.routeResults?.some(row=>row.key===option.key&&row.status==='available')));
      const current=requestedPhase||'';
      const currentKeys=new Set(routeOptions.filter(option=>(option.phase||'')===current).map(option=>option.key));
      setBatchRouteChoices(previous=>Object.fromEntries(Object.entries(previous).filter(([key])=>!currentKeys.has(key))));
      setRouteCombatResults(previous=>({...Object.fromEntries(Object.entries(previous).filter(([key,value])=>!currentKeys.has(key)&&value?.status!=='pending')),
        ...Object.fromEntries(routeChoices.map(option=>[option.key,{status:'pending'}]))}));
      const cancelled=()=>{
        if(!alive.current||routeCombatGeneration.current!==generation)return true;
        const currentStore=getStore();
        if(routeCombatContext.current!==context){invalidateRouteCombat();return true;}
        if((currentStore.info!==initialInfo||currentStore.const!==initialMaster)&&expireRouteResults(currentStore))return true;
        if(baseSignature!==null&&airbaseView.planningSignature(currentStore)!==baseSignature){invalidateRouteCombat();return true;}
        return false;
      };
      let resolvePriority,releaseRemainder;const priority=new Promise(resolve=>{resolvePriority=resolve;});
      const remaining=new Promise(resolve=>{releaseRemainder=resolve;});
      routeCombatRelease.current?.();
      const release=selectedKey=>{if(routeCombatRelease.current===release)routeCombatRelease.current=null;releaseRemainder(selectedKey);};
      routeCombatRelease.current=release;
      let visited=0;
      const total=routeChoices.length;
      // The foreground search can finish before the remaining comparisons.
      const batch=work(runRouteCombatBatch)({firstPhase:current,firstResult:found,isCancelled:cancelled,
        evaluate:requested=>assessRouteChoices({store:baseStore,service,slots,fleet,
          settings:{...settings,phase:requested},options:routeChoices,isCancelled:cancelled,priorityKey,awaitingDispatch:!!proposalFor,
          reviewBases:proposalFor&&selectLandBaseCombat&&!routeOnly&&!selectedQuests.length?
            (option,report)=>selectLandBaseCombat({store:baseStore,report,option,proposal:proposalFor(option,report)},()=>!cancelled()):null,
          // Adaptive selection waits for the complete batch below. Deferring
          // that same batch until completion would deadlock the workbench.
          waitAfterPriority:total>1&&priorityKey&&!String(priorityKey).startsWith('fallback:')?()=>remaining:undefined,
          // Compare fleets first. Only a route already selected by the player
          // can proceed directly to its final air support assessment.
          landBases:priorityKey&&proposalFor?(option,merged,checked)=>{
            if(option.key!==priorityKey||option.fallback)return;
            onProgress({stage:'landBase'});
            return proposalFor(option,checked);
          }:undefined,
          selectLandBaseCombat:selectLandBaseCombat?(args=>selectLandBaseCombat(args,()=>!cancelled())):undefined,
          onTiming:timings?rows=>timings.push(...rows):undefined,
          onPrepared:(option,result)=>{
            const entry={...result,phase:option.phase||requestedPhase||'',fingerprint:sourceKeys.full,baseSignature,signature};
            if(proposalFor&&!entry.landBaseProposal)entry.dispatchOption=option;
            entry.inputKey=forecastKeyFor(baseStore,entry);
            prepared.set(option.key,entry);
            if(option.key===priorityKey&&!cancelled())preparedRoutes.current=prepared;
          },
          onResult:(option,result)=>{
            visited++;
            if(!priorityKey||String(priorityKey).startsWith('fallback:'))onProgress({stage:'routes',completed:visited,total});
            if(option.key===priorityKey&&!cancelled()){
              setRouteCombatResults(previous=>({...previous,[option.key]:result}));
              resolvePriority({[option.key]:result});
            }
          }},{merge:W.merge,inspect:W.inspect,
              ...(typeof service?.assessWorkbenchCombat==='function'?{assess:args=>service.assessWorkbenchCombat(args,()=>!cancelled())}:{})}),
        publish:(requested,result,combat)=>{
          if(expireRouteResults(getStore()))return;
          const options=routeChoices.map(option=>assessedOption(option,prepared.get(option.key)));
          const complete={...Object.fromEntries(routeOptions.filter(option=>(option.phase||'')===requested)
            .map(option=>[option.key,{status:'unknown'}])),...combat};
          preparedRoutes.current=prepared;
          snapshot.published=true;
          setBatchRouteChoices(previous=>({...previous,...Object.fromEntries(options.map(option=>[option.key,option]))}));
          setRouteCombatResults(previous=>({...previous,...complete}));
        },
        onError:requested=>setRouteCombatResults(previous=>({...previous,...Object.fromEntries(routeOptions
          .filter(option=>(option.phase||'')===requested).map(option=>[option.key,{status:'unknown'}]))}))
      });
      batch.then(()=>resolvePriority(null),()=>resolvePriority(null));
      // Both the fleet comparison and the foreground dispatch must finish
      // before another route can use the worker. Never re-rank the winner.
      const finishDispatches=work(async([results,selectedKey])=>{
        if(!results||!selectedKey||cancelled()||expireRouteResults(getStore()))return;
        // A quick route switch can leave unfinished siblings in the prepared
        // map. Resume only inspections belonging to this exact search.
        const jobs=[];
        for(const [key,entry] of prepared){
          const option=entry.dispatchOption;
          if(!option||key===selectedKey||entry.landBaseProposal||entry.signature!==signature||
             entry.fingerprint!==sourceKeys.full||entry.baseSignature!==baseSignature||entry.phase!==current)continue;
          const active=()=>!cancelled()&&snapshot.observed===sourceKeys.inputs&&prepared.get(key)===entry;
          if(!active())return;
          const publish=combat=>setRouteCombatResults(previous=>({...previous,[key]:combat}));
          publish({status:'pending'});
          try{
            const {report}=entry,proposal=proposalFor(option,report);
            jobs.push({row:{report,option,proposal},active,complete:selected=>{
              if(!active()||expireRouteResults(getStore())||snapshot.observed!==sourceKeys.inputs)return;
              if(!selected?.proposal||!finalReading(selected.assessment)){publish({status:'unknown'});return;}
              const combat={...selected.assessment,landBaseProposal:selected.proposal};
              const ready={...entry,dispatchOption:null,combat,landBaseProposal:selected.proposal};
              ready.inputKey=forecastKeyFor(baseStore,ready);
              prepared.set(key,ready);
              publish(combat);
            }});
          }catch(error){
            if(!active())return;
            publish({status:'unknown',reasons:[error?.message||'战况暂无法计算']});
          }
        }
        if(!jobs.length)return;
        if(typeof service?.selectWorkbenchLandBaseBatch==='function'){
          await service.selectWorkbenchLandBaseBatch(baseStore,jobs.map(job=>job.row),
            ()=>!cancelled()&&snapshot.observed===sourceKeys.inputs,(index,result)=>jobs[index].complete(result));
          return;
        }
        for(const job of jobs){
          if(!job.active())return;
          try{job.complete(await selectLandBaseCombat({store:baseStore,...job.row},job.active));}
          catch(_){job.complete(null);}
        }
      });
      if(proposalFor)Promise.all([batch,remaining]).then(finishDispatches).catch(()=>{
        if(alive.current&&generation===routeCombatGeneration.current){
          const failed=[...prepared].filter(([,entry])=>entry.dispatchOption).map(([key])=>[key,{status:'unknown'}]);
          setRouteCombatResults(previous=>({...previous,...Object.fromEntries(failed)}));
        }
      });
      return {all:batch,priority,release};
    };
    const complete=work(async(requestedStyle=style,automatic=false,requestedRoute=mapRoute,requestedGoal=goal)=>{
      if(disabled)return;
      // The new explicit search supersedes unfinished route comparisons from
      // an earlier result. Preserve the draft while retiring their workers.
      if(kind==='normal'&&!automatic){
        expireRouteResults(getStore(),true);
        if(routeCombatSnapshot.current)invalidateRouteCombat();
      }
      const diagnosticService=kind==='normal'?getController():null;
      const proposeLandBases=kind!=='normal'?null:typeof diagnosticService?.selectWorkbenchLandBaseCombat==='function'?
        (_store,{bases})=>({autoFit:true,bases}):(basePlanner.current||=landBaseProposalCache.createLandBaseProposalCache());
      const selectLandBaseCombat=kind==='normal'?(args,isCurrent)=>typeof diagnosticService?.selectWorkbenchLandBaseCombat==='function'?
        diagnosticService.selectWorkbenchLandBaseCombat(args,isCurrent):(baseSelector.current||=landBaseCombatChoice.createLandBaseCombatSelector({finalize:true}))(args):null;
      const timings=diagnosticService?.getExperimentalSettings?.()?.performanceDebug?[]:null;
      let combatRequest=null,priorityCombat=null,releaseRouteBatch=null,completedRouteKey,completedTasks=[],selectedTasks=[];
      const token=++operation.current,key=JSON.stringify([kind,area,target,phase,'clear',requestedStyle,missionId,requestedGoal,filterKey,...(selectedQuests.length?[selectedQuests]:[])]);
      const progress=createCalculationProgress({sortie:kind==='normal'});let progressActive=true,completed=false;
      const origin=conditionKey,initialStore=getStore(),requestedPhase=phaseForRoute(requestedRoute,initialStore);
      const activeQuestCodes=unclaimedQuests(selectedQuests,initialStore.questState),questSelectionChanged=activeQuestCodes!==selectedQuests;
      const resultKey=questSelectionChanged?JSON.stringify([kind,area,target,phase,'clear',requestedStyle,missionId,requestedGoal,filterKey,
        ...(activeQuestCodes.length?[activeQuestCodes]:[])]):key;
      const {planningBases,planningItems,bossBases}=baseInputs(initialStore,landBases);
      const initialInfo=initialStore.info,initialMaster=initialStore.const;
      let baseSignature=null,baseStore=initialStore,sourceKeys=null;
      const proposalFor=planningBases?.length?(option,report)=>proposeLandBases(baseStore,{area,
        routeNodes:routePlans.orderedPathNodes(routePlans.fleetPaths(report.route,option)),scheme:report.scheme,bases:planningBases}):null;
      try{
        if(kind==='normal')sourceKeys=normalSnapshotKeys(initialStore,area);
        if(kind==='normal'&&landBases?.length){
          baseSignature=airbaseView.planningSignature(initialStore);
          // The observed airbase list can be an Electron cross-window proxy.
          // Read it once per request; later compare with the live signature.
          baseStore={...initialStore,info:{...initialInfo,airbase:structuredClone(initialInfo.airbase)}};
          if(airbaseView.planningSignature(initialStore)!==baseSignature)throw Error('基地航空队资料已变化，请重新补全');
        }
      }catch(error){setError(error?.message||'基地航空队资料读取失败，请重试');return;}
      const sourceFingerprint=sourceKeys?.full;
      const inputsChanged=current=>normalSnapshotKeys(current,area).inputs!==sourceKeys.inputs;
      const refreshedInputs=current=>(current.info!==initialInfo||current.const!==initialMaster)&&inputsChanged(current);
      const holds=normalHolds(slots);
      const combatSignature=JSON.stringify([kind,area,target,purpose,missionId,requestedGoal,fleet,excluded,filterKey,holds,activeQuestCodes]);
      const fishing=kind==='normal'&&isFishingRoute(requestedRoute);
      const selectedPreset=kind!=='normal'||!automatic&&requestedRoute===autoRouteKey||String(requestedRoute).startsWith('fallback:')?'':requestedRoute;
      // A picker group selects a journey. Resolve its concrete fleet only
      // after comparing all members, including on a route switch.
      const selectedGroup=selectedPreset&&routeOptions.find(option=>option.key===selectedPreset)?.groupKey;
      const routeOnly=!!selectedPreset&&!selectedGroup&&(automatic||fishing);
      const fullSignature=cacheKey(requestedGoal,requestedPhase,bossBases||planningItems);
      const signature=kind==='expedition'?JSON.stringify([cacheKey(supportTarget(missionId)?requestedGoal:'both'),revision]):routeOnly?
        JSON.stringify([fullSignature,requestedRoute]):fullSignature;
      publishCalculation(progress.update({stage:'prepare'}),progress);
      const progressTimer=startProgressTimer(progress,()=>progressActive&&alive.current&&token===operation.current);
      setWorking(true);setActivity(automatic?'route':'complete');setNotice('');setError('');setPopup(null);setNoPlan('');
      await new Promise(resolve=>setTimeout(resolve,20));
      const onProgress=value=>{if(progressActive&&alive.current&&token===operation.current)publishCalculation(progress.update(value),progress);};
      try{
        if(!alive.current||token!==operation.current)return;
        if(activeQuestCodes.length){
          const related=questRequirements.listRelatedQuests({state:initialStore,slots,deckId:fleet,
            mapId:kind==='normal'?area:undefined,missionId:kind==='expedition'?missionId:undefined,questState:initialStore.questState});
          if(related.status!=='ready'||activeQuestCodes.some(code=>!related.tasks.some(task=>task.code===code)))
            throw Error('所选任务已变化或未同步，请重新选择任务');
          selectedTasks=related.tasks.filter(task=>activeQuestCodes.includes(task.code));
          completedTasks=completedSelection(activeQuestCodes,selectedTasks);
        }
        const stamp=kind==='expedition'?snapshots.fingerprint(initialStore):null;
        let cached=!questSelectionChanged&&routeCache.current?.get(signature);
        // An exact switch can reuse a stage search that produced this route.
        if(routeOnly&&!fishing&&!questSelectionChanged&&cached?.fingerprint!==sourceFingerprint){
          const stage=routeCache.current?.get(fullSignature);
          if(stage?.found.recommendations?.some(row=>row.routeKey===requestedRoute))cached=stage;
        }
        let found;
        if(cached&&(kind==='expedition'?cached.stamp===stamp&&cached.found.goals?.[requestedGoal]:cached.fingerprint===sourceFingerprint))found=kind==='expedition'?{...cached.found,...cached.found.goals[requestedGoal]}:cached.found;
        else{
          const service=getController();
          const query={fleet,fixedShipIds:slots.filter(s=>s&&(s.pin||Object.keys(s.keep).length)).map(s=>s.id),excludedShipIds:excluded,
            ...(activeQuestCodes.length?{questCodes:activeQuestCodes}: {})};
          const isCurrent=()=>alive.current&&token===operation.current;
          const searchStart=timings?performance.now():0;
          if(kind==='normal')found=await requestNormalRoute(service,
            normalQuery(query,requestedPhase,routeOnly?requestedRoute:null,bossBases,planningItems),signature,initialStore,sourceFingerprint,onProgress,isCurrent);
          else {const {snapshotId}=service.createSnapshot();found=await service.recommendExpeditionFleet({...query,snapshotId,limit:3,missionId,goal:requestedGoal,heldSlots:W.recommendationHolds(slots),
              ...(slots[0]&&(slots[0].pin||Object.keys(slots[0].keep).length)?{fixedFlagshipId:slots[0].id}:{})},onProgress,isCurrent);}
          if(timings)timings.push({name:'workbench.search',ms:performance.now()-searchStart});
        }
        if(!alive.current||token!==operation.current||![origin,key].includes(latest.current))return;
        onProgress({stage:kind==='normal'?'routes':'verify'});
        const currentStore=getStore();
        // The synchronized view may recreate info on every read. For
        // expeditions compare the actual account data, including in-place
        // mutations, instead of the wrapper's object identity.
        if(kind==='expedition'?snapshots.fingerprint(currentStore)!==stamp:refreshedInputs(currentStore))throw Error('舰队资料已变化，请重新补全');
        if(baseSignature!==null&&airbaseView.planningSignature(currentStore)!==baseSignature)throw Error('基地航空队资料已变化，请重新补全');
        if(activeQuestCodes.length){
          const current=getStore(),related=questRequirements.listRelatedQuests({state:current,slots,deckId:fleet,
            mapId:kind==='normal'?area:undefined,missionId:kind==='expedition'?missionId:undefined,questState:current.questState});
          if(unclaimedQuests(activeQuestCodes,current.questState)!==activeQuestCodes){selectQuests(unclaimedQuests(selectedQuests,current.questState),current.questState);return;}
          if(related.status!=='ready'||activeQuestCodes.some(code=>!related.tasks.some(task=>task.code===code)))throw Error('所选任务已变化，请重新选择任务');
        }
        if(!routeCache.current)routeCache.current=new Map();
        if(!questSelectionChanged)routeCache.current.set(signature,{key:signature,stamp,fingerprint:sourceFingerprint,found});
        // Keep recent gauges available when switching back, with the same
        // snapshot, filters and manual constraints. Bound retained full fleets.
        while(routeCache.current.size>8)routeCache.current.delete(routeCache.current.keys().next().value);
        const options=W.routeChoices(found,{catalog:overview?.options,area,phase:requestedPhase,quests:selectedTasks,routeOnly,context:resultKey})
          .filter(option=>kind!=='normal'||routeVisible(option.key)&&(!routeOnly||option.key===requestedRoute));
        // Don't publish a new adaptive policy against the old draft if the
        // player stops during the forecast or final land-base verification.
        const publishChoices=()=>{
          const refreshedGroups=new Set(options.map(o=>o.groupKey).filter(Boolean));
          setChoices(previous=>previous.filter(c=>(routeOnly||['notFound','unconfirmed'].includes(c.status)&&!refreshedGroups.has(c.groupKey))&&
            !options.some(o=>o.key===c.key)).concat(options));
        };
        const rescue=!routeOnly&&options.find(option=>option.fallback&&option.chance&&option.row?.routeKey===option.key);
        const preferredRoute=selectedGroup&&options.find(o=>o.groupKey===selectedGroup&&o.row&&(!found.routeResults?.length||o.chance))?.key||selectedPreset;
        // A complete search may invalidate the previous route (e.g. a new
        // quest requires carriers). Do not prioritize or wait on that route.
        const requestedAvailable=found.routeResults?.length?options.some(o=>o.key===preferredRoute&&o.row&&o.chance):
          found.recommendations?.some(row=>row.routeKey===preferredRoute);
        // An empty, quest-free draft can also be used to inspect the routing
        // requirements of a deliberately preselected route.
        const canSwitch=kind==='normal'&&!routeOnly&&(activeQuestCodes.length>0||slots.some(Boolean));
        const keepRoute=canSwitch&&!requestedAvailable?'':preferredRoute;
        const priorityKey=keepRoute&&requestedAvailable?keepRoute:rescue?.key||keepRoute;
        let defaultRoute=null,rankedCombat=null;
        if(kind==='normal'){
          setCombatDeferredPhase('');
          const sortStart=timings?performance.now():0;
          const combatBatch=startRouteCombat(found,options,requestedPhase,initialStore,baseStore,baseSignature,sourceKeys,combatSignature,proposalFor,selectLandBaseCombat,timings,priorityKey,onProgress,routeOnly);
          combatRequest=combatBatch.all;priorityCombat=combatBatch.priority;releaseRouteBatch=combatBatch.release;
          if(timings)combatRequest.then(()=>timings.push({name:'workbench.routeSort',ms:performance.now()-sortStart}),()=>{});
          // With no player-selected route, wait for the same assessments that
          // order the picker before committing a fleet. This avoids first
          // showing a catalogue default and then jumping to the best route.
          if(landBases?.length||!keepRoute||typeof getController()?.assessWorkbenchCombat==='function'){
            const combat=await (priorityKey&&!String(priorityKey).startsWith('fallback:')?priorityCombat:combatRequest);rankedCombat=combat;
            if(!alive.current||token!==operation.current||![origin,key].includes(latest.current))return;
            const assessedStore=getStore();
            if(refreshedInputs(assessedStore))throw Error('舰队资料已变化，请重新补全');
            if(baseSignature!==null&&airbaseView.planningSignature(assessedStore)!==baseSignature)throw Error('基地航空队资料已变化，请重新补全');
            if(!keepRoute){
              const byKey=new Map(options.map(option=>[option.key,option]));
              const ranked=overview.options.map(option=>byKey.get(option.key))
                .filter(option=>option?.row&&option.chance)
                .map(option=>({...assessedOption(option,preparedRoutes.current.get(option.key)),combat:combat?.[option.key]}));
              defaultRoute=routePickerModule.routeNeighbor(ranked,'',requestedPhase,1);
            }
          }
        }
        // Without an explicit selection, the route catalogue can begin with a
        // route for which the search found no fleet (for example 1-5's
        // coastal-defence route). Select the first result that has both an
        // arrival chance and a matching recommendation instead.
        const selectedKey=priorityKey||defaultRoute||found.routeResults?.find(result=>routeVisible(result.key)&&result.chance&&
          found.recommendations?.some(row=>row.routeKey===result.key))?.key||
          (!found.routeResults?.length?found.recommendations?.find(row=>routeVisible(row.routeKey))?.routeKey:undefined);
        const routeResult=found.routeResults?.find(r=>r.key===selectedKey);
        if(kind==='normal'&&!found.recommendations?.length){
          publishChoices();
          const message=recommendationError(found,'当前条件下没有可到达的路线方案，请调整固定舰娘或目标');
          setError(message);setNoPlan({message:'本轮未找到符合路线和当前条件的编成。',
            hint:'可以调整任务勾选、固定舰娘或筛选条件后重试。当前编成已保留。'});
          if(routeResult&&!routeResult.chance)displayRoute(selectedKey,selectedKey!==preferredRoute);
          return;
        }
        if(kind==='expedition'&&!found.recommendations?.length&&!found.closestRecommendation){
          setError(recommendationError(found,'当前条件下没有可用方案，请调整固定舰娘或目标'));
          setNoPlan({message:'本轮未找到符合远征和当前条件的编成。',
            hint:'可以调整任务勾选、固定舰娘或筛选条件后重试。当前编成已保留。'});
          return;
        }
        if(routeResult&&!routeResult.chance){publishChoices();displayRoute(selectedKey,selectedKey!==preferredRoute);return;}
        if(kind==='normal'&&!selectedKey&&found.routeResults?.length)
          throw Error(found.reason||found.message||'当前条件下没有可到达的路线方案，请调整固定舰娘或目标');
        if(!found.recommendations?.length&&!(kind==='expedition'&&found.closestRecommendation))throw Error(found.reason||found.message||'当前条件下没有可用方案，请调整固定舰娘或目标');
        const row=kind==='normal'?found.recommendations.find(r=>r.routeKey===(selectedKey||found.recommendations[0]?.routeKey)):
          found.recommendations[0]||found.closestRecommendation;
        if(!row)throw Error('所选路线没有可用方案，当前编成已保留，请调整固定舰娘或装备');
        const routeKey=row.routeKey||selectedKey;
        const ready=combatRequest?preparedRoutes.current.get(routeKey):null;
        let finalBaseProposal=null,correctedCombat=null;
        if(kind==='normal'&&planningBases?.length){
          const option=options.find(candidate=>candidate.key===routeKey);
          if(option){
            const selected=rankedCombat?.[routeKey];
            if(!ready&&selected?.status==='unknown')throw Error(selected.reasons?.join('；')||'路线编成核对失败');
            finalBaseProposal=row.questPlan?.proposal||selected?.landBaseProposal;
            if(!finalBaseProposal){
              onProgress({stage:'landBase'});
              const finalStart=timings?performance.now():0;
              const checked=ready?.report||W.inspect(getController(),baseStore,
                W.merge(baseStore,slots,row.scheme,{preservePositions:false}),{...settings,fleet,phase:option.phase||requestedPhase||''});
              if(!checked.valid)throw Error(checked.error||'编成核对失败，已保留当前草稿');
              const proposal=proposalFor(option,checked);
              const current=()=>alive.current&&token===operation.current&&[origin,key].includes(latest.current);
              const corrected=await selectLandBaseCombat({store:baseStore,report:checked,option,proposal},current);
              if(!current())return;
              finalBaseProposal=corrected.proposal;
              correctedCombat={...corrected.assessment,landBaseProposal:finalBaseProposal};
              if(timings)timings.push({name:'workbench.finalBase',ms:performance.now()-finalStart});
            }
          }
        }
        if(kind==='normal')onProgress({stage:'verify'});
        const finalStore=getStore();
        if(baseSignature!==null&&airbaseView.planningSignature(finalStore)!==baseSignature)throw Error('基地航空队资料已变化，请重新补全');
        if(sourceKeys&&inputsChanged(finalStore))throw Error('舰队或装备资料已变化，请重新补全');
        if(unclaimedQuests(activeQuestCodes,finalStore.questState)!==activeQuestCodes){
          selectQuests(unclaimedQuests(selectedQuests,finalStore.questState),finalStore.questState);return;
        }
        choosePlan(row,resultKey,preferredRoute,ready);
        publishChoices();
        if(kind==='normal'&&preferredRoute&&!keepRoute&&row.routeKey!==preferredRoute)
          setNotice('原路线无可用方案，已切换路线并填入编成');
        if(correctedCombat){
          if(ready){
            Object.assign(ready,{dispatchOption:null,combat:correctedCombat,landBaseProposal:finalBaseProposal});
            ready.inputKey=forecastKeyFor(finalStore,ready);
          }
          setRouteCombatResults(previous=>({...previous,[routeKey]:correctedCombat}));
        }
        setCompletedQuests(completedTasks);
        if(finalBaseProposal)setLandBaseDrafts(previous=>({...previous,[area]:{bases:finalBaseProposal.bases,warnings:finalBaseProposal.warnings||[]}}));
        completedRouteKey=routeKey;
        if(kind==='expedition'&&!found.recommendations?.length)setNoPlan({message:'本轮未找到达标的远征编成。',
          hint:'已显示最接近的参考编成，请检查任务及未满足的出航条件。'});
        completed=true;
      }catch(e){if(alive.current&&token===operation.current&&[origin,key].includes(latest.current))setError(e.message);}
      finally{
        if(timings){const publish=()=>diagnosticService?.recordWorkbenchTiming?.(timings);
          if(combatRequest)combatRequest.then(publish,publish);else publish();}
        progressActive=false;
        clearInterval(progressTimer);
        if(alive.current&&token===operation.current){
          if(questSelectionChanged){const state=getStore().questState;selectQuests(unclaimedQuests(selectedQuests,state),state);}
          if(completed){publishCalculation(progress.complete(),progress);await new Promise(resolve=>setTimeout(resolve,120));}
          if(alive.current&&token===operation.current){setWorking(false);setActivity('');}
        }
        if(releaseRouteBatch)setTimeout(()=>releaseRouteBatch(completedRouteKey),50);
      }
    });
    const changeGoal=value=>{
      if(disabled||value===goal)return;
      if(expeditionCompleted){
        // Both goal-specific fleets were produced by the same recommendation.
        // Reuse them only while the snapshot, constraints and tasks still match.
        const current=getStore(),signature=JSON.stringify([cacheKey(supportTarget(missionId)?value:'both'),revision]),cached=routeCache.current?.get(signature);
        let reusable=false;
        try{
          const active=unclaimedQuests(selectedQuests,current.questState);
          const related=active.length?questRequirements.listRelatedQuests({state:current,slots,deckId:fleet,
            missionId,questState:current.questState}):null;
          reusable=active===selectedQuests&&(!active.length||related.status==='ready'&&active.every(code=>related.tasks.some(task=>task.code===code)))&&
            cached?.key===signature&&cached.stamp===snapshots.fingerprint(current);
        }catch(_){reusable=false;}
        const candidate=reusable?cached.found.goals?.[value]:null;
        const row=candidate?.recommendations?.[0]||candidate?.closestRecommendation;
        if(row){
          const key=JSON.stringify([kind,area,target,phase,'clear',style,missionId,value,filterKey,...(selectedQuests.length?[selectedQuests]:[])]);
          setGoal(value);setChoices([]);setError('');setNoPlan('');
          try{
            choosePlan(row,key);
            if(!candidate.recommendations?.length)setNoPlan({message:'本轮未找到达标的远征编成。',
              hint:'已显示最接近的参考编成，请检查任务及未满足的出航条件。'});
          }catch(error){setError(error.message);}
          return;
        }
        setGoal(value);setChoices([]);
        return complete(style,false,mapRoute,value);
      }
      setGoal(value);setChoices([]);
    };
    const refreshEquipment=work(async(next,{activate=false}={})=>{
      if(!next.some(Boolean))return;
      const activateDraft=items=>{
        if(!activate)return items;
        prepared.current=true;return items.map(s=>s?.preselectionComplete===false?{...s,preselectionComplete:true}:s);
      };
      const token=++operation.current,key=conditionKey,initialStore=getStore();
      const progress=createCalculationProgress();let progressActive=true,completed=false;
      publishCalculation(progress.update({stage:'prepareEquipment'}),progress);
      const progressTimer=startProgressTimer(progress,()=>progressActive&&alive.current&&token===operation.current);
      setWorking(true);setActivity('equipment');setNotice('');
      await new Promise(resolve=>setTimeout(resolve,20));
      try{
        if(!alive.current||token!==operation.current)return;
        const service=getController(),{snapshotId}=service.createSnapshot();
        const onProgress=value=>{if(progressActive&&alive.current&&token===operation.current)publishCalculation(progress.update(value),progress);};
        const isCurrent=()=>alive.current&&token===operation.current;
        const refitKey=kind==='normal'&&['4-1','5-1','5-5','6-3'].includes(area)?
          W.refitRoute(initialStore,next,routeOptions,selectedRoute)?.key||mapRoute:mapRoute;
        const refitQuests=kind==='normal'?unclaimedQuests(selectedQuests,getStore().questState):[];
        const result=await (kind==='expedition'?service.recommendExpeditionEquipment({snapshotId,scheme:W.scheme(next,fleet),missionId,goal,heldSlots:next.filter(Boolean)},onProgress,isCurrent):
          service.recommendNormalEquipment({snapshotId,scheme:W.scheme(next,fleet),area,target,phase:effectivePhase||undefined,heldSlots:next.filter(Boolean),routeKey:refitKey,
            ...(refitQuests.length?{refitQuestCodes:refitQuests}:{}),
            ...(landBaseItems.length?{landBaseEquipmentIds:landBaseItems}:{})},onProgress,isCurrent));
        if(!alive.current||token!==operation.current||latest.current!==key)return;
        publishCalculation(progress.update({stage:'verify'}),progress);
        if(getStore().info!==initialStore.info||getStore().const!==initialStore.const)throw Error('舰队资料已变化，已保留换船结果，请重新补全');
        const currentQuestState=getStore().questState;
        if(unclaimedQuests(refitQuests,currentQuestState)!==refitQuests){
          selectQuests(unclaimedQuests(selectedQuestsRef.current,currentQuestState),currentQuestState);return;
        }
        const updated=activateDraft(W.withEquipment(next,result.scheme));
        if(kind==='expedition'&&Number(initialStore.info.fleets?.[fleet-1]?.api_mission?.[0])!==0){
          const validated=W.inspect(service,initialStore,updated,settings);if(!validated.valid)throw Error(validated.error||'编成需要调整');
        }else service.preview('fleet',W.scheme(updated,fleet));
        const unchanged=report.valid&&report.settingsKey===JSON.stringify(settings)&&JSON.stringify(report.scheme)===JSON.stringify(W.scheme(updated,fleet));
        const inspection=kind==='normal'?(unchanged?report:W.inspect(service,initialStore,updated,settings)):null;
        const option=kind==='normal'?W.mapOverview(area,target,phase,selectionSettings,initialStore).options.find(o=>o.key===refitKey):null;
        const issue=kind==='normal'?W.draftRouteIssue(inspection,option,inspection?.valid):null;
        if(refitKey!==mapRoute)displayRoute(refitKey,mapRoute===autoRouteKey);
        commit(updated,inspection);setDraftContext(key);if(kind==='expedition')setChoices([]);routeCache.current=null;
        completed=true;
        if(!issue&&result.warnings?.length)setError(result.warnings.join('；'));
        else if(!issue)setNotice('装备推荐已更新 · 手动装备已保留');
      }catch(e){if(alive.current&&token===operation.current){
        const service=getController(),current=getStore(),inspection=kind==='normal'&&current.info===initialStore.info&&current.const===initialStore.const?W.inspect(service,current,next,settings):null;
        const option=kind==='normal'?W.mapOverview(area,target,phase,selectionSettings,current).options.find(o=>o.key===mapRoute):null;
        const issue=kind==='normal'?W.draftRouteIssue(inspection,option,inspection?.valid):null;
        if(activate)updateSlots(activateDraft(next));
        if(issue){observed.current=current;setReport(inspection);setError('');}
        else setError('自动配装未完成：'+e.message);
      }}
      finally{
        progressActive=false;
        clearInterval(progressTimer);
        if(alive.current&&token===operation.current){
          if(completed){publishCalculation(progress.complete(),progress);await new Promise(resolve=>setTimeout(resolve,120));}
          if(alive.current&&token===operation.current){setWorking(false);setActivity('');}
        }
      }
    });
    if(!paused&&resumePending.current&&view.current&&view.current.value.contextKey!==conditionKey)resumePending.current=false;
    // Picker typing, map-node focus and disclosure changes do not alter the
    // fleet or route. Keep the expensive fleet/map derivation across those
    // renders; revision and resume still invalidate mutable game snapshots.
    const missionMasterKey=kind==='expedition'?JSON.stringify(store.const?.$missions?.[missionId]||null):null;
    const data=retain(view,paused||resumePending.current,[kind,slots,fleet,catalog,area,target,phase,effectivePhase,previewUnlock,missionId,revision,missionMasterKey,
      filterKey,conditionKey,sauryUiEnabled,report,mapRoute,choices,batchRouteChoices,
      routeDrafts,routeCombatResults,combatDeferredPhase,working,prepared.current,landBaseEntry,includeLandBase,combatRevision],()=>{
      const rows=V.fleetRows(store,W.scheme(slots,fleet));
      const rowById=new Map(rows.map(s=>[s.id,s]));
      const expeditionStatus=kind==='expedition'?E.fleetStatus(store,slots):null;
      const mission=catalog.find(m=>Number(m.missionId)===missionId),map=catalog.find(m=>m.area===area);
      const expedition=withSupportGoal(report.expedition,goal),rate=(expedition?.eligible||E.supplyOnly(expedition))&&Number.isFinite(expedition.greatSuccess?.estimatedPercent)?Math.min(100,Math.max(0,expedition.greatSuccess.estimatedPercent)):null;
      const supportForecast=expedition?.support&&report.scheme?forecastSupport(store,report.scheme,goal,expedition.support):null;
      let income=null;try{if(kind==='expedition'&&rows.length)income=W.income(store,slots,missionId);}catch(_){}
      const dirty=report.settingsKey!==JSON.stringify(settings)||JSON.stringify(report.scheme)!==JSON.stringify(W.scheme(slots,fleet));
      const overview=kind==='normal'?W.mapOverview(area,target,phase,selectionSettings,store):null;
      const retained=appliedForecast.current;
      if(retained&&(retained.report!==report||retained.routeKey!==mapRoute||retained.context!==conditionKey||
        retained.token!==operation.current||dirty||working||retained.sortie!==sortieRevision(store)))appliedForecast.current=null;
      const refresh=forecastRefresh.current?.report===report&&forecastRefresh.current.key===mapRoute&&
        forecastRefresh.current.context===conditionKey?forecastRefresh.current:null;
      const routeOptions=kind==='normal'?overview.options.map(o=>{
        const draft=routeDrafts[o.key];
        const result=batchRouteChoices[o.key]||choices.find(c=>c.key===o.key);
        // A quest can also be changed by navigation or a reward claim. Neither
        // a previous winner nor its adaptive exits belong to the new objective.
        const changedObjective=result?.questContext&&result.questContext!==conditionKey;
        const draftSnapshot=draft&&routeDraftCombatSnapshots.current.get(draft);
        const draftValid=draft?.usable&&draft.revision===revision&&draft.fleet===fleet&&draftMatches(store,draft,draftSnapshot)&&
          (o.key!==mapRoute||Array.isArray(draft.slots)&&JSON.stringify(W.scheme(draft.slots,fleet))===JSON.stringify(W.scheme(slots,fleet)));
        // Selecting a saved draft restores its own hulls, gear and dispatch,
        // never the objective score of a different recommended fleet.
        const selected=o.key===mapRoute,candidate=result?.row;
        const actual=selected?report.scheme:Array.isArray(draft?.slots)?W.scheme(draft.slots,fleet):null;
        const differentDraft=candidate&&actual&&(!selected&&(!draft.prepared||draft.fleet!==fleet)||
          JSON.stringify(actual)!==JSON.stringify(candidate.scheme)||candidate.questPlan?.proposal&&
          JSON.stringify((selected?landBaseEntry:draft.landBaseEntry)?.bases||[])!==JSON.stringify(candidate.questPlan.proposal.bases||[]));
        const saved=selected&&(appliedForecast.current?.policy||refresh?.policy)||(changedObjective||differentDraft?null:result);
        const option={...saved,...o,...(saved?.adaptivePlan?{nodes:saved.nodes}:{}),
          ...(!changedObjective&&result?.tpReference?{tpReference:result.tpReference}:{}),
          combat:draftValid&&draft.combat?draft.combat:changedObjective||differentDraft?null:routeCombatResults[o.key],
          ...(draft?.usable&&o.key!==mapRoute&&draft.revision===revision&&draft.fleet===fleet?{status:'available'}:{}),displayPaths:undefined,displayPathLabel:undefined,
          ...(rows.length&&saved?.displayPaths?{name:saved.name||o.name,presetName:o.name,label:saved.label,pathLabel:saved.pathLabel,displayPaths:saved.displayPaths,displayPathLabel:saved.displayPathLabel||saved.pathLabel}:{})};
        return o.key===mapRoute&&!dirty&&report.valid&&report.route?.area===area?
          routePlans.fleetPathOption(report.route,option):option;
      }):[];
      const selectedRoute=routeOptions.find(o=>o.key===mapRoute);
      const preview=previewUnlock?W.mapOverview(area,previewUnlock,'gimmick',selectionSettings,store):overview;
      const mapProfile=preview?W.selectedMapProfile({...preview,options:routeOptions},mapRoute,dirty?null:report.profile,!dirty&&report.valid?report.route:null,rows.length>0,store):null;
      const preselecting=kind==='normal'&&!prepared.current&&slots.some(Boolean);
      const speedReading=kind==='expedition'?null:fleetSpeed(store,preselecting?[]:slots);
      const mechanisms=kind==='expedition'?withSpeedBadges(store,slots,E.shipBadges(expeditionStatus)):
        E.withMoraleBadges(store,slots,fleetMechanisms(store,slots,preselecting?fleetSpeed(store,slots):speedReading,mapProfile,{includeUnmatchedGround:true,includeSaury:sauryUiEnabled&&!!sauryRegistry.nodes[area]?.length}));
      const referenceThreat=mapProfile&&mapRoute?W.displayThreat(mapProfile,null):null;
      const targetNodes=mapRoute?mapProfile?.targetNodes||[]:[],targetNode=targetNodes.length===1?mapProfile.mapPreview?.nodes.find(n=>n.id===targetNodes[0]):null;
      // An absent or unknown target is not evidence of a non-combat endpoint.
      // 1-6 and similar transport/end points show two enroute threats instead.
      const targetNonCombat=targetNodes.length>0&&targetNodes.every(id=>{
        const node=mapProfile?.mapPreview?.nodes.find(n=>n.id===id);
        return node&&['start','noBattle','item','resources','transport','activeBranch','airRecon','whirlpool'].includes(node.kind);
      });
      const referenceTargetThreat=targetNode?W.displayThreat(mapProfile,targetNode.id):null;
      const verifiedPaths=kind==='normal'&&!dirty&&report.valid&&report.route?.area===area&&selectedRoute?
        routePlans.displayFleetPaths(report.route,selectedRoute):[];
      const routeBases=kind==='normal'?landBaseRecommendation.planSortieModes(store,area,
        airbaseEditor.constrainAutoTargets(landBases,verifiedPaths)):landBases;
      const currentDraft=routeDrafts[mapRoute],currentDraftSnapshot=currentDraft&&routeDraftCombatSnapshots.current.get(currentDraft);
      const preparedCandidate=kind==='normal'&&mapRoute?preparedRoute(mapRoute,store):null;
      const reusableCombat=preparedCandidate&&preparedCandidate.report===report&&!dirty&&!preselecting&&!working&&
        preparedCandidate.combat?.reasonCode!=='timeBudgetExceeded'&&
        JSON.stringify(preparedCandidate.landBaseProposal?.bases||[])===JSON.stringify(routeBases||[])?preparedCandidate.combat:null;
      const combatKey=JSON.stringify([selectedRoute?.key,selectedRoute?.phase,selectedRoute?.bossSupport,selectedRoute?.routeSupport,
        selectedRoute?routePlans.optionPaths(selectedRoute):null,verifiedPaths,routeBases]);
      const combatInputKey=kind==='normal'?normalForecastKey(store,slots,{area,fleet,phase:effectivePhase,landBases:routeBases}):null;
      const currentDraftCombat=currentDraft?.usable&&currentDraft.revision===revision&&currentDraft.fleet===fleet&&
        currentDraftSnapshot?.inputKey===combatInputKey&&currentDraftSnapshot?.combatKey===combatKey?currentDraft.combat:null;
      if(appliedForecast.current?.combatKey!==combatKey)appliedForecast.current=null;
      if(appliedForecast.current&&appliedForecast.current.inputKey!==combatInputKey)retireForecast(report);
      const applied=appliedForecast.current;
      const asyncAvailable=typeof getController()?.assessWorkbenchCombat==='function';
      // Unresolved dispatch screening is not a display forecast. A changed
      // displayed fleet waits for explicit recalculation, even during a sortie.
      const expired=expiredReport.current===report;
      const preparedFinal=applied?.combat||(!refresh?.requested&&((reusableCombat?.samples<FINAL?null:reusableCombat)||
        (!dirty&&!preselecting&&!working&&report.valid&&currentDraftCombat)));
      if(preparedFinal&&!applied?.combat&&asyncAvailable)asyncCombat.current={report,key:combatKey,value:preparedFinal};
      const asyncValue=!dirty&&!preselecting&&!working&&asyncCombat.current?.report===report&&
        asyncCombat.current?.key===combatKey?asyncCombat.current.value:null;
      // A recreated inspection is still the same battle when its relevant
      // content is unchanged. Reuse the service's completed result before
      // showing a pending state or starting another background worker.
      const cachedCombat=kind==='normal'&&selectedRoute&&!refresh?.requested&&!expired&&!dirty&&!preselecting&&!working&&report.valid&&!preparedFinal&&!asyncValue?
        getController()?.getCachedWorkbenchCombat?.({store,report,option:selectedRoute,landBases:routeBases}):null;
      const requestCombat=kind==='normal'&&asyncAvailable&&!expired&&!paused&&!working&&!dirty&&!preselecting&&report.valid&&
        selectedRoute&&(!combatDeferredPhase||combatDeferredPhase!==effectivePhase)&&!preparedFinal&&!asyncValue&&!cachedCombat;
      const combat=expired?{status:'awaitingCompletion'}:kind==='normal'&&(!combatDeferredPhase||combatDeferredPhase!==effectivePhase)?
        preparedFinal||cachedCombat||asyncValue||(requestCombat?{status:'pending',reasons:['正在核对当前编成与路线']}:
          assessCombat({store,report,option:selectedRoute,dirty:dirty||preselecting||working,landBases:routeBases,...finalForecast})):
        currentDraftCombat||{status:'awaitingCompletion'};
      if(selectedRoute&&!dirty&&!preselecting&&!working)selectedRoute.combat=combat;
      const fallbackThreat=item=>item&&rows.length?{...item,referenceStatus:item.status,status:'partial',warnings:['尚未按当前舰队核对']} : item;
      const threat=combat?.threats?.enroute||fallbackThreat(referenceThreat),
        targetThreat=targetNode?.boss?W.displayBossFlagship(mapProfile,targetNode.id):combat?.threats?.target||fallbackThreat(referenceTargetThreat);
      const routeReady=!dirty&&report.valid&&report.route?.area===area&&rows.length>0;
      const routeIssue=W.draftRouteIssue(report,selectedRoute,routeReady);
      const baseArrival=W.routeArrival(report,selectedRoute,routeReady,target);
      const arrival=routeIssue?{...baseArrival,value:routeIssue.value,usable:false,probabilityText:null,tone:'bad',unreachable:routeIssue.unreachable,note:'',noteLines:[],warnings:routeIssue.warnings}:baseArrival;
      const requirementGroups=new Map();
      const guidancePaths=!dirty&&report.valid&&selectedRoute?.displayPaths?.length?selectedRoute.displayPaths:
        routePlans.optionPaths(selectedRoute);
      for(const path of guidancePaths){
        for(const point of routePlans.requirementDetails(area,path,effectivePhase,!dirty&&report.valid?report.route:null,{structured:true})){
          const previous=requirementGroups.get(point.from);
          if(previous){if(!previous.exits.includes(point.to))previous.exits.push(point.to);}
          else requirementGroups.set(point.from,{...point,exits:[point.to]});
        }
      }
      const recon=airRecon.routeReading(area,guidancePaths,store,routeReady&&!routeIssue?report.scheme:null);
      const nodeOrder=routePlans.orderedPathNodes(guidancePaths);
      const routeRequirements=[...requirementGroups.values()].sort((a,b)=>nodeOrder.indexOf(a.from)-nodeOrder.indexOf(b.from)).map(p=>({...p,to:p.exits.join(' / '),
        rules:p.rules.map(r=>({...r,offRoute:r.active&&p.exits.every(to=>!r.destinations.split('/').includes(to))}))}));
      const speedRequirement=W.routeSpeedSummary(routeRequirements,selectedRoute);
      const routeSearchFailed=['notFound','unconfirmed'].includes(selectedRoute?.status);
      const reasons=kind==='normal'&&(routeIssue||!routeSearchFailed)?arrival.warnings:[];
      const checks=(expedition?.checks||[]).filter(c=>!c.sat);
      // Fleet power belongs to the draft; thresholds belong to the selected map path.
      const summary=W.fleetSummary(dirty?{}:report,mapProfile||report.profile,kind==='normal'?
        (!dirty&&report.valid&&report.route?.area===area&&report.route.ships?.length?verifiedPaths:
          routePlans.optionPaths(selectedRoute)):undefined,
        kind==='normal'?{store,landBases:routeBases}:undefined);
      if(kind==='normal'){
        // Only the planned sortie reading is retained. Live readiness (e.g.
        // relocating aircraft), LoS, warnings and the plan come from inspection.
        if(applied?.air&&applied.includesBase&&summary.air.estimate?.status!=='estimated')summary.air=applied.air;
        else summary.air.tooltipContent=JSON.stringify(T.air(store,dirty?null:report.metrics?.airPower,summary.air));
        summary.los.tooltipContent=JSON.stringify(T.los(dirty?null:report.metrics?.lineOfSight,summary.los));
      }
      const plannedBases=W.landBasesForApplication(routeBases,airbaseEditor.observedDraft(store,area));
      const changeSummary=rows.length&&!dirty&&report.valid?W.changeSummary(store,slots,fleet,includeLandBase&&plannedBases.length?{landBase:{bases:plannedBases}}:undefined):'';
      return {report,slots,contextKey:conditionKey,effectivePhase,changeSummary,rows,rowById,expeditionStatus,expeditionInput:kind==='expedition'?report.expeditionInput:null,mission,map,expedition,supportForecast,rate,income,dirty,overview,mapProfile,speedReading,speedRequirement,mechanisms,combat,combatKey,combatInputKey,requestCombat,
        refreshingCombat:!!(requestCombat&&refresh?.requested),currentDraftCombat,threat,targetThreat,targetNonCombat,routeOptions,selectedRoute,verifiedPaths,routeBases,arrival,routeIssue,routeRequirements,recon,routeSearchFailed,reasons,checks,summary};
    },{revalidateOnResume:busy});
    const {changeSummary,mission,map,dirty,overview,mapProfile,speedReading,speedRequirement,combat:assessedCombat,currentDraftCombat,threat,targetThreat,targetNonCombat,routeOptions,selectedRoute,verifiedPaths,routeBases,arrival,routeIssue,routeRequirements,recon,routeSearchFailed,reasons,checks,summary}=data||{dirty:false,routeOptions:[]};
    if(kind==='normal'&&!paused&&data){
      const previous=returnPresentation.current;
      if(!previous||previous.dataRows!==data.rows) returnPresentation.current={dataRows:data.rows,refresh:returnRefresh,rows:data.rows,rowById:data.rowById,mechanisms:data.mechanisms,inputKey:data.combatInputKey,stale:false};
      else if(previous.refresh!==returnRefresh||resuming&&!inSortie(store)){
        const inputKey=normalForecastKey(store,slots,{area,fleet,phase:effectivePhase,landBases:routeBases});
        if(!resumePending.current&&inputKey!==data.combatInputKey&&data.selectedRoute)retireForecast(data.report);
        if(previous.refresh!==returnRefresh||previous.inputKey!==inputKey){
          const refreshed=V.fleetRows(store,W.scheme(slots,fleet));
          returnPresentation.current={dataRows:data.rows,refresh:returnRefresh,rows:refreshed,
            rowById:new Map(refreshed.map(row=>[row.id,row])),mechanisms:E.withMoraleBadges(store,slots,fleetMechanisms(store,slots,fleetSpeed(store,slots),data.mapProfile,{includeUnmatchedGround:true,includeSaury:sauryUiEnabled&&!!sauryRegistry.nodes[area]?.length})),
            inputKey,stale:inputKey!==data.combatInputKey};
        }
      }
    }
    // During execution poi may mutate the observed ship objects in place.
    // Keep the last inspected values visible until the resume inspection has
    // replaced them; the apply button is already locked by busy/resumePending.
    const expeditionStale=kind==='expedition'&&!busy&&!resumePending.current&&data?.expeditionInput!==expeditionWatchKey;
    // Availability can change without changing the calculation. Keep its
    // reading during revalidation, while expeditionStale still blocks apply.
    const hideEstimate=expeditionStale&&data?.report?.expeditionResultKey!==estimateKey;
    const expedition=hideEstimate?null:data?.expedition,rate=hideEstimate?null:data?.rate,income=hideEstimate?null:data?.income;
    if(kind==='expedition'&&!paused&&data){
      const previous=expeditionPresentation.current,displayKey=expeditionDraftKey(store,slots);
      if(!previous||previous.data!==data)expeditionPresentation.current={data,revision:pickerRevision,displayKey,rows:data.rows,rowById:data.rowById,mechanisms:data.mechanisms,status:data.expeditionStatus};
      else if(previous.revision!==pickerRevision||previous.displayKey!==displayKey){
        const rows=V.fleetRows(store,W.scheme(slots,fleet)),status=E.fleetStatus(store,slots);
        expeditionPresentation.current={data,revision:pickerRevision,displayKey,rows,rowById:new Map(rows.map(row=>[row.id,row])),mechanisms:withSpeedBadges(store,slots,E.shipBadges(status)),status};
      }
    }
    const expeditionStatus=kind==='expedition'?expeditionPresentation.current?.status:data?.expeditionStatus;
    const presentation=kind==='normal'?returnPresentation.current:kind==='expedition'?expeditionPresentation.current:null;
    const rows=presentation?.rows||data?.rows||[],rowById=presentation?.rowById||data?.rowById||new Map(),mechanisms=presentation?.mechanisms||data?.mechanisms;
    const combat=presentation?.stale&&selectedRoute&&report.valid?{status:'awaitingCompletion'}:assessedCombat;
    React.useEffect(()=>{
      if(!data?.requestCombat||paused||resumePending.current)return;
      let active=true;
      const watchOptions={area,fleet,missionId,landBases:routeBases};
      const sourceKey=normalDraftWatchKey(store,slots,watchOptions),baseKey=airbaseView.signature(store,area);
      const isCurrent=()=>{
        if(!active)return false;
        const current=getStore();
        return current.const===store.const&&normalDraftWatchKey(current,slots,watchOptions)===sourceKey&&
          airbaseView.signature(current,area)===baseKey;
      };
      const publish=value=>{
        if(!active)return;
        asyncCombat.current={report,key:data.combatKey,value:isCurrent()?value:{status:'awaitingCompletion'}};
        setCombatRevision(x=>x+1);
      };
      // Coalesce short bursts; a superseded queued job is skipped before it starts.
      const cancel=deferUiWork(getController,350,async()=>{
        if(!isCurrent()){publish({status:'awaitingCompletion'});return;}
        const service=getController();
        const refresh=forecastRefresh.current;
        const bypassCache=refresh?.requested&&refresh.report===report&&refresh.key===mapRoute&&refresh.context===conditionKey;
        try{publish(await service.assessWorkbenchCombat({store,report,option:selectedRoute,landBases:routeBases,...finalForecast,bypassCache},isCurrent));}
        catch(_){publish({status:'unknown',reasons:['战力资料暂无法计算']});}
      });
      return()=>{active=false;cancel?.();};
    },[paused,report,data?.requestCombat,data?.combatKey]);
    // Observe only the committed selection, including cache hits. A worker's
    // other candidates, hidden renders and maintenance previews never publish.
    const recommended=!!selectedRoute?.row?.scheme;
    React.useEffect(()=>{
      if(kind==='normal'&&!historyEnabled&&presentation?.predictionRemembered)presentation.predictionRemembered=false;
      if(paused||resumePending.current||kind!=='normal')return;
      if(mapRoute&&!routeOptions.some(o=>o.key===mapRoute))displayRoute('');
      if(!historyEnabled)return;
      try{
        const service=getController();
        if(!service?.rememberBattlePrediction||isUpdatePaused(service))return;
        const current=getStore();
        if(inSortie(current))return;
        if(!selectedRoute||!report.valid||report.planningOnly||dirty||working||!prepared.current||
          data?.report!==report||data.requestCombat||expiredReport.current===report||combat?.status!=='estimated'||
          !finalReading(combat)||draftContext!==null&&draftContext!==conditionKey||
          seenSortieReturn.current!==sortieRevision(current)||
          data.combatInputKey!==normalForecastKey(current,slots,{area,fleet,phase:effectivePhase,landBases:routeBases})){
          service.invalidateBattlePrediction?.(fleet);return;
        }
        if(!presentation||presentation.predictionRemembered)return;
        const receipt=appliedForecast.current,applied=receipt?.report===report&&receipt.success===true;
        presentation.predictionRemembered=service.rememberBattlePrediction({store:current,report,option:selectedRoute,combat,landBases:routeBases,
          questCodes:selectedQuests,applied,recommended:applied?receipt.recommended:recommended,
          ...(applied?{appliedScheme:receipt.scheme,aircraft:receipt.aircraft}:{})})===true;
      }catch(_){/* Read-only observation must not interrupt selection or application. */}
    },[historyEnabled,paused,kind,area,target,phase,mapRoute,store.info?.maps,data,combat,conditionKey,draftContext,fleet,supplyRevision,pickerRevision]);
    const preselecting=kind==='normal'&&!prepared.current&&slots.some(Boolean);
    const calculating=working||(!hidden&&!preselecting&&dirty&&rows.length>0);
    const resultsPending=!busy&&(working&&['complete','route','equipment'].includes(activity)||!preselecting&&dirty&&rows.length>0);
    useResultMotion(questFocusRef,{kind,hidden,pending:resultsPending,route:mapRoute,revision:combatRevision});
    const sharedVeil=React.useRef(null);
    (React.useLayoutEffect||React.useEffect)(()=>{
      const root=questFocusRef.current,veil=sharedVeil.current;
      if(!resultsPending||!root||!veil)return;
      const region=root.querySelector(`[data-result-region="${kind==='normal'?'route':'expedition'}"]`),tasks=root.querySelector(':scope > .paa-quest-section');
      const outcome=kind==='expedition'?root.querySelector('.paa-exp-outcome'):null;
      const update=()=>{
        const parent=veil.offsetParent||root,frame=parent.getBoundingClientRect(),end=tasks?.getBoundingClientRect();
        const start=outcome?.getClientRects().length?outcome.getBoundingClientRect():region?.getClientRects().length?region.getBoundingClientRect():end;
        if(!start||!end)return;
        const left=Math.min(start.left,end.left),right=Math.max(start.right,end.right);
        Object.assign(veil.style,{top:`${start.top-frame.top-parent.clientTop}px`,left:`${left-frame.left-parent.clientLeft}px`,
          width:`${right-left}px`,height:`${Math.max(0,end.bottom-start.top)}px`});
      };
      update();const win=root.ownerDocument?.defaultView,observer=win?.ResizeObserver?new win.ResizeObserver(update):null;
      observer?.observe(root);if(region)observer?.observe(region);if(tasks)observer?.observe(tasks);if(outcome)observer?.observe(outcome);
      win?.addEventListener('resize',update);
      return()=>{observer?.disconnect();win?.removeEventListener('resize',update);};
    },[resultsPending,kind,questFocusOpen,hidden]);
    // Keep the previous result's geometry under a veil, marked as stale.
    // Its DOM remains mounted (including expanded details and scroll position).
    const stableResult=(key,...children)=>{
      if(!resultsPending||!resultViews.current.has(key))resultViews.current.set(key,children);
      return h('div',{className:'paa-wb-calculation-region','data-result-region':key,'aria-busy':!!resultsPending},
        h('div',{className:'paa-wb-calculation-content','aria-hidden':resultsPending&&key!=='expedition'||undefined,inert:resultsPending?'':undefined},
          ...resultViews.current.get(key)),
        null);
    };
    const hasRouteDetails=!!(routeRequirements?.length||recon);
    const routeComposition=mapLocalization.routeComposition(selectedRoute);
    const toggleRouteRules=()=>{
      if(!routeRulesOpen)setCombatDetailsOpen(false);
      setRouteRulesOpen(!routeRulesOpen);
    };
    const toggleCombatDetails=()=>{
      if(!combatDetailsOpen)setRouteRulesOpen(false);
      setCombatDetailsOpen(!combatDetailsOpen);
    };
    const supplyView=React.useRef(null);
    const normalSupply=retain(supplyView,paused||resumePending.current,[kind,slots,supplyRevision],
      ()=>kind==='normal'?draftSupply(store,slots):null);
    const showEnemyAir=kind==='normal'&&mapExpanded&&!!nodeId;
    const enemyEquipmentIndex=retain(mapAirSnapshot,paused,[showEnemyAir,store.const?.$equips,mapAirRevision],
      ()=>showEnemyAir?enemyAir.equipmentIndex(store):null);
    const airbase=retain(airbaseSnapshot,paused||resumePending.current,
      [kind,area,paused?'':airbaseView.signature(store,area),landBaseEntry,selectedRoute,mapProfile,routeBases,slots,dirty,report,locale],()=>{
        if(kind!=='normal')return null;
        const view=airbaseView.model(store,area,routeBases);
        return view?{view}:null;
      });
    React.useEffect(()=>{onActivity?.(previous=>previous[kind]===calculating?previous:{...previous,[kind]:calculating});},[calculating,kind,onActivity]);
    React.useEffect(()=>()=>onActivity?.(previous=>previous[kind]?{...previous,[kind]:false}:previous),[kind,onActivity]);
    React.useEffect(()=>{
      const pending=pendingRouteTarget.current;
      if(!pending||disabled||hidden||pending.area!==area||pending.target!==target||!routeOptions.some(option=>option.key===pending.key))return;
      pendingRouteTarget.current=null;pendingRouteApply.current?.(pending.key,pending.prepared);
    },[kind,area,target,disabled,hidden,routeOptions]);
    React.useEffect(()=>{setAirstrikePreview(null);},[area,mapRoute,mapExpanded,hidden,disabled,resultsPending,questFocusOpen,routeRulesOpen,combatDetailsOpen]);
    if(hidden)return hiddenPage(h,page.current,{className:'paa-workbench','data-kind':kind,hidden});
    if(!data)return h('div',{className:'paa-workbench','data-kind':kind},operationFeedback,
      busy?h('button',{type:'button',ref:stopButtonRef,disabled:stopping,onClick:event=>{if(!stopping)onStop?.(event);}},t(stopping?'正在停止…':'停止操作')):null);
    const mapAirbases=airbase?.view.bases||[];
    const previewBlocked=disabled||resultsPending||(!mapExpanded&&(questFocusOpen||routeRulesOpen||combatDetailsOpen));
    const strike=!previewBlocked&&airstrikePreview?.area===area&&airstrikePreview.route===mapRoute&&airstrikePreview.expanded===mapExpanded?airstrikePreview:null;
    const baseStrips=airbase&&airbaseView.strips(h,EquipmentIcon,airbase.view,{disabled:previewBlocked,selected:strike?.id,
      onPreview:id=>setAirstrikePreview(previous=>previous?.id===id&&previous.area===area&&previous.route===mapRoute&&previous.expanded===mapExpanded?
        previous:{id,area,route:mapRoute,expanded:mapExpanded}),
      onPreviewEnd:id=>setAirstrikePreview(previous=>previous?.id===id?null:previous)});
    const showLandBaseOption=kind==='normal'&&(mapAirbases.length>0||!!landBaseEntry?.bases?.length);
    const applyLandBase=showLandBaseOption&&includeLandBase&&W.landBasesForApplication(routeBases,airbaseEditor.observedDraft(store,area)).length>0;
    const selectMapNode=id=>{setNodeId(id);setMapFormationIndex(0);};
    const targetFleet=store.info?.fleets?.[fleet-1],targetUnavailable=!targetFleet||!Array.isArray(targetFleet.api_mission)||Number(targetFleet.api_mission[0])!==0;
    const applyDisabled=disabled||resumePending.current||targetUnavailable||expeditionStale||!report.valid||report.planningOnly||dirty||!rows.length;
    const canAutoSupply=automaticOperations&&!applyDisabled&&!busy&&getController()?.getExperimentalSettings?.()?.recognitionMode==='controls';
    const applyWarning=!busy&&!dirty&&rows.length?W.applicationWarning(kind,kind==='expedition'?{...report,expedition}:report,selectedRoute,target,{canAutoSupply}):null;
    const conditionsChanged=rows.length>0&&draftContext!==null&&draftContext!==conditionKey;
    const normalSupplyHint=kind==='normal'&&rows.length&&normalSupply?.state==='unknown'?'配装后补给需求待确认':
      kind==='normal'&&canAutoSupply&&normalSupply?.state==='low'?'点击应用将尝试自动补给；完成后请核对舰队状态':null;
    const activityText=activity==='equipment'?'正在更新装备推荐…':activity==='route'?'正在同步路线与编成…':'正在补全…';
    const applyHint=busy?'正在应用编成':working?activityText:targetUnavailable?'目标舰队正在远征或状态未同步，请选择可用舰队':expeditionStale?'舰娘资料已变化，请重新补全或调整编成。':!rows.length||preselecting?'可先选入任务舰娘，也可直接补全':dirty?'正在核对编成…':report.planningOnly?'导入舰队当前仅供参考，暂不可应用':!report.valid?(report.error||'编成需要调整'):conditionsChanged?'条件已变更 · 当前编成已保留，请点击一键补全':E.supplyOnly(expedition)?canAutoSupply?'点击应用将尝试自动补给；完成后请核对出航条件':'补给尚未完成，请核对出航条件':checks.length?'远征条件未满足 · 可调整后再应用':notice||changeSummary+(reasons.length?' · 请留意路线条件':'');
    const portrait=(row,lazy=false,props=null)=>shipPortrait(h,row,{tag:props?'button':'div',lazy,
      props:props?{type:'button',className:'paa-wb-portrait paa-fleet-portrait-toggle',...props}:{className:'paa-wb-portrait'}});
    const shipCard=(s,i)=>{
      const remove=()=>{
        const next=pad(slots.filter((x,j)=>x&&j!==i));invalidateRouteChoices();commit(next);
        if(kind==='expedition'&&!next.some(Boolean))setExpeditionCompleted(false);
        if(kind==='normal'){
          if(!next.some(Boolean)){
            if(selectedRoute?.fallback&&mapRoute===autoRouteKey)displayRoute('');
            prepared.current=false;return;
          }
          if(prepared.current||mapRoute&&!selectedRoute?.fallback)return refreshEquipment(next,{activate:!prepared.current});
        }else if(kind==='expedition'&&next.some(Boolean))return refreshEquipment(next);
      };
      if(!s)return h('button',{key:'empty-'+i,type:'button',className:'paa-wb-empty','data-fleet-slot':i,'data-empty':'true',disabled:disabled,onClick:()=>open(i)},h('span',null,'＋'),t('第 {position} 位 · 选择舰娘',{position:i+1}));
      if(!store.info.ships[s.id])return h('article',{key:s.id,className:'paa-wb-ship'},h('p',{className:'paa-error'},t('舰娘数据已变化，请重新选择')),h('button',{type:'button',disabled,onClick:()=>open(i)},t('重新选择')));
      const row=rowById.get(s.id),master=ownedShipMaster(store,store.info.ships[s.id]);
      const gearSlot=k=>{
        const item=V.withAirPower(row.gearIcons.find(x=>x.slot===k),dirty?null:report.metrics?.airPower,s.id);
        const equipment=store.const.$equips[store.info.equips[item?.id]?.api_slotitem_id];
        const planes=aircraftCapacity(master,equipment,k);
        const tooltip=V.equipmentTooltipProps(item,s.keep[k]?[t('一键补全时保留')]:[]);
        return h('button',{key:k,type:'button',disabled:disabled||preselecting,className:'paa-wb-gear'+(s.keep[k]?' kept':''),
          ...tooltip,'data-tooltip-focus-only':true,'data-equipment-tooltip-group':item?true:undefined,onClick:()=>open(i,k)},
          h('span',{className:'paa-wb-slot-label'},k==='ex'?t('增'):Number(k)+1),item?h(EquipmentIcon,{item}):h('span',{className:'paa-wb-gear-empty'},'＋'),
          proficiency.slotName(h,item,t('空槽'),{className:'paa-wb-gear-name',...(item?tooltip:{})}),
          planes!==undefined?h('span',{className:'paa-wb-aircraft-count','data-planes':planes??'unknown','aria-label':planes===null?t('满载数量未知'):t('满载 {count} 架',{count:planes})},t('{count} 架',{count:planes??'—'})):null,
          s.keep[k]?h('span',{className:'paa-wb-kept'},t('定')):null);
      };
      const detailsId=`paa-workbench-stats-${kind}-${s.id}`;
      return h('article',{key:s.id,className:'paa-wb-ship','data-preselected':kind==='normal'&&!!s.preselected||undefined,'data-fleet-slot':i,'data-ship-id':s.id},
        kind==='normal'&&s.preselected?h('span',{className:'paa-wb-preselected'},t('预选')):null,
        h('div',{className:'paa-fleet-ship-heading'},h('div',{className:'paa-wb-ship-head'},portrait({...row,sparkled:shipPortrait.hasSparkle(mechanisms.get(s.id))},false,{disabled,'aria-expanded':!!attributeDetails[s.id],
          'aria-controls':detailsId,'aria-label':t('{name}：属性',{name:row.name}),'data-tooltip':attributeDetails[s.id]?undefined:t('查看属性'),onClick:event=>shipDetailsView.toggle(setAttributeDetails,s.id,event)}),h('div',{className:'paa-wb-identity'},h('strong',null,row.name),h('small',null,`${i===0?t('旗舰'):t('第 {position} 位',{position:i+1})} · ${W.TYPES[master.api_stype]?t(W.TYPES[master.api_stype]):row.type} · Lv.${row.level}`)),
          h('div',{className:'paa-wb-ship-actions'},
            h('button',{type:'button',className:'paa-wb-replace',disabled:disabled,onClick:()=>open(i),'data-tooltip':t('替换舰娘')},t('换船')),
            h('button',{type:'button',className:'paa-wb-remove',disabled:disabled,onClick:remove,'data-tooltip':t('从当前编成移除')},t('移除')))),
          collapse(h,{open:attributeDetails[s.id],id:detailsId},h('dl',{className:'paa-fleet-ship-stats','aria-label':t('草稿配装属性')},...shipDetailsView.displayStats(attributeCache.current,store,s,attributeDetails[s.id]).map(stat=>h('div',{key:stat.label},h('dt',null,statIcon.react(React,stat.label),t(stat.label)),shipDetailsView.value(h,stat,t)))))),
        h(BadgeRow,{className:'paa-wb-mechanisms',label:t(kind==='expedition'?'当前远征状态':'当前配装机制')},...mechanismBadges(selectBadges(kind,mechanisms.get(s.id)))),
        h('div',{className:'paa-wb-gears'},...s.slots.map((_,k)=>gearSlot(k)),store.info.ships[s.id].api_slot_ex!==0?gearSlot('ex'):unopenedExpansionSlot(h,t)),
        h(ExecutionCard,{running:!!(busy&&!hidden&&executionPlan?.fleet===fleet&&executionPlan.targets?.[i]===s.id),stopping,fleet,index:i,ship:s.id}));
    };
    // A committed recommendation can change card heights before the 100%
    // overlay is removed. Keep the first pending view mounted until the whole
    // result is ready, including a manually selected ship already displayed
    // at the start of an equipment-only calculation.
    if(!resultsPending)pendingShipView.current=null;
    else if(working&&['complete','route','equipment'].includes(activity)&&!pendingShipView.current)pendingShipView.current=slots.map(shipCard);
    const shipCards=pendingShipView.current||slots.map(shipCard);
    const equipmentView=equipmentCache&&!paused&&!resumePending.current?
      equipmentCache.get(getStore(),slots,search,{kind,fleet,filters:selectionSettings,reserved:landBaseItems}):null;
    const popupRows=popup&&popup.slot===undefined&&!paused&&!resumePending.current?(()=>{
      const selection={kind,filters:selectionSettings,fleet},prepared=pickerCache.current.get(store,selection);
      const key=JSON.stringify([slots.map(slot=>slot?.id||null),popup.index,search,shipType,shipLock,shipSort]);
      if(pickerRowsCache.current?.prepared===prepared&&pickerRowsCache.current.key===key)return pickerRowsCache.current.rows;
      const rows=W.replacementCandidates(store,slots,popup.index,search,'all',selection,prepared,{sortFirstFleet:false})
        .filter(row=>matchesType(row,shipType)&&matchesLock(store,row.id,shipLock))
        .sort((a,b)=>compareShipRows(a,b,shipSort));
      pickerRowsCache.current={prepared,key,rows};return rows;
    })():[];
    const currentEquipment=popup?.slot!==undefined?(popup.slot==='ex'?slots[popup.index]?.ex:slots[popup.index]?.slots[popup.slot]):null;
    const replacementShip=popup?.slot===undefined&&slots[popup?.index]?store.info?.ships?.[slots[popup.index].id]:null;
    const replacementType=replacementShip&&store.const?.$ships?.[replacementShip.api_ship_id]?.api_stype;
    const replacementTypeLabel=W.TYPES[replacementType]||store.const?.$shipTypes?.[replacementType]?.api_name||'未知舰种';
    const pick=row=>{
      const next=slots.slice(),replacing=popup.slot===undefined&&!!slots[popup.index];
      if(popup.slot===undefined){next[popup.index]={...W.entry(store,row.id),pin:true,...kind==='normal'&&!prepared.current?{...(!slots[popup.index]?{preselected:true}:{}),preselectionComplete:false}:{}};setExcluded(ids=>ids.filter(id=>id!==row.id));}
      else{const s=next[popup.index],k=popup.slot;next[popup.index]={...s,slots:s.slots.slice(),keep:{...s.keep,[k]:true}};
        if(k==='ex')next[popup.index].ex=row.id;else next[popup.index].slots[k]=row.id;}
      invalidateRouteChoices();
      commit(next);setPopup(null);
      if(Number.isInteger(popup.slot))setError(W.manualSlotHint(store,next[popup.index]));
      if(kind==='normal'&&!mapRoute&&popup.slot===undefined&&routePlans.isMainTarget(area,target)){
        const adaptive=routeOptions.find(option=>option.fallback&&(option.phase||'')===effectivePhase);
        if(adaptive)displayRoute(adaptive.key,true);
      }
      if(replacing&&(kind!=='normal'||prepared.current||mapRoute&&!selectedRoute?.fallback))return refreshEquipment(next,{activate:kind==='normal'&&!prepared.current});
    };
    const pickerRouteOptions=kind==='normal'?routePickerModule.pickerOptions(area,target,routeOptions,selectionSettings,store).filter(option=>sauryUiEnabled||!option.saury):[];
    const changeRoute=(value,fromTargetChange=false)=>{
        if(disabled||pickerRouteOptions.some(option=>option.key===value&&(option.fallback||['notFound','unconfirmed'].includes(option.status))))return;
        const pickerOption=pickerRouteOptions.find(option=>option.key===value);
        if(value&&!pickerOption)return;
        const expired=expireRouteResults(getStore(),true);
        if(value&&value===mapRoute){setAutoRouteKey('');return;}
        const nextPhase=pickerOption?.phase||phaseForRoute(value);
        const changeTarget=pickerOption?.routeTarget&&pickerOption.routeTarget!==target;
        if(changeTarget&&nextPhase!=='gimmick'&&effectivePhase!=='gimmick'){
          // Save the old route before changing the target; then finish the
          // selection on the next render with the correct target settings.
          changeRoute('');
          pendingRouteTarget.current={area,target:pickerOption.routeTarget,key:value,prepared:prepared.current};
          operation.current++;routeCache.current=null;invalidateRouteCombat();setChoices([]);setReport({valid:false});
          setTarget(pickerOption.routeTarget);setPhase('');setCombatDeferredPhase('');setRoutePhaseAnchor('');return;
        }
        if(value&&nextPhase!==effectivePhase){
          if(changeTarget)setTarget(pickerOption.routeTarget);
          // A gauge is a fresh composition: don't carry a saved fleet, fixed
          // equipment, exclusions or predictions into the next stage.
          operation.current++;routeCache.current=null;routeRequests.current.clear();prepared.current=false;invalidateRouteCombat();resultViews.current.clear();
          commit(blank());setChoices([]);setRouteDrafts({});setExcluded([]);setPopup(null);setSearch('');setShipLock('locked');
          setWorking(false);setActivity('');setPhase('');setCombatDeferredPhase(nextPhase);setRoutePhaseAnchor(nextPhase);setPurpose('clear');
          displayRoute(value);setPathIndex(0);setNodeId(null);setRouteRulesOpen(false);return;
        }
        // Keep each route's manual composition and disclosures, including
        // preselection drafts that have not yet been calculated.
        if(mapRoute&&slots.some(Boolean)){
          const current=getStore(),currentInspection=!prepared.current?null:report.valid&&report.settingsKey===JSON.stringify(settings)&&
            JSON.stringify(report.scheme)===JSON.stringify(W.scheme(slots,fleet))?report:W.inspect(getController(),current,slots,settings);
          const currentArrival=currentInspection?.valid?W.routeArrival(currentInspection,selectedRoute,true,target):null;
          const usable=!!currentInspection?.valid&&!W.draftRouteIssue(currentInspection,selectedRoute,true)&&
            currentArrival.usable===true;
          const reading=combatDeferredPhase&&combatDeferredPhase===effectivePhase?currentDraftCombat:combat;
          const draftCombat=usable&&!expired&&currentInspection===report&&expiredReport.current!==report&&
            finalReading(reading)?reading:null;
          const saved={slots,excluded,prepared:prepared.current,draftContext,pathIndex,nodeId,routeRulesOpen,error,notice,usable,revision,fleet,combat:draftCombat,
            landBaseEntry:landBaseEntry?{...landBaseEntry,bases:routeBases}:null,
            choices:choices.filter(c=>['notFound','unconfirmed'].includes(c.status)).map(({key,phase,status,diagnostics,message})=>({key,phase,status,diagnostics,message}))};
          const cached=preparedRoute(mapRoute,current);
          routeDraftCombatSnapshots.current.set(saved,{info:current.info,master:current.const,
            ...(draftCombat?{inputKey:data.combatInputKey,combatKey:data.combatKey,bases:routeBases,phase:effectivePhase}:{}),
            ...(cached?.report===currentInspection?{report:currentInspection,fingerprint:cached.fingerprint}:{} )});
          setRouteDrafts(previous=>({...previous,[mapRoute]:saved}));
        }
        if(isFishingRoute(mapRoute)!==isFishingRoute(value)){
          // Stop deferred forecasts from the group the player just left.
          routeCombatGeneration.current++;routeCombatRelease.current?.();
          setRouteCombatResults(previous=>Object.fromEntries(Object.entries(previous).filter(([,result])=>result?.status!=='pending')));
        }
        if(!value){setRoutePhaseAnchor(effectivePhase);displayRoute('');setPathIndex(0);setNodeId(null);setNotice('');setError('');return;}
        setRoutePhaseAnchor(nextPhase);
        const saved=routeDrafts[value];
        if(saved){
          const constraints=rows=>JSON.stringify(normalHolds(rows));
          if(constraints(saved.slots)!==constraints(slots)||JSON.stringify(saved.excluded||[])!==JSON.stringify(excluded))invalidateRouteCombat();
          const current=getStore(),nextSettings={...settings,phase:phaseForRoute(value,current)};
          const snapshot=routeDraftCombatSnapshots.current.get(saved);
          const reusable=snapshot?.report&&snapshot.info===current.info&&snapshot.master===current.const&&
            snapshot.fingerprint===normalSnapshotKeys(current,area).full&&snapshot.report.settingsKey===JSON.stringify(nextSettings)&&
            saved.revision===revision&&saved.fleet===fleet;
          const inspection=saved.prepared?(reusable?snapshot.report:W.inspect(getController(),current,saved.slots,nextSettings)):{valid:false};
          operation.current++;observed.current=current;prepared.current=!!saved.prepared;
          if(Object.prototype.hasOwnProperty.call(saved,'landBaseEntry'))setLandBaseDrafts(previous=>{
            const next={...previous};if(saved.landBaseEntry)next[area]=saved.landBaseEntry;else delete next[area];return next;
          });
          updateSlots(saved.slots);setExcluded(saved.excluded||[]);setChoices(saved.choices||[]);setDraftContext(saved.draftContext);
          setReport(inspection);setPathIndex(saved.pathIndex||0);setNodeId(saved.nodeId||null);setRouteRulesOpen(!!saved.routeRulesOpen);
          displayRoute(value);setPopup(null);setNotice(saved.notice||'');setError(!saved.prepared||inspection.valid?(saved.error||''):inspection.error||'编成需要重新核对');return;
        }
        const current=getStore(),ready=prepared.current?preparedRoute(value,current):null;
        if(ready&&landBases?.length&&!ready.landBaseProposal)return complete(style,true,value);
        if(ready){
          operation.current++;observed.current=current;updateSlots(ready.slots);setReport(ready.report);
          setDraftContext(conditionKey);setPathIndex(0);setNodeId(null);setPopup(null);setNotice('');setError('');
          if(ready.landBaseProposal)setLandBaseDrafts(previous=>({...previous,[area]:{
            bases:ready.landBaseProposal.bases,warnings:ready.landBaseProposal.warnings||[]}}));
          displayRoute(value);return;
        }
        inspectSelection(value);displayRoute(value);setNodeId(null);
        if((!combatDeferredPhase||combatDeferredPhase!==phaseForRoute(value))&&prepared.current&&
          (fromTargetChange||draftContext===conditionKey||!slots.some(Boolean)))return complete(style,true,value);
      };
    pendingRouteApply.current=changeRoute;
    const normalRouteControl=kind==='normal'?h(RoutePicker,{options:pickerRouteOptions,value:mapRoute,area,disabled,hidden,
      currentPhase,onOpen:()=>expireRouteResults(getStore(),true),onChange:changeRoute}):null;
    const routeNeighbor=routePickerModule.routeNeighbor;
    const previousRoute=kind==='normal'?routeNeighbor(routeOptions,mapRoute,effectivePhase,-1):null;
    const nextRoute=kind==='normal'?routeNeighbor(routeOptions,mapRoute,effectivePhase,1):null;
    const contextControls=h('div',{className:'paa-wb-context-controls'},
        kind==='normal'?h(AreaPicker,{maps:catalog,mapMasters:store.const.$maps,value:area,onChange:changeArea,disabled,hidden}):
        h(React.Fragment,null,h(AreaPicker,{kind:'expedition',missions:catalog,missionMasters:store.const.$missions,missionProgress:store.expeditionProgress,fleets:store.info.fleets,useItems:store.const.$useitems,value:missionId,onChange:changeMission,disabled,hidden}),expeditionView.goal({value:goal,onChange:changeGoal,support:!!supportTarget(missionId),disabled})),normalRouteControl);
    const fleetTargetControl=h(FleetTargetPicker,{value:fleet,disabled,hidden,onChange:value=>{setFleet(value);setReport({valid:false});},options:[1,2,3,4].filter(n=>kind!=='expedition'||n>1).map(n=>{const f=store.info?.fleets?.[n-1],unavailable=!f||!Array.isArray(f.api_mission),away=f&&!unavailable&&Number(f.api_mission[0])!==0;return {value:n,label:t('第 {fleet} 舰队{status}',{fleet:n,status:unavailable?t('（未同步）'):away?t('（远征中）'):''}),disabled:unavailable||kind!=='expedition'&&away};})});
    const commandControls=h('div',{className:'paa-wb-command-area','data-running':!!busy},h('div',{className:'paa-wb-command-row'},h('div',{className:'paa-wb-edit-controls'},h('button',{type:'button',className:'paa-wb-complete','data-running':!!working,disabled:busy||calculationStopping,onClick:()=>working?stopCalculation():complete()},h('svg',{width:15,height:15,viewBox:'0 0 20 20',fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},working?h('rect',{x:5,y:5,width:10,height:10,rx:1}):h('path',{d:'m4 16 9-9 3 3-9 9zM4 3v4M2 5h4M14 1v3M12.5 2.5h3'})),t(working?(calculationStopping?'正在停止…':'停止计算'):'一键补全')),
          h('button',{type:'button',className:'paa-wb-quiet',disabled,onClick:()=>{if(kind==='normal'){if(target==='boss'||effectivePhase==='gimmick')setTarget(pendingUnlock(area,getStore())?.target||'boss');operation.current++;routeCache.current=null;prepared.current=false;invalidateRouteCombat();resultViews.current.clear();setExcluded([]);setPopup(null);setLandBaseDrafts({});setSearch('');setWorking(false);setActivity('');setPhase('');setCombatDeferredPhase('');setRoutePhaseAnchor('');setPurpose('clear');displayRoute('');setPathIndex(0);setNodeId(null);setRouteRulesOpen(false);setRouteDrafts({});}else setExpeditionCompleted(false);setCompletedQuests([]);commit(blank());setChoices([]);setShipLock('locked');}},t('一键清空')),
          h(FleetImportPicker,{store,disabled,hidden,onImport:importCurrentFleet}),
        ),
        automaticOperations||busy?h('div',{className:'paa-wb-apply-controls'},showLandBaseOption?h('div',{className:'paa-wb-apply-destination'},fleetTargetControl,
          h('label',{className:'paa-wb-include-base','data-disabled':disabled||resultsPending},h('input',{type:'checkbox',checked:includeLandBase,disabled:disabled||resultsPending,onChange:event=>{if(!disabled&&!resultsPending)setIncludeLandBase(event.target.checked);}}),h('span',null,t('含基地')))):fleetTargetControl,
        h('button',{type:'button',className:'paa-primary paa-wb-apply',ref:stopButtonRef,'data-running':!!busy,'data-warning':!!applyWarning&&applyWarning.warning!==false,
          'data-base':applyLandBase,disabled:busy?stopping:applyDisabled,'data-tooltip':[
            t(busy?'停止后续操作，已发送的操作会正常完成':applyDisabled?applyHint:applyWarning?.hint||(applyLandBase?'应用舰队及已规划的基地配置；更换飞机可能消耗资源并需要转场':'仅应用舰队编成')),
            !busy&&normalSupplyHint?t(normalSupplyHint):null].filter(Boolean).join('\n'),onClick:event=>{if(busy){if(!stopping)return onStop?.(event);return;}if(automaticOperations&&!applyDisabled){
          const bases=applyLandBase?W.landBasesForApplication(routeBases,airbaseEditor.observedDraft(getStore(),area))
            .map(({areaId,rid,mode,modePlanned,slots})=>({areaId,rid,mode,modePlanned,slots})):[];
          const options=bases.length?{landBase:{area,bases}}:undefined;
          const current=getStore(),active=unclaimedQuests(selectedQuests,current.questState);
          if(active!==selectedQuests)selectQuests(active,current.questState);
          const questError=applySelectionError(active,completedQuests,current.questState);
          if(questError){setError(questError);return;}
          setError('');
          const scheme=equivalentEquipment.equivalentEquipmentScheme(current,slots,fleet,options);
          if(kind!=='normal'||!selectedRoute||presentation?.stale||inSortie(current)||seenSortieReturn.current!==sortieRevision(current)||
            data.combatInputKey!==normalForecastKey(current,slots,{area,fleet,phase:effectivePhase,landBases:routeBases}))return onApply(scheme,options);
          const observedBases=airbaseEditor.observedDraft(current,area);
          let aircraft=null;
          if(historyEnabled)try{aircraft=departureAircraft(current,report.scheme);}catch(_){/* Unverified forecasts cannot be attributed. */}
          const run={report,token:operation.current,sortie:seenSortieReturn.current,context:conditionKey,combatKey:data.combatKey,routeKey:mapRoute,
            scheme,recommended,aircraft,
            policy:selectedRoute.adaptivePlan||selectedRoute.bossSupport!==undefined||selectedRoute.routeSupport!==undefined?
              {bossSupport:selectedRoute.bossSupport,routeSupport:selectedRoute.routeSupport,...(selectedRoute.adaptivePlan?{adaptivePlan:selectedRoute.adaptivePlan,nodes:selectedRoute.nodes}:{})}:null,
            key:normalApplicationKey(current,scheme,report.scheme,routeBases,observedBases,bases),
            bases:routeBases,includesBase:!!options,baseKey:JSON.stringify(observedBases),
            combat:finalReading(combat)&&!data.requestCombat?combat:null,
            air:summary.air.estimate?.status==='estimated'?summary.air:null};
          applyingDraft.current=run;
          return Promise.resolve(onApply(scheme,options)).then(success=>{
            run.success=success===true;return success;
          }).finally(()=>{
            if(applyingDraft.current!==run)return;
            if(!run.success)applyingDraft.current=null;
            if(run.awaitingReceipt&&alive.current)setReceiptRevision(n=>n+1);
          });
        }}},busy?t(stopping?'正在停止…':'停止操作'):t(applyWarning?.label||(kind==='normal'&&canAutoSupply&&normalSupply?.state==='low'?'应用并补给':'应用编成')))):null));
    const runningMission=kind==='expedition'&&mission?runningTime(E.missionSummary(mission,store.const.$missions?.[missionId],store.const.$useitems,store.expeditionProgress,store.info.fleets),store.info.fleets):null;
    const showFishing=kind==='normal'&&sauryUiEnabled&&!!sauryRegistry.nodes[area]?.length;
    const fishingData=retain(fishingView,hidden,[showFishing,area,store,returnRefresh,sauryClock],()=>
      showFishing?getController()?.getSauryHistory?.(area):null);
    const fishingHistory=showFishing?sauryHistory(h,{area,history:fishingData,store}):null;
    const stockFull=showFishing&&sauryRegistry.inventory(store)>=99;
    const sauryPoints=showFishing?new Map(fishingReferences(area,fishingData?.field,fishingData?.error)
      .map(point=>[point.node,sauryPointTooltip(point,stockFull)])):null;
    const mapOrders=kind==='normal'&&selectedRoute&&arrival.usable&&!applyDisabled&&!preselecting&&
      !conditionsChanged&&expiredReport.current!==report&&finalReading(combat)?
      mapLocalization.nodeOrders(combat,verifiedPaths):null;
    const combatTier=renderCombatBalance.renderTier(h,combat);
    const canRecalculate=kind==='normal'&&combat?.status==='awaitingCompletion'&&!!selectedRoute&&
      report.valid&&!dirty&&!preselecting&&rows.length>0&&(!combatDeferredPhase||combatDeferredPhase!==effectivePhase);
    const recalculating=data?.refreshingCombat&&combat?.status==='pending'&&!resultsPending;
    const showForecastAction=canRecalculate||recalculating;
    const calculationLabel=()=>h('span',{className:'paa-wb-calculation-label'},
      h('span',{className:'paa-wb-calculation-spinner','aria-hidden':true}),t('计算中…'));
    const recalculateCombat=()=>{
      if(!canRecalculate||disabled||paused||resumePending.current||isUpdatePaused(getController()))return;
      const current=getStore(),next=W.inspect(getController(),current,slots,settings);
      observed.current=current;
      asyncCombat.current=null;appliedForecast.current=null;
      forecastRefresh.current={report:next,key:mapRoute,context:conditionKey,policy:forecastPolicy(selectedRoute),requested:true};
      setReport(next);
      if(!next.valid){setError(next.error||'编成需要调整');return;}
      setRouteRulesOpen(false);setCombatDetailsOpen(true);
    };
    const bossStage=kind==='normal'&&area==='5-6'&&effectivePhase==='gauge3'&&target==='boss'&&
      (report?.route?.encounterStage||mapProfile?.encounterStage);
    const forecastTitle=['before','final','after'].includes(bossStage)?
      `${t('战况预测')} · ${t('map.stage.'+bossStage)}`:t('战况预测');
    const showCombatDetails=combatDetailsOpen&&!!combatTier;
    const previewCombatDetails=!!combatTier&&!showCombatDetails&&!!combat?.diagnostics;
    const showTaskA=kind==='normal'&&area==='6-4'&&target==='boss'&&selectedQuests.includes('B170');
    const forecastOptions={ships:rows,routeProbability:combatTier&&arrival?.hasOtherBranches&&selectedRoute&&report?.route?
      routePlans.optionPlanning(report.route,selectedRoute).chance.probability:arrival?.probability??(arrival?.usable?1:null)};
    const ordinaryThreatRows=[{enemy:targetThreat?.enemies?.[0],item:targetThreat},{enemy:threat?.enemies?.[0],item:threat}];
    const resourceRows=[];
    if(selectedRoute?.resource){
      const sources=targetNonCombat?[threat]:[targetThreat,threat],seen=new Map();
      for(const item of sources)for(const enemy of item?.enemies||[]){
        const key=enemy.familyKey||enemy.apiId||enemy.name,previous=key!=null?seen.get(key):null;
        if(previous){previous.enemy={...previous.enemy,nodes:[...new Set([...(previous.enemy.nodes||[]),...(enemy.nodes||[])])]};continue;}
        const row={enemy,item};if(key!=null)seen.set(key,row);
        resourceRows.push(row);
      }
      resourceRows.length=Math.min(resourceRows.length,2);
      for(const item of sources){
        if(resourceRows.length>=2)break;
        const status=item?.referenceStatus||item?.status;
        if(item&&(['unknown','incomplete','partial'].includes(status)||!item.enemies?.length&&status!=='none'))resourceRows.push({item});
      }
      if(!resourceRows.length)resourceRows.push({item:sources.find(item=>(item?.referenceStatus||item?.status)==='none')||sources.find(Boolean)});
      while(resourceRows.length<2)resourceRows.push({placeholder:true});
    }
    const threatRows=!mapRoute?[{unselected:true}]:selectedRoute?.resource?resourceRows:targetNonCombat?(threat?.enemies?.length?
      [0,1].map(index=>threat.enemies[index]?{enemy:threat.enemies[index],item:threat}:{placeholder:true}):[{item:threat},{placeholder:true}]):ordinaryThreatRows;
    const threatNodes=showCombatDetails?new Set(threatRows.flatMap(({enemy})=>enemy?.nodes||[])):null;
    const threatCards=showCombatDetails&&h('div',{className:'paa-threat-cards','data-detailed':true},h('strong',{className:'paa-threat-title'},t('最大威胁')),
      ...threatRows.map(({enemy,item,unselected,placeholder},index)=>h('div',{key:index,className:placeholder?'paa-threat-placeholder':unselected?'paa-threat-empty':'paa-threat-card',...(placeholder?{'aria-hidden':true}:{})},
        placeholder?null:enemy?enemyThreatCard.render(h,{enemy:withThreatMechanisms(enemy,combat?.threats),store,EquipmentIcon,displayName:mapLocalization.enemyName(enemy),
          nodeKinds:(enemy.nodes||[]).map(id=>mapProfile?.mapPreview?.nodes?.find(node=>node.id===id)?.kind).filter(Boolean),
          portrait:portrait({name:mapLocalization.enemyName(enemy),portrait:V.portraitUrl(store,enemy.apiId)})}):
          h('span',{className:'paa-muted'},unselected?'—':t((item?.referenceStatus||item?.status)==='none'?'无战斗':'敌情暂不可用')))));
    const rendered=h('div',{className:'paa-workbench','data-kind':kind,hidden},
      h('div',{className:'paa-wb-columns'},
        h('section',{className:'paa-wb-left',ref:questFocusRef,'data-quest-focus':questFocusOpen||undefined,'data-calculating':resultsPending||undefined},
          questFocus.rows(h,kind==='normal'?[{key:'area',label:t('海域'),value:[area,map?.name].filter(Boolean).join(' ')},
            {key:'route',label:t('路线'),value:selectedRoute?mapLocalizationModule.routeName(selectedRoute):t('选择路线'),tone:selectedRoute?'text':undefined},
            {key:'arrival',label:t(arrival.label),value:mapRoute?arrivalValue(arrival):'—',tone:mapRoute?arrival.tone:undefined,icon:mapRoute?arrivalIcon(arrival.tone):null},
            {key:'combat',label:t('战况预测'),value:combat?.balance?.label?t(combat.balance.label):'—',tier:combatTier?combat.balance.label:undefined,icon:renderCombatBalance.renderTierIcon(h,combat)}]:[
            {key:'mission',label:t('远征'),value:[store.const.$missions?.[missionId]?.api_disp_no||missionId,store.const.$missions?.[missionId]?.api_name].filter(Boolean).join(' ')},
            {key:'goal',label:t('目标'),value:mission?.support?t(supportLabels[goal]||supportLabels.shelling):t(goal==='great'?'优先大成功':'成功即可')},
            {key:'time',label:t('远征时间'),value:runningMission?h(ExpeditionClock,{running:runningMission,compact:true}):Number.isFinite(store.const.$missions?.[missionId]?.api_time)?t('{m}分',{m:store.const.$missions[missionId].api_time}):'—'},
            {key:'requirements',label:t('出航条件'),value:expedition?(expedition.eligible?t('全部满足'):E.supplyOnly(expedition)?t('补给后 · 全部满足'):checks.some(c=>c.sat===false&&c.type!=='resupply')?t('{n} 项待调整',{n:checks.filter(c=>c.sat===false&&c.type!=='resupply').length}):t('待核对')):'—',tone:expedition?.eligible===true||E.supplyOnly(expedition)?'good':expedition?.eligible===false?'warning':undefined,icon:expedition?expeditionView.readyIcon(expedition.eligible||E.supplyOnly(expedition)):null},
            {key:'income',label:t(mission?.support?'基础到达率':'净收益'),value:Number.isFinite(expedition?.support?.arrivalPercent)?expedition.support.arrivalPercent+'%':'—'}],()=>changeQuestFocus(false),questFocusOpen),
          contextControls,
          kind==='expedition'?stableResult('expedition',expeditionView.overview({mission,master:store.const.$missions?.[missionId],missionMasters:store.const.$missions,missionProgress:store.expeditionProgress,fleets:store.info.fleets,useItems:store.const.$useitems,expedition,rate,income,goal,forecast:expedition?data?.supportForecast:null,hasShips:rows.length>0,incomeUnit,onIncomeUnitChange:setIncomeUnit,onMissionChange:value=>changeMission(value,{preserveDraft:true}),disabled})):
          h(React.Fragment,null,h('section',{className:'paa-wb-map-section','aria-label':t('海域地图与攻略进度')},
            h('button',{type:'button',className:'paa-map-focus-summary',disabled,onClick:()=>setMapExpanded(true)},t('{area} 海域地图',{area})),
            routePreview(h,{Dropdown,profile:mapProfile,mapAsset,pathIndex:0,nodeId,onPath:setPathIndex,onNode:selectMapNode,onBackground:()=>selectMapNode(null),onExpand:e=>{e?.currentTarget?.focus({preventScroll:true});setMapExpanded(true);},onPreviousRoute:previousRoute?()=>changeRoute(previousRoute):null,onNextRoute:nextRoute?()=>changeRoute(nextRoute):null,disabled,compact:true,showDetails:!!nodeId,nodePopup:true,textOnly:true,showPaths:false,airbases:mapAirbases,FlightLayer,airstrikePreview:mapExpanded?null:strike,sauryPoints,threatNodes,...mapOrders}),
            baseStrips||gauge||fishingHistory?h('div',{className:'paa-wb-progress-reveal'},
              h('div',{className:'paa-wb-progress-list','aria-label':t('海域攻略进度'),'data-has-current':gauge?.isCurrent},
                ...[baseStrips,gauge&&renderGauge(h,gauge),fishingHistory].filter(Boolean))):null),
            stableResult('route',h('div',{className:'paa-wb-route-status','data-expandable':hasRouteDetails&&!disabled,onClick:event=>{
              if(!disabled&&hasRouteDetails&&detailCardClick(event,event.currentTarget))toggleRouteRules();
            }},
              h(hasRouteDetails?'button':'div',{className:'paa-wb-arrival','data-tone':arrival.tone,
                ...(hasRouteDetails?{type:'button',disabled,'aria-expanded':routeRulesOpen,'aria-controls':`${kind}-route-requirements`,onClick:toggleRouteRules}:{role:'status'})},
                h('span',null,t(arrival.label)),h('strong',null,arrivalIcon(arrival.tone),mapRoute?arrivalValue(arrival):'—'),hasRouteDetails?disclosureCue(h):null),
            !routeIssue&&!routeSearchFailed?arrivalNote(h,arrival):null,
            reconView.summary(h,recon),
            reasons.length?h('div',{className:'paa-wb-route-warnings','data-tone':routeIssue?'bad':undefined,role:'region',tabIndex:0,'aria-label':t('路线条件')},...reasons.map((reason,i)=>{
              const detail=routeIssue?.warningDetails?.find(item=>item.text===reason);
              if(detail?.code==='fleetRequirement'&&routeComposition)return h('p',{key:i},t('编成条件未满足'),' · ',routeComposition);
              return h('p',{key:i},detail?formatBlockedRoute(detail):t(reason));
            })):null,
            !routeIssue&&['notFound','unconfirmed'].includes(selectedRoute?.status)?h('div',{className:'paa-wb-route-warnings',role:'region',tabIndex:0,'aria-label':t('推荐路线受阻条件')},...(selectedRoute.diagnostics?.briefWarnings?.length?selectedRoute.diagnostics.briefWarnings:['未找到符合所选路线的编成']).map((text,i)=>{
              const detail=selectedRoute.diagnostics?.briefWarningDetails?.find(item=>item.text===text);
              return h('p',{key:i},detail?formatMissingRoutingShips(detail):t(text));
            })):null,
            hasRouteDetails?h('div',{id:`${kind}-route-requirements`,className:'paa-wb-route-requirements','data-open':routeRulesOpen,'aria-hidden':!routeRulesOpen,inert:routeRulesOpen?undefined:''},
              h('div',{className:'paa-wb-route-rules-clip'},
              h('div',{key:`${area}:${phase}:${mapRoute}`,className:'paa-wb-route-rules-scroll',role:'region',tabIndex:0,'aria-label':t('详细带路规则')},
              selectedRoute?.source?h('a',{href:selectedRoute.source,target:'_blank',rel:'noopener noreferrer'},t('攻略来源')):h('small',{className:'paa-muted'},t('推定路线')),
              reconView.details(h,recon),
              recon&&routeRequirements.length>0?h('h4',{className:'paa-wb-route-group-title'},t('详细带路规则')):null,
              selectedRoute?.phaseNote?h('small',{className:'paa-muted'},selectedRoute.phaseNote):null,
              routeRequirements.length>0?h('small',{className:'paa-muted'},t('readability.routeGuide')):null,
              h('small',{className:'paa-wb-rule-legend'},...[
                ['matched','✓','当前命中'],['estimated','≈','按配装估算命中'],['pending','?','条件待确认'],['offRoute','×','readability.routeOff']
              ].filter(([state])=>routeRequirements.some(point=>point.rules.some(rule=>state==='offRoute'?rule.offRoute:rule.state===state||(state==='pending'&&rule.state==='tentative'))))
                .map(([state,icon,label])=>h('span',{key:state,'data-state':state},h('b',{'aria-hidden':true},icon),t(label)))),
              ...routeRequirements.map(p=>h('div',{key:p.from},h('strong',null,`${p.from==='start'?t('出发点'):p.from} → ${p.to}`),
                p.playerChoice?h('div',{className:'paa-wb-player-choice'},h('span',null,t('↔ 能动分歧')),t('请在游戏中选择 {node} 点',{node:p.to})):null,
                ...p.rules.map((r,i)=>h('div',{key:i,className:'paa-wb-route-rule','data-state':r.state,'data-off-route':r.offRoute||undefined},
                  h('div',{className:'paa-wb-rule-heading'},h('strong',null,`${i+1}. → ${r.destinations}`,
                    Number.isFinite(r.chance)?` (${Math.round(r.chance*10000)/100}%)`:null),
                    h('span',{'aria-label':[t(({matched:'当前命中',estimated:'按配装估算命中',pending:'条件待确认',tentative:'条件待确认'})[r.state]||''),r.offRoute?t('readability.routeOff'):''].filter(Boolean).join(' · ')},
                      ({matched:'✓',estimated:'≈',pending:'?',tentative:'?'})[r.state]||'',r.offRoute?' ×':'')),
                  conditionView(r.conditionTree,r.active,String(i+1))))))))):null),
            h('div',{className:'paa-wb-threat','aria-live':'polite','data-stale':showForecastAction||undefined,'data-expandable':!!combatTier&&!disabled,onClick:event=>{
              if(!disabled&&combatTier&&detailCardClick(event,event.currentTarget))toggleCombatDetails();
            }},h('div',{className:'paa-wb-section-head'},
                combatTier?h('button',{type:'button',className:'paa-balance-toggle',disabled,
                  'aria-expanded':combatDetailsOpen,'aria-controls':`${kind}-combat-forecast`,
                  onClick:toggleCombatDetails},h('span',{className:'paa-balance-title'},forecastTitle),combatTier,disclosureCue(h)):
                  !showForecastAction?h('h4',null,t('战况预测')):null,
                showForecastAction?h(recalculating?'div':'button',recalculating?{className:'paa-forecast-calculating',role:'status'}:
                  {type:'button',className:'paa-forecast-recalculate',disabled,onClick:recalculateCombat,
                    'aria-label':forecastTitle+' · '+t('点击按当前阵容重算')},
                  h('span',{className:'paa-forecast-title'},forecastTitle),
                  h('span',{className:'paa-forecast-action'},
                    h('span',{className:'paa-forecast-silhouette','aria-hidden':true}),
                    recalculating?calculationLabel():h('span',{className:'paa-forecast-prompt'},
                      h('svg',{width:18,height:18,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2,
                        strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
                        h('path',{d:'M21 10a9 9 0 1 0-2 8M21 4v6h-6'})),
                      t('点击按当前阵容重算')))):null),
              h('div',{id:`${kind}-combat-forecast`,className:'paa-balance-scroll','data-open':showCombatDetails||undefined,
                ...(showCombatDetails?{role:'region',tabIndex:0,'aria-label':t('战况预测')}: {})},
                !showForecastAction?renderCombatBalance(h,combat,{compactUnselected:true}):null,
                collapse(h,{id:`${kind}-combat-details`,open:showCombatDetails},showCombatDetails?renderCombatBalance.renderDetails(h,combat,showTaskA,forecastOptions):null),
                threatCards),
              previewCombatDetails?h('div',{className:'paa-forecast-preview'},renderCombatBalance.renderDetails(h,combat,showTaskA,forecastOptions)):null))),
          resultsPending?h('div',{ref:sharedVeil,className:'paa-wb-calculating paa-wb-shared-calculation',role:'status'},calculationLabel()):null,
          h(QuestSection,{key:navigationIntent?.id||'default',state:store,slots,deckId:fleet,kind,onNavigateQuest,open:questFocusOpen,onOpenChange:changeQuestFocus,mapId:kind==='normal'?area:undefined,
            missionId:kind==='expedition'?missionId:undefined,questState,paused,disabled,calculating:resultsPending,selectedQuests,onToggleQuest:code=>{
              if(disabled)return;operation.current++;routeCache.current=null;setRouteDrafts({});setChoices([]);invalidateRouteCombat();
              const state=getStore().questState,current=unclaimedQuests(selectedQuestsRef.current,state);
              if(current!==selectedQuestsRef.current)selectQuests(current,state);
              selectQuests(current.includes(code)?current.filter(item=>item!==code):[...current,code].sort(),state);setCompletedQuests(current=>current.filter(task=>task.code!==code));setError('');
            },onClearQuests:()=>{if(disabled)return;operation.current++;routeCache.current=null;setRouteDrafts({});setChoices([]);invalidateRouteCombat();selectQuests([]);setCompletedQuests([]);setError('');}})),
        h('section',{className:'paa-wb-right','aria-busy':working},commandControls,
          error?h('div',{className:'paa-error-toast',key:errorRevision},
            h('button',{type:'button',className:'paa-error-toast-close','aria-label':t('关闭'),onClick:()=>{setError('');setErrorCopied('');}},'×'),
            h('p',{className:'paa-operation-feedback','data-state':'error',role:'alert'},formatError(error)),
            h('div',{className:'paa-error-actions'},h('button',{type:'button',onClick:work(async event=>{
              const copied=await require('../components/copy_text').copyText(event.currentTarget.ownerDocument,formatError(error));
              setErrorCopied(copied?'已复制':'复制失败');
            })},t('复制错误')),errorCopied?h('span',{className:'paa-muted',role:'status'},t(errorCopied)):null)):null,
          kind!=='expedition'&&!dirty&&report.planningOnly?h('p',{className:'paa-operation-feedback','data-state':'warning',role:'status'},t('导入舰队当前仅供参考，暂不可应用')):null,
          operationFeedback,
          h('div',{className:'paa-wb-fleet-results','aria-busy':!!resultsPending},
            h('div',{className:'paa-wb-fleet-results-content','aria-hidden':resultsPending||undefined,inert:resultsPending?'':undefined},
          kind==='expedition'?stableResult('expedition-metrics',expeditionView.metrics({status:expeditionStatus,mission,income})):null,
          kind==='normal'?stableResult('metrics',h('div',{className:'paa-wb-metrics','data-columns':3,'aria-label':t('舰队速力、制空与索敌'),'aria-live':'polite'},
            h('div',{className:'paa-wb-metric speed','data-tier':speedReading.tier,'data-has-requirement':speedRequirement.hint?'true':undefined,...T.attributes(T.speed(speedReading,speedRequirement)),tabIndex:0,'aria-label':t('舰队速力：{speed}',{speed:speedReading.ships.length?t(speedReading.label):'—'})},
              h('svg',{className:'paa-wb-speed-gauge',viewBox:'0 0 19 14','aria-hidden':true},...[1,2,3,4].map(t=>h('rect',{key:t,x:(t-1)*5,y:14-t*3,width:3,height:t*3,rx:0.6,fill:t<=speedReading.tier?'currentColor':'none',stroke:'currentColor',strokeWidth:0.6,opacity:t<=speedReading.tier?1:0.28}))),
              h('strong',null,speedReading.ships.length?t(speedReading.label):'—'),
              speedRequirement.hint?h('small',null,metricDisplay.compactHint(speedRequirement.hint)):null),
            summaryMetric(summary.air,'air',{unselected:!mapRoute}),summaryMetric(summary.los,'los',{unselected:!mapRoute}))):null,
          h('div',{className:'paa-wb-ships',ref:grid},...shipCards)),
            resultsPending?h('div',{className:'paa-wb-calculating paa-wb-fleet-overlay',role:'status','data-activity':activity},
              h('span',{className:'paa-wb-calculation-label'},h('span',{className:'paa-wb-calculation-heading'},
                h('span',{className:'paa-wb-calculation-spinner','aria-hidden':true}),t('计算中')),
                working?h(CalculationProgress,{channel:calculationChannel.current}):null)):null),
        )),
      kind==='normal'&&mapExpanded?h('dialog',{ref:mapDialog,className:'paa-wb-map-dialog','aria-label':t('{area} 海域地图',{area}),
        onCancel:e=>{e.preventDefault();setMapExpanded(false);},
        onClick:e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();
          if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)setMapExpanded(false);}},
        h('div',{className:'paa-wb-section-head'},h('h3',null,t('{area} 海域地图',{area})),
          h('button',{type:'button',autoFocus:true,onClick:()=>setMapExpanded(false),'aria-label':t('关闭放大地图')},t('关闭'))),
        routePreview(h,{Dropdown,profile:mapProfile,mapAsset,pathIndex:0,nodeId,onNode:selectMapNode,onBackground:()=>selectMapNode(null),disabled,
          onPreviousRoute:previousRoute?()=>changeRoute(previousRoute):null,onNextRoute:nextRoute?()=>changeRoute(nextRoute):null,
          idSuffix:'-expanded',compact:true,fixedNodes:true,showDetails:!!nodeId,nodePopup:true,showPaths:false,enemyEquipmentIndex,
          hqLevel:store.info?.basic?.api_level,
          airbases:mapAirbases,FlightLayer,airstrikePreview:strike,sauryPoints,threatNodes,...mapOrders,equipmentIcon:EquipmentIcon,formationIndex:mapFormationIndex,onFormationIndex:setMapFormationIndex,
          enemyPortrait:enemy=>portrait({name:enemy.name,portrait:V.portraitUrl(store,enemy.apiId)})}),
        baseStrips&&fishingHistory?h('div',{className:'paa-map-dialog-gauges'},baseStrips,fishingHistory):baseStrips||fishingHistory):null,
      noPlan?h('dialog',{ref:noPlanDialog,className:'paa-wb-no-plan-dialog','aria-labelledby':'paa-wb-no-plan-title','aria-describedby':'paa-wb-no-plan-message',
        onCancel:e=>{e.preventDefault();setNoPlan('');}},
        h('h3',{id:'paa-wb-no-plan-title'},t(kind==='expedition'?'未找到达标方案':'未找到可用方案')),
        h('p',{id:'paa-wb-no-plan-message'},t(noPlan.message)),
        h('p',{className:'paa-wb-no-plan-hint'},t(noPlan.hint)),
        h('div',{className:'paa-wb-no-plan-actions'},h('button',{type:'button',autoFocus:true,onClick:()=>setNoPlan('')},t('知道了')))):null,
      popup&&popup.slot===undefined?ShipPicker({index:popup.index,rows:popupRows,search,setSearch,shipLock,setShipLock,shipType,setShipType,
        shipSort,setShipSort,replacementType,replacementTypeLabel,disabled,onClose:()=>setPopup(null),onPick:pick,listRef:popupList,store,kind}):
      popup&&slots[popup.index]?EquipmentPicker({store,...equipmentView,index:popup.index,slot:popup.slot,search,setSearch,group:equipmentGroup,setGroup:setEquipmentGroup,
        category:equipmentCategory,setCategory:setEquipmentCategory,sort:equipmentSort,setSort:setEquipmentSort,currentEquipment,shipEntry:slots[popup.index],disabled,listRef:popupList,
        onClose:()=>setPopup(null),onPick:pick,onClear:()=>pick({id:-1}),onAuto:slots[popup.index].keep[popup.slot]?()=>{const next=slots.slice(),s=next[popup.index];
          next[popup.index]={...s,keep:{...s.keep}};delete next[popup.index].keep[popup.slot];invalidateRouteChoices();commit(next);setPopup(null);}:null}):null);
    page.current=rendered;return rendered;
  };
};
