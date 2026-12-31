'use strict';
require('../shared_catalog');
const i18n=require('../../shared/i18n');
const F=require('./current_fleet_model'),V=require('../models/presentation_model');
const T=require('../models/metric_tooltips');
const {retain,hiddenPage}=require('../components/retained_view');
const {isUpdatePaused}=require('../update_work');
const useCountdown=require('../components/countdown');
const collapse=require('../components/collapse');
const {detailCardClick}=require('../components/section_motion');
const shipDetailsView=require('../components/ship_details');
const statIcon=require('../components/stat_icon');
const proficiency=require('../components/aircraft_proficiency');
const shipPortrait=require('../components/ship_portrait');
const unopenedExpansionSlot=require('../components/unopened_expansion_slot');
const {selectBadges}=require('../components/mechanism_badge_policy');
const show=n=>Number.isFinite(n)?n:'—';
const fraction=p=>`${show(p?.current)} / ${show(p?.max)}`;
const fleetInputs=state=>[state?.info?.ships,state?.info?.equips,state?.info?.fleets,state?.info?.repairs,state?.info?.basic,state?.const];
const pageInputs=state=>[...fleetInputs(state),state?.questState,state?.info?.quests,state?.info?.useitems,state?.info?.resources,state?.info?.airbase,state?.info?.maps];
module.exports=(React,{getStore,setQuestPageActive,getController,subscribe})=>{
  const h=React.createElement,EquipmentIcon=require('../components/equipment_icon')(React),badges=require('../components/mechanism_badges')(React),BadgeRow=require('../components/mechanism_badge_row')(React);
  const OverviewQuests=require('./overview_quests')(React,{getController,subscribe});
  function FleetClock({end,tooltip}){
    const {now,ref}=useCountdown(React,end);
    return h('time',{ref,'data-tooltip':tooltip},i18n.t(F.countdown(end,now)));
  }
  function RepairHealth({end,health,hp}){
    const {now,ref}=useCountdown(React,end),t=i18n.t;
    const time=now>=end?'00:00:00':t(F.countdown(end,now));
    return h('span',{ref,className:'paa-fleet-health','data-health':health,tabIndex:0,'data-tooltip-live':true,
      'data-tooltip':hp+'\n'+t('入渠剩余：{time}',{time})},t('入渠中'));
  }
  const health=ship=>{
    const hp=i18n.t('耐久：{hp}',{hp:fraction(ship.hp)}),end=Number(ship.repair?.api_complete_time);
    return end>0?h(RepairHealth,{end,hp,health:ship.health}):
      h('span',{className:'paa-fleet-health','data-health':ship.health,'data-tooltip':hp,tabIndex:0},i18n.t(ship.repair?'入渠中':ship.health));
  };
  return function CurrentFleet({hidden=false,busy=false,stopping=false,onStop,stopButtonRef,operationFeedback,onNavigateQuest,onViewFleet}){
    const t=i18n.t;
    const [sourceFleet,setSourceFleet]=React.useState(1);
    const [revision,setRevision]=React.useState(0);
    const [shipDetails,setShipDetails]=React.useState({});
    const attributeCache=React.useRef(new Map());
    const content=React.useRef(null),selectionScroll=React.useRef(null);
    const view=React.useRef(null),storeView=React.useRef(null),page=React.useRef(null);
    // The updater verifies the restored fleet even when another tab is open.
    // Keep this read-only projection live, but do not poll or activate tasks.
    const updating=isUpdatePaused(getController?.()),paused=hidden||busy||updating;
    const retainView=busy||hidden&&!updating,live=retainView?null:getStore(),inputs=pageInputs(live);
    const selectSource=update=>{
      if(busy)return;
      const node=content.current,positions=[];
      if(node){
        const window=node.ownerDocument.defaultView,height=node.getBoundingClientRect().height;
        let floor=0;
        for(let parent=node.parentElement;parent;parent=parent.parentElement){
          if(parent!==node.ownerDocument.scrollingElement&&!/(auto|scroll|overlay)/.test(window.getComputedStyle(parent).overflowY))continue;
          positions.push({node:parent,top:parent.scrollTop,left:parent.scrollLeft});
          if(parent.scrollTop>0)floor=Math.max(floor,height-Math.max(0,parent.scrollHeight-parent.clientHeight-parent.scrollTop));
        }
        // Keep only the height needed by the current viewport when switching fleets.
        node.style.minHeight=floor>0?`${Math.ceil(floor)}px`:'';
      }
      selectionScroll.current=positions;
      update();
    };
    React.useEffect(()=>{
      if(paused)return;
      // Compare with what was rendered, not a second read at effect setup.
      // A new store wrapper or a passing second is not a data change.
      const timer=setInterval(()=>{
        if(isUpdatePaused(getController?.()))return;
        const next=pageInputs(getStore());
        if(next.some((value,i)=>!Object.is(value,inputs[i])))setRevision(n=>n+1);
      },1000);
      return()=>clearInterval(timer);
    },[paused,...inputs]);
    React.useEffect(()=>{
      if(paused)return;
      const fleets=getStore()?.info?.fleets;
      if(!Array.isArray(fleets)||fleets.some(fleet=>!Array.isArray(fleet?.api_ship)))return;
      const slots=fleets.flatMap(fleet=>fleet.api_ship.filter(id=>Number(id)>0).map(id=>({id})));
      setShipDetails(previous=>shipDetailsView.retainDetails(previous,slots));
      shipDetailsView.retainStats(attributeCache.current,slots);
    },[paused,revision]);
    React.useEffect(()=>{setQuestPageActive?.('manual',!paused);return()=>setQuestPageActive?.('manual',false);},[paused]);
    (React.useLayoutEffect||React.useEffect)(()=>{
      if(hidden&&content.current)content.current.style.minHeight='';
      const positions=selectionScroll.current||[];
      const missing=Math.max(0,...positions.map(({node,top})=>top-Math.max(0,node.scrollHeight-node.clientHeight)));
      // Collapsed margins can also change when the shorter content gains a height floor.
      if(!hidden&&missing>0&&content.current)content.current.style.minHeight=`${Math.ceil(content.current.getBoundingClientRect().height+missing+1)}px`;
      for(const {node,top,left} of positions){node.scrollTop=top;node.scrollLeft=left;}
      selectionScroll.current=null;
    },[sourceFleet,hidden]);
    i18n.useLocale(React);
    const store=retain(storeView,retainView,inputs,()=>live);
    const data=retain(view,retainView,[sourceFleet,...fleetInputs(store)],()=>{
      const fleets=[1,2,3,4].map(n=>{const fleet=F.fleetHeading(store,n),supplyNeeded=fleet.state==='idle'&&fleet.ids.length>0&&F.needsSupply(store,fleet.ids);
        return {...fleet,supplyNeeded,displayStatus:supplyNeeded?'补给不足':fleet.status};});
      return {fleets,current:fleets[sourceFleet-1],reading:F.inspect(store,sourceFleet)};
    });
    if(hidden&&!updating)return hiddenPage(h,page.current,{className:'paa-workbench paa-current-status','data-kind':'manual',hidden,ref:content});
    if(!data)return h('div',{className:'paa-workbench paa-current-status','data-kind':'manual',ref:content},operationFeedback,
      busy?h('button',{type:'button',ref:stopButtonRef,disabled:stopping,onClick:event=>{if(!stopping)onStop?.(event);}},stopping?t('正在停止…'):t('停止操作')):null);
    const {reading,fleets,current}=data,air=reading.metrics.airPower,los=reading.metrics.lineOfSight;
    const losValue=c=>Number.isFinite(los?.scoresByCoefficient?.[c])?los.scoresByCoefficient[c].toFixed(1):'—';
    const losDetail=T.los(los,null,{current:true});
    const portrait=row=>shipPortrait(h,{...row,sparkled:shipPortrait.hasSparkle(row.badges)},{tag:row.unknown?'div':'button',props:row.unknown?{className:'paa-wb-portrait'}:{type:'button',className:'paa-wb-portrait paa-fleet-portrait-toggle',disabled:busy,
      'aria-expanded':!!shipDetails[row.id],'aria-controls':`paa-fleet-stats-${row.id}`,'aria-label':t('{name}：属性',{name:row.name}),'data-tooltip':shipDetails[row.id]?undefined:t('查看属性'),
      onClick:event=>shipDetailsView.toggle(setShipDetails,row.id,event)}});
    const supply=ship=>{
      const state=ship.supply.state,label=state==='full'?t('已补给'):state==='low'?t('待补给'):t('待同步');
      const aircraft=ship.equipment.filter(eq=>eq.capacity!==undefined).map(eq=>t('第 {n} 槽舰载机：{current} / {max}',{n:eq.slot+1,current:show(eq.planes),max:show(eq.capacity)}));
      const detail=[t('燃料：{value}',{value:fraction(ship.fuel)}),t('弹药：{value}',{value:fraction(ship.ammo)}),...aircraft].join('\n');
      return h('span',{className:'paa-fleet-supply','data-supply-state':state,'data-tooltip':detail,tabIndex:0},label);
    };
    const part=(label,value,cls,detail,tier)=>h('div',{className:'paa-fleet-metric-part '+cls,...typeof detail==='object'?T.attributes(detail):{'data-tooltip':detail},'data-tier':tier,tabIndex:0},h('span',null,label),h('strong',null,value));
    const rendered=h('div',{className:'paa-workbench paa-current-status','data-kind':'manual',hidden,ref:content},h('div',{className:'paa-wb-columns'},
      h('section',{className:'paa-wb-left'},h('div',{className:'paa-fleet-selector-body'},
        h('div',{className:'paa-scheme-library paa-current-fleets'},h('div',{className:'paa-fleet-section-heading'},h('h3',null,t('舰队总览'))),
        h('div',{className:'paa-source-list'},...[1,2,3,4].map(n=>{
          const fleet=fleets[n-1];
          return h('button',{key:n,type:'button','data-source-fleet':n,'aria-pressed':sourceFleet===n,'data-selected':sourceFleet===n,disabled:busy,onClick:()=>{
            selectSource(()=>setSourceFleet(n));
            onViewFleet?.();
          }},
            h('span',{className:'paa-source-title'},h('strong',{'data-tooltip':fleet.name||undefined},t('第 {n} 舰队',{n})),h('small',null,t('{n} 艘',{n:fleet.ids.length}))),
            h('span',{className:'paa-source-ships'},...fleet.ids.slice(0,6).map(id=>{const ship=store.info?.ships?.[id],master=store.const?.$ships?.[ship?.api_ship_id],name=master?.api_name||`#${id}`;
              return shipPortrait(h,{name,...V.shipPortrait(store,ship),sparkled:shipPortrait.isSparkled(ship?.api_cond)},{tag:'span',props:{key:id,className:'paa-source-portrait','data-tooltip':name}});
            })),h('span',{className:'paa-fleet-choice-state','data-state':fleet.state,'data-supply':fleet.supplyNeeded||undefined},h('span',{'data-tooltip':fleet.mission||undefined},fleet.mission||t(fleet.displayStatus)),fleet.remaining?h(FleetClock,{end:fleet.returnAt}):null));
        }))),
        h(OverviewQuests,{state:store,questState:store.questState,sourceFleet,onNavigate:onNavigateQuest,disabled:busy,paused}))),
      h('section',{className:'paa-wb-right'},
        h('div',{className:'paa-fleet-heading'},h('div',null,h('h3',null,t('第 {n} 舰队',{n:sourceFleet})),current.name?h('span',{className:'paa-muted'},current.name):null),
          h('div',{className:'paa-fleet-duty','data-state':current.state,'data-supply':current.supplyNeeded||undefined},h('span',null,t(current.displayStatus)),current.mission?h('span',null,current.mission):null,current.remaining?h(FleetClock,{end:current.returnAt,tooltip:current.returnAt?new Date(current.returnAt).toLocaleString(i18n.getLocale()):undefined}):null)),
        h('div',{className:'paa-fleet-status-body'},
        busy?h('div',{className:'paa-fleet-running'},h('span',null,t('正在执行编成')),h('button',{type:'button',className:'paa-wb-apply',ref:stopButtonRef,disabled:stopping,onClick:event=>{if(!stopping)onStop?.(event);}},stopping?t('正在停止…'):t('停止操作'))):null,
        operationFeedback,
        h('div',{className:'paa-fleet-metrics','aria-label':t('舰队状态指标')},
          h('div',{className:'paa-fleet-metric combat'},h('div',{className:'paa-fleet-metric-heading'},h('span',null,t('战斗'))),
            h('div',{className:'paa-fleet-metric-parts'},part(t('速力'),t(reading.speed.valueLabel||'—'),'speed',T.speed(reading.speed),reading.speed.tier||0),
              part(t('制空值'),air?.status==='range'?(air.min===air.max?air.min:`${air.min}–${air.max}`):'—','air',T.air(store,air,null,{current:true})),
              part(t('索敌'),losValue(4),'los',losDetail))),
          h('div',{className:'paa-fleet-metric expedition'},h('span',null,t('远征')),h('div',{className:'paa-fleet-metric-parts'},
            part(t('有闪'),`${reading.expedition.sparkled}/${reading.ships.length}`,'morale',reading.expedition.unknownMorale?t('部分舰娘士气待同步'):t('士气 ≥ 50 计入有闪。')),
            part(t('运输桶'),reading.expedition.drums,'',t('载桶舰：{n} 艘',{n:reading.expedition.carriers})),
            part(t('收益'),reading.bonusPercent!==null?`+${Number(reading.bonusPercent.toFixed(2))}%`:'—','income',reading.bonus?t('基础：+{base}%\n改修：+{improvement}%\n特大发组合：+{synergy}%',{base:Number((reading.bonus.baseRate*100).toFixed(2)),improvement:Number((reading.bonus.improvementRate*100).toFixed(2)),synergy:Number((reading.bonus.synergyRate*100).toFixed(2))}):t('装备资料待同步'))))),
        ...reading.warnings.map(text=>h('p',{key:text,className:'paa-fleet-warning'},t(text))),
        !current.exists?h('div',{className:'paa-fleet-empty'},t('舰队数据待同步')):!reading.ships.length?h('div',{className:'paa-fleet-empty'},t('空舰队')):
          h('div',{className:'paa-wb-ships'},...reading.ships.map((ship,i)=>h('article',{key:ship.id,className:'paa-wb-ship','data-ship-id':ship.id,
            'data-expandable':!busy&&!ship.unknown,onClick:busy||ship.unknown?undefined:event=>{
              const card=event.currentTarget;
              if(detailCardClick(event,card))card.querySelector('.paa-fleet-portrait-toggle')?.click();
            }},
            h('div',{className:'paa-fleet-ship-heading'},h('div',{className:'paa-wb-ship-head'},portrait(ship),h('div',{className:'paa-wb-identity'},h('strong',null,ship.name),h('small',null,`${i===0?t('旗舰'):t('第 {n} 位',{n:i+1})}${ship.unknown?' · '+t('资料待同步'):` · ${t(ship.type)} · Lv.${show(ship.level)}`}`)),
              !ship.unknown?h('div',{className:'paa-fleet-ship-actions'},health(ship),supply(ship)):null),
              !ship.unknown?h('div',{className:'paa-fleet-ship-state'},
                collapse(h,{open:shipDetails[ship.id],id:`paa-fleet-stats-${ship.id}`},h('dl',{className:'paa-fleet-ship-stats','aria-label':t('当前面板属性')},...shipDetailsView.displayCurrentStats(attributeCache.current,store,ship.id,shipDetails[ship.id],ship.stats).map(s=>h('div',{key:s.label},h('dt',null,statIcon.react(React,s.label),t(s.label)),shipDetailsView.value(h,s,t)))))):null),
            h(BadgeRow,{className:'paa-wb-mechanisms',label:t('战斗与远征机制'),'aria-label':t('战斗与远征机制')},...badges(selectBadges('current',ship.badges))),
            h('div',{className:'paa-wb-gears'},...(ship.equipment||[]).map(eq=>h('div',{key:eq.slot,className:'paa-wb-gear',...V.equipmentTooltipProps(eq.id>0&&!eq.item?{name:t('装备资料待同步')}:eq.item),'data-tooltip-focus-only':true,'data-equipment-tooltip-group':eq.item?true:undefined,tabIndex:0},
              h('span',{className:'paa-wb-slot-label'},eq.slot==='ex'?t('增'):eq.slot+1),eq.item?h(EquipmentIcon,{item:eq.item}):h('span',{className:'paa-wb-gear-empty'},eq.id>0?'?':'＋'),
              proficiency.slotName(h,eq.item,eq.id>0?t('装备 #{id}',{id:eq.id}):t('空槽'),
                {className:'paa-wb-gear-name',...(eq.id>0?V.equipmentTooltipProps(eq.item||{name:t('装备资料待同步')}):{})}),
              eq.capacity!==undefined?h('span',{className:'paa-wb-aircraft-count','data-tooltip':t('当前搭载 / 最大搭载')},t('{current} / {max} 架',{current:show(eq.planes),max:show(eq.capacity)})):null)),!ship.unknown&&!ship.expansion?unopenedExpansionSlot(h,t):null))))))));
    page.current=rendered;return rendered;
  };
};
