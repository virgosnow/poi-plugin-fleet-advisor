'use strict';
require('../shared_catalog');
require('../i18n/readability');
const i18n=require('../../shared/i18n');
const questDisplay=require('../i18n/quest_display');
const questText=require('../i18n/quest_localization');
const {listOverviewQuests}=require('../../domain/quests/quest_overview');
const {otherFleet}=require('../../domain/quests/other_fleet');
const {goalLabel,findDefinition}=require('../../domain/quests/quest_requirements');
const {createFleetRequirementEvaluator}=require('../../domain/quests/fleet_requirements');
const {questTitle}=require('../components/quest_title_tooltip');
const {sauryProgress,factoryEquipmentProgress,factoryGoalRows}=require('../models/quest_inventory_progress');
const {structuredOther}=require('../../domain/quests/other_structured');
const {rewardOwnedCount,rewardItemId}=require('../models/reward_inventory');
const useQuestActivity=require('../components/quest_activity');
module.exports=function createOverviewQuests(React,{getController,subscribe=()=>()=>{},openExternal}={}){
  const h=React.createElement,rewardView=require('../components/quest_rewards')(React),badges=require('../components/quest_badges')(React),useWikiMenu=require('../components/quest_wiki_menu')(React);
  const useProgressEditor=require('../components/quest_progress_editor')(React);
  function OverviewQuests({state,questState,sourceFleet=1,onNavigate,disabled=false,paused=false}){
    const active=useQuestActivity(React,subscribe,paused);
    const [category,setCategory]=React.useState?React.useState('B'):['B',()=>{}];
    const editor=useProgressEditor({enabled:active&&!disabled,getController,state});
    const wiki=useWikiMenu({enabled:active&&!disabled,openExternal,getController,progressAction:editor.action});
    const view=React.useRef?React.useRef(null):{current:null};
    const list=()=>active?listOverviewQuests({state,questState}):null;
    const result=React.useMemo?React.useMemo(list,[active,state,questState]):list();
    if(!active)return view.current;
    const t=i18n.t,service=getController?.();
    const incomplete=(questState??state?.questState)?.complete===false;
    const unavailable=incomplete&&(questState??state?.questState)?.known!==true;
    let fleetEvaluator;
    const evaluateFleet=(fleet,slots,deck)=>{if(!fleetEvaluator)fleetEvaluator=createFleetRequirementEvaluator(state);return fleetEvaluator(fleet,slots,deck);};
    const tasks=result.tasks;
    const taskCategory=task=>['B','C','D','F'].includes(task.category)?task.category:'other';
    const visibleTasks=tasks.filter(task=>taskCategory(task)===category);
    const corrected=new Set(),counts=visibleTasks.length?service?.getQuestGoalProgressForTasks?.(visibleTasks,corrected):null;
    let equipmentByName;
    const lookup=name=>{if(!equipmentByName){equipmentByName=new Map();for(const [id,row] of Object.entries(state?.const?.$equips||{}))if(row?.api_name&&!equipmentByName.has(row.api_name))equipmentByName.set(row.api_name,row.api_id?row:{...row,api_id:Number(id)});}return equipmentByName.get(name);};
    const goalView=(task,goal,index)=>{
      const saury=sauryProgress(goal,state),fish=saury||goal.inventory;
      const choices=goal.destinations||[],observed=goal.key?(counts?counts.get(`${task.id}:${goal.key}`):service?.getQuestGoalProgress?.(task,goal)):0;
      const count=task.state===3?goal.count:Number.isSafeInteger(observed)?Math.max(0,Math.min(observed,goal.count)):0;
      const hasCount=Number.isSafeInteger(goal.count)&&goal.count>0,complete=hasCount&&count>=goal.count;
      const progressText=`${count} / ${goal.count}`;
      let label=goal.kind?questDisplay.structuredGoal(goal,task.period):goal.label==='目标条件待确认'?t('目标条件待确认'):questDisplay.goal(goal.label,!!goal.key||goal.known===true);
      if(goal.kind==='factoryDiscard'||goal.kind==='factoryPrepare')label=label.replace(/ ×\d+/,'');
      if(goal.kind==='factoryEquip'&&!goal.replaceWith||goal.kind==='factoryPrepare'&&goal.items[0]?.masterId)label+=' '+t('未上锁');
      if(hasCount)label=label.replace(/\s+\d+(?:次|回)$/,'');
      const manual=task.state===2&&corrected.has(`${task.id}:${goal.key}`);
      const progressDescription=manual?t('quest.progressLocal',{count,total:goal.count}):complete?t('已观察目标进度 {count}/{total}',{count,total:goal.count}):
        count>0?t('已观察目标进度至少 {count}/{total}',{count,total:goal.count}):t('目标进度未确认');
      const status=fish?h('span',{className:'paa-overview-goal-status','data-complete':fish.complete,'data-progress':fish.complete?'complete':fish.count>0?'partial':'none',
        'data-progress-source':fish.known?(fish.placement?'equipment':'inventory'):'unknown','aria-label':fish.known?t(saury?'秋刀鱼库存：{count} / {total}':fish.placement?'当前装备：{count} / {total}':'当前持有：{count} / {total}',fish):t(saury?'秋刀鱼库存待同步':'库存待同步')},`${fish.known?fish.count:task.category==='F'||goal.kind==='factoryEquip'?'—':0} / ${fish.total}`):
        hasCount?h('span',{className:'paa-overview-goal-status','data-complete':complete,'data-progress':complete?'complete':count>0?'partial':'none',
        'data-progress-source':manual?'manual':count>0?'observed':'unknown','aria-label':progressDescription},progressText):null;
      const button=(destination,label,key,showStatus=false)=>{
        label=questDisplay.navigationLabel(label,destination,goal);
        const area=String(label).match(/^(\d+-\d+)(.*)$/);
        return h('button',{key,type:'button',disabled:disabled||unavailable||!task.code,
        className:'paa-overview-quest-target',onClick:()=>onNavigate?.({...destination,code:task.code}),
        'aria-label':t('{label}：前往{destination}并预选{title}{progress}',{label,destination:t(destination.kind==='normal'?'海域':destination.kind==='practice'?'演习':'远征'),title:task.title,progress:showStatus&&hasCount?`，${progressDescription}`:''})},
        h('span',{className:'paa-overview-target-label'},area?h(React.Fragment||'span',null,h('strong',null,area[1]),area[2]):label));
      };
      const content=choices.length===1?button(choices[0],choices[0].suggested?`${label}（${questDisplay.destination(choices[0])}）`:label,index,true):
        choices.length>1?h(React.Fragment||'span',null,h('span',{className:'paa-overview-goal-label'},label),
          h('div',{className:'paa-overview-quest-choices'},...choices.map((destination,i)=>button(destination,questDisplay.destination(destination),i)))):
          h(React.Fragment||'span',null,h('span',{className:'paa-overview-goal-label'},label),goal.known||goal.label==='目标条件待确认'?null:h('small',null,t('目标待确认')));
      return h('li',{key:index,className:'paa-overview-goal','data-complete':fish?fish.complete:complete},
        h('div',{className:'paa-overview-goal-content'},content),status);
    };
    const categoryName=t(category==='B'?'出击':category==='C'?'演习':category==='D'?'远征':category==='F'?'工厂':'其他');
    view.current=h('section',{className:'paa-overview-quests','aria-label':t('进行中的任务')},
      h('div',{className:'paa-overview-quests-heading'},h('h3',null,t('进行中的任务')),
        result.status==='ready'?h('div',{className:'paa-overview-quest-tabs','aria-label':t('任务类型')},
        ...[['B','出击'],['D','远征'],['C','演习'],['F','工厂'],['other','其他']].map(([key,label])=>h('button',{key,type:'button',disabled,'aria-pressed':category===key,onClick:()=>setCategory(key)},t(label),h('span',null,tasks.filter(task=>taskCategory(task)===key).length)))):null),
      h('div',{className:'paa-overview-quests-content',id:'paa-overview-tasks-content'},
      result.status!=='ready'||incomplete&&!visibleTasks.length?h('p',{className:'paa-overview-quests-empty'},t('任务资料正在后台同步')):
        !visibleTasks.length?h('p',{className:'paa-overview-quests-empty'},t('暂无进行中的{category}任务',{category:categoryName})):
          h(React.Fragment||'div',null,
          incomplete?h('p',{className:'paa-overview-quests-empty'},t('已观察到部分任务，正在后台核实完整列表')):null,
          service?.getQuestProgressError?.()?h('p',{className:'paa-overview-quests-error',role:'alert'},service.getQuestProgressError()):null,
          h('div',{className:'paa-overview-quests-list',role:'region','aria-label':t('进行中的任务列表'),tabIndex:0},...visibleTasks.map(task=>{
            const number=questText.number(task.otherReference?.code?{...task,code:task.otherReference.code}:task,state),requirements=task.fleetRequirements,periodBadge=badges.period(task.period,number);
            const referenceDescription=i18n.getLocale()==='zh-CN'&&task.otherReference?.description;
            const uncatalogued=!task.code&&!task.otherReference;
            const gameOnlyDescription=uncatalogued||!task.code&&!['B','C','D'].includes(task.category);
            const structured=gameOnlyDescription&&!uncatalogued?structuredOther(task):null;
            let currentFleet=gameOnlyDescription&&task.otherReference?otherFleet({id:task.id,...task.otherReference,category:task.category},state,evaluateFleet,sourceFleet):null;
            if(!gameOnlyDescription&&task.code){
              const definition=findDefinition({api_no:task.id,api_title:task.gameTitle,api_category:({B:2,C:3,D:4,F:6})[task.category]},Date.now());
              const deck=definition?.fleet?.fleetIndex,slots=state?.info?.fleets?.[deck-1]?.api_ship;
              if(Number.isInteger(deck)&&deck>0&&Array.isArray(task.fleetRequirements)&&task.fleetRequirements.length){
                const checks=Array.isArray(slots)?evaluateFleet(definition.fleet,slots,deck).checks.filter(check=>check.code!=='selectShip'):
                  task.fleetRequirements.map(rule=>({rule,status:'unknown'}));
                currentFleet={checks,preparation:[]};
              }
            }
            const preparation=!structured&&currentFleet?.preparation.length?{kind:'factoryPrepare',items:currentFleet.preparation,known:true,destinations:[]}:null;
            if(preparation)preparation.label=goalLabel(preparation);
            const visibleGoals=uncatalogued?[]:task.goals.filter(goal=>!(currentFleet&&task.category==='A'&&goal.otherEvent==='formation')&&
              !((currentFleet?.preserveDescription||structured)&&goal.label==='目标条件待确认')&&
              !(structured&&goal.otherEvent==='factory_operation')).flatMap(goal=>factoryGoalRows(goal,state))
              .map(goal=>structured?.modernization&&goal.otherEvent==='remodel_ship'?{...goal,label:t(structured.modernization)}:goal);
            const structuredGoals=(structured?.costs||[]).map(cost=>{
              const isEquip=cost.placement?.role==='secretary',qualifiers=[cost.state?.improvement?.exact!=null?`★${cost.state.improvement.exact}`:
                cost.state?.improvement?.min!=null?t('★{level}以上',{level:cost.state.improvement.min}):'',
                cost.state?.proficiency?.exact===7?t('熟练度最大'):'',cost.state?.locked===false?t('未上锁'):'',cost.placement?.location==='not-airbase'?t('未配置在基地航空队'):''].filter(Boolean).join(' ');
              const name=`${cost.label}${qualifiers?` ${qualifiers}`:''}`;
              const neutral=cost.retained||cost.consumptionUnknown;
              let label=isEquip?t(cost.placement.startSlotIndex!=null?'旗舰第 {slot} 槽及以后装备 {name}':cost.placement.slotIndex==null?(neutral?'旗舰装备 {name}':'旗舰装备 {name}（达成时消耗）'):
                (neutral?'旗舰第 {slot} 槽装备 {name}':'旗舰第 {slot} 槽装备 {name}（达成时消耗）'),{slot:(cost.placement.slotIndex??cost.placement.startSlotIndex??0)+1,name}):
                t(cost.consumptionUnknown?'准备 {name} ×{count}':'准备 {name} ×{count}（达成时消耗）',{name,count:cost.quantity});
              if(cost.placement?.only)label+=t('，其余普通槽位留空');
              const idx={fuel:0,ammo:1,steel:2,bauxite:3}[cost.resource];
              const value=cost.kind==='resource'?state?.info?.resources?.[idx]:cost.kind==='use-item'?rewardOwnedCount(state,cost.useItemId||rewardItemId({name:cost.label},state)):null;
              const known=Number.isSafeInteger(value)&&value>=0;
              const inventory=cost.kind==='equipment'?factoryEquipmentProgress(cost,state):null;
              return {label,known:true,destinations:[],inventory:inventory||{count:known?value:0,total:cost.quantity,known,complete:known&&value>=cost.quantity}};
            });
            const openMenu=(event,keyboard)=>wiki.open(event,{...task,goals:visibleGoals},keyboard);
            return h('article',{key:task.id,className:'paa-overview-quest','data-quest-id':task.id,tabIndex:disabled?-1:0,'aria-haspopup':'menu',
              onContextMenu:event=>openMenu(event),
              onKeyDown:event=>{if(event.target?.closest?.('button,a,input,select,textarea'))return;
                if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')openMenu(event,true);}},
              h('div',{className:'paa-overview-quest-header'},
                h('div',{className:'paa-overview-quest-heading'},periodBadge,questTitle(h,task.title,task.description,{plain:true,number:!periodBadge&&number})),
                h('div',{className:'paa-overview-quest-meta'},badges.status(task.state))),
              gameOnlyDescription&&!currentFleet?null:h('div',{className:'paa-quest-requirements'},h('span',{className:'paa-quest-row-label'},t('编成')),
                currentFleet?.descriptionOnly?h('div',{className:'paa-overview-game-description'},currentFleet.descriptionKey?t(currentFleet.descriptionKey):referenceDescription||task.description,
                  currentFleet.noteKey?h('div',null,t(currentFleet.noteKey)):null):
                currentFleet?h('ul',{className:'paa-quest-checks','aria-label':t('当前编成要求')},
                  currentFleet.displayDeck?h('li',{key:'deck'},h('span',null),h('span',{className:'paa-quest-check-label'},t('quest.currentFleet',{n:currentFleet.displayDeck}))):null,
                  ...currentFleet.checks.map((check,index)=>{
                  const value=check.actual!==undefined?`${check.actual} / ${check.rule?.min??check.required??1}`:'';
                  return h('li',{key:index,'data-status':check.status},
                    h('span',{className:'paa-quest-check-mark','aria-hidden':true},check.status==='met'?'✓':check.status==='unmet'?'!':'?'),
                    h('span',{className:'paa-quest-check-label'},check.rule?questDisplay.fleetRule(check.rule,state?.const?.$ships):questDisplay.check(check.label)),
                    value?h('span',{className:'paa-quest-check-value'},value):null);
                })):h('ul',null,...(requirements===null?[t('readability.fleetUnknown')]:requirements.length?requirements.map(questDisplay.fleetRule):[t('readability.fleetUnrestricted')]).map((label,index)=>h('li',{key:index},label)))),
              gameOnlyDescription&&!currentFleet&&!structured&&(referenceDescription||task.description)?
                h('div',{className:'paa-quest-goals'},h('span',{className:'paa-quest-row-label'},t('条件')),
                  h('div',{className:'paa-overview-game-description'},referenceDescription||task.description)):null,
              (visibleGoals.length||preparation||structuredGoals.length||currentFleet?.preserveDescription)&&!(gameOnlyDescription&&!currentFleet?.preserveDescription&&!structured&&visibleGoals[0]?.label==='目标条件待确认'&&(referenceDescription||task.description))?
                h('div',{className:'paa-quest-goals'},h('span',{className:'paa-quest-row-label'},t('目标')),
                  h('div',null,!structured&&currentFleet?.preserveDescription&&(referenceDescription||task.description)?h('div',{className:'paa-overview-game-description'},referenceDescription||task.description):null,
                  h('ul',{className:'paa-overview-task-goals','aria-label':t('任务行动目标')},...visibleGoals.map((goal,index)=>goalView(task,goal,index)),...structuredGoals.map((goal,index)=>goalView(task,goal,visibleGoals.length+index)),...preparation&&!currentFleet?.preserveDescription?[goalView(task,preparation,task.goals.length)]:[]))):null,
              uncatalogued&&task.state===2&&[0,1,2].includes(task.progressFlag)?
                h('small',{className:'paa-overview-game-progress'},t(['进度未满 50%','进度 50% 以上','进度 80% 以上'][task.progressFlag])):null,
              rewardView(task,state,lookup));})))),editor.element,wiki.element);
    return view.current;
  };
  return React.memo?React.memo(OverviewQuests):OverviewQuests;
};
