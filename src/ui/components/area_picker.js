'use strict';
require('../shared_catalog');
const i18n=require('../../shared/i18n');
const REGIONS=['','镇守府海域','南西诸岛海域','北方海域','西方海域','南方海域','中部海域','南西海域'];
const REGION_ORDER=new Map([1,2,3,7,4,5,6].map((world,index)=>[world,index]));
const {missionSummary,referenceIncome,ITEM_ORDERS,ITEMS,itemExpectation}=require('../expedition/expedition_model');
const statusText=require('../expedition/status_text');
const {engagement}=require('../expedition/engagement_display');
const usePickerToggle=require('./picker_hover');
const {panelWidth,panelOffset,pickerPlacement}=require('./picker_placement');
const {INCOME_ORDERS,MISSION_REGIONS,missionRegions,filterMissions,sortMissions}=require('../../application/mission_catalog');
function groups(maps){
  const rows=new Map();
  for(const map of maps){
    const match=/^(\d+)-(\d+)$/.exec(map.area);if(!match)continue;
    const world=Number(match[1]);if(!rows.has(world))rows.set(world,[]);
    rows.get(world).push(map);
  }
  return [...rows].sort(([a],[b])=>(REGION_ORDER.get(a)??REGION_ORDER.size)-(REGION_ORDER.get(b)??REGION_ORDER.size)||a-b).map(([world,maps])=>({world,name:REGIONS[world]||`第 ${world} 海域`,
    maps:maps.slice().sort((a,b)=>Number(a.area.split('-')[1])-Number(b.area.split('-')[1]))}));
}
module.exports=function createAreaPicker(React){
  const Dropdown=require('./dropdown')(React);
  const h=React.createElement,placementEffect=React.useLayoutEffect||React.useEffect,ResourceIcon=require('./resource_icon')(React);
  const rewardIcon=(name,isResource=false)=>h('span',{key:name,className:'paa-mission-reward-icon','data-tooltip':isResource?i18n.t(name):name,'aria-label':isResource?i18n.t(name):name},h(ResourceIcon,{name,size:14}));
  const sortOption=(key,label,resource)=>{
    const icon=resource?h(ResourceIcon,{name:resource,itemId:ITEM_ORDERS[key],size:16}):
      h('svg',{'aria-hidden':true,viewBox:'0 0 20 20',width:16,height:16,fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round'},
        key==='number'?h('path',{d:'M8 3 5 17M15 3l-3 14M3 7h15M2 13h15'}):h('circle',{cx:7,cy:10,r:5.7}),
        key==='number'?null:h('path',{d:'M7 6.5V10l2 1.5 '+(key==='short'?'M16 16V4m-2.5 2.5L16 4l2.5 2.5':'M16 4v12m-2.5-2.5L16 16l2.5-2.5')}));
    return [key,h('span',{className:'paa-mission-sort-label'},icon,h('span',null,label))];
  };
  return function AreaPicker({maps=[],missions=[],kind='normal',value,onChange,mapMasters={},missionMasters={},missionProgress={},fleets=[],useItems={},disabled=false,hidden=false}){
    const t=i18n.t;
    const expedition=kind==='expedition',label=expedition?'远征':'海域';
    const [open,setOpen]=React.useState(false),trigger=React.useRef(null),dialog=React.useRef(null),anchor=React.useRef(null),pointerInside=React.useRef(false);
    const [query,setQuery]=React.useState(''),[order,setOrder]=React.useState('number'),[region,setRegion]=React.useState('all');
    const editingSearch=React.useRef(false);
    const itemId=ITEM_ORDERS[order],hourlyName=ITEMS[itemId]||INCOME_ORDERS[order];
    const picker=usePickerToggle(React,{enabled:!disabled&&!hidden,open,anchor,onOpen:()=>setOpen(true),
      onClose:()=>{editingSearch.current=false;setOpen(false);},
      shouldHoldOpen:()=>editingSearch.current&&anchor.current?.ownerDocument?.activeElement===dialog.current?.querySelector('input[type=search]')});
    const close=()=>{editingSearch.current=false;picker.dismiss();setOpen(false);trigger.current?.focus();};
    React.useEffect(()=>{if(disabled||hidden){editingSearch.current=false;picker.dismiss();setOpen(false);}},[disabled,hidden]);
    placementEffect(()=>{
      if(!open||disabled||hidden)return;
      const panel=dialog.current,root=anchor.current,doc=root.ownerDocument,win=doc.defaultView;
      // Stay below the trigger, but shift horizontally and scroll inside on small hosts.
      const place=()=>{
        const {rect:r,width,left}=pickerPlacement(root,doc.documentElement.clientWidth);
        panel.style.width=`${width}px`;
        panel.style.left=`${left}px`;
        panel.style.maxHeight=`${Math.max(100,Math.min(expedition?400:320,doc.documentElement.clientHeight-r.bottom-18))}px`;
      };
      const outside=e=>{if(e.type==='focusin'&&pointerInside.current)return;if(!root.contains(e.target)){picker.dismiss();setOpen(false);}};
      const pointerDown=e=>{pointerInside.current=root.contains(e.target);outside(e);};
      const pointerEnd=()=>{pointerInside.current=false;};
      const escape=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}};
      place();
      const selected=panel.querySelector('[aria-current=true]')||panel.querySelector('.paa-area-maps button');
      if(!picker.isHover())(expedition?panel.querySelector('input[type=search]'):selected)?.focus({preventScroll:true});
      const list=panel.querySelector('.paa-area-regions');
      if(selected&&list)list.scrollTop+=selected.getBoundingClientRect().top-list.getBoundingClientRect().top-30;
      const tabs=panel.querySelector('.paa-mission-area-tabs');
      const wheel=e=>{
        if(e.defaultPrevented||e.ctrlKey||e.shiftKey||e.deltaX||!e.deltaY||tabs.scrollWidth<=tabs.clientWidth)return;
        const step=e.deltaMode===1?16:e.deltaMode===2?tabs.clientWidth:1;
        const left=Math.max(0,Math.min(tabs.scrollWidth-tabs.clientWidth,tabs.scrollLeft+e.deltaY*step));
        if(left===tabs.scrollLeft)return;
        e.preventDefault();tabs.scrollLeft=left;
      };
      // A native non-passive listener lets the strip consume vertical wheel input.
      tabs?.addEventListener('wheel',wheel,{passive:false});
      doc.addEventListener('pointerdown',pointerDown,true);doc.addEventListener('pointerup',pointerEnd,true);doc.addEventListener('pointercancel',pointerEnd,true);doc.addEventListener('focusin',outside,true);doc.addEventListener('keydown',escape);win.addEventListener('resize',place);doc.addEventListener('scroll',place,true);
      return ()=>{tabs?.removeEventListener('wheel',wheel);pointerInside.current=false;doc.removeEventListener('pointerdown',pointerDown,true);doc.removeEventListener('pointerup',pointerEnd,true);doc.removeEventListener('pointercancel',pointerEnd,true);doc.removeEventListener('focusin',outside,true);doc.removeEventListener('keydown',escape);win.removeEventListener('resize',place);doc.removeEventListener('scroll',place,true);};
    },[open,disabled,hidden]);
    React.useEffect(()=>{const list=dialog.current?.querySelector('.paa-area-regions');if(list)list.scrollTop=0;},[query,order,region]);
    i18n.useLocale(React);
    const keys=e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}
    };
    const catalog=expedition?missions:maps.map(map=>({...map,name:map.name||mapMasters?.[Number(map.area.replace('-',''))]?.api_name||''}));
    const id=entry=>expedition?entry.missionId:entry.area,selected=catalog.find(m=>id(m)===value);
    const summaries=new Map();
    const brief=entry=>{
      if(!summaries.has(entry.missionId)){
        const summary=missionSummary(entry,missionMasters[entry.missionId],useItems,missionProgress,fleets);
        if(itemId)summary.itemHourly=itemExpectation(missionMasters[entry.missionId],itemId,entry.missionId);
        else summary.income=referenceIncome(entry.missionId);
        summaries.set(entry.missionId,summary);
      }
      return summaries.get(entry.missionId);
    };
    const visible=expedition?sortMissions(filterMissions(catalog,brief,{query,region,masters:missionMasters}),brief,order):
      region==='all'?catalog:catalog.filter(map=>map.area.startsWith(`${region}-`));
    const duration=summary=>{const n=summary.minutes;if(!Number.isFinite(n)||n<=0)return '—';const h=Math.floor(n/60),m=n%60;return h&&m?t('{h}时{m}分',{h,m}):h?t('{h}时',{h}):t('{m}分',{m});};
    const statusIcon=(summary,showFleet=false)=>summary.status==='running'&&showFleet?
      h('span',{className:'paa-mission-running-fleet','data-state':'running','aria-label':statusText(summary)},t('{n}队',{n:summary.runningFleets.join('/')})):
      h('span',{className:'paa-mission-state','data-state':summary.status,'aria-label':statusText(summary)},
      h('svg',{viewBox:'0 0 16 16',width:12,height:12,'aria-hidden':true,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round'},
        summary.status==='locked'?[h('rect',{key:'lock',x:3.5,y:7,width:9,height:6.5,rx:1.5}),h('path',{key:'shackle',d:'M5.5 7V5a2.5 2.5 0 0 1 5 0v2'})]:
        summary.status==='completed'?h('path',{d:'m3 8 3 3 7-7'}):summary.status==='running'?[h('circle',{key:'circle',cx:8,cy:8,r:5.5}),h('path',{key:'hands',d:'M8 4v4l3 2'})]:
          summary.status==='incomplete'?h('circle',{cx:8,cy:8,r:4.5}):h('path',{d:'M4 8h8'})));
    const monthBadge=summary=>summary.monthly?h('span',{className:'paa-mission-monthly','aria-label':t('月度远征')},t('月')):null;
    const rewardIcons=summary=>h('span',{className:'paa-mission-rewards','aria-label':summary.rewards.map(r=>Object.hasOwn(r,'amount')?t(r.name):r.name).join('、')},
      ...summary.rewards.map(r=>rewardIcon(r.name,Object.hasOwn(r,'amount'))),!summary.rewards.length?h('span',null,'—'):null);
    const selectedBrief=expedition&&selected?brief(selected):null;
    const option=entry=>{
      const summary=expedition?brief(entry):null;
      const combat=summary?engagement(entry.missionId):null;
      const hourly=itemId?summary?.itemHourly:summary?.income?.hourly?.[hourlyName];
      const precision=itemId?100:10;
      return h('button',{key:id(entry),type:'button',
        'aria-current':id(entry)===value?'true':undefined,'aria-label':`${id(entry)}${entry.name?' '+entry.name:''}${combat?.short?'，'+combat.label:''}${summary?.status==='running'?'，'+statusText(summary):''}`,
        'data-monthly':summary?.monthly||undefined,'data-completion':summary?.completion,
        onClick:()=>{if(disabled||hidden)return;if(id(entry)!==value)onChange(id(entry));close();}},
        ...(summary?[h('strong',{className:'paa-mission-option-number'},summary.number),
          h('span',{className:'paa-mission-name-group'},h('span',{className:'paa-mission-option-name'},summary.name),
            combat?.short?h('span',{className:'paa-mission-engagement','data-type':combat.type,'aria-hidden':true},combat.short):null),
          hourlyName?h('span',{className:'paa-mission-hourly','data-negative':hourly<0||undefined},
            rewardIcon(hourlyName,true),h('span',null,Number.isFinite(hourly)?
              t('{n}/时',{n:Math.round(hourly*precision)/precision}):'—')):rewardIcons(summary),
          h('span',{className:'paa-mission-duration'},duration(summary)),
          h('span',{className:'paa-mission-option-state'},monthBadge(summary),statusIcon(summary,true),
            summary.completion==='locked'?h('small',{className:'paa-mission-locked-label'},t('未解锁')):null)]:
          [h('strong',null,id(entry)),entry.name?h('small',null,entry.name):null]));
    };
    return h('div',{className:'paa-area-picker','data-kind':kind},
      h('div',{className:'paa-area-anchor',ref:anchor,onKeyDown:keys,onClickCapture:picker.guardClick,onPointerEnter:picker.enter,onPointerLeave:picker.leave},
      h('button',{type:'button',ref:trigger,className:'paa-area-trigger',disabled,
        'aria-label':t(label),'aria-description':selectedBrief?statusText(selectedBrief):undefined,'aria-haspopup':'dialog','aria-expanded':open&&!disabled&&!hidden,onClick:()=>{if(!disabled&&!hidden)picker.click();}},
        h('span',{className:'paa-picker-title'},t(label)),
        h('strong',null,selectedBrief?.number||value),h('span',{className:'paa-area-name'},selectedBrief?.name||selected?.name||t('选择{label}',{label:t(label)})),
        selectedBrief?h('span',{className:'paa-mission-option-state paa-mission-selected-state'},monthBadge(selectedBrief),statusIcon(selectedBrief)):null,
        h('span',{className:'paa-area-chevron','aria-hidden':true})),
      open&&!disabled&&!hidden?h('section',{ref:dialog,className:'paa-area-panel',role:'dialog','aria-label':t('选择{label}',{label:t(label)}),onKeyDown:keys,
          onKeyDownCapture:picker.engageKeyboard,onPointerDownCapture:picker.engagePointer,'data-kind':kind},
          expedition?h('div',{className:'paa-mission-controls'},h('div',{className:'paa-mission-search'},h('input',{type:'search','aria-label':t('搜索远征'),placeholder:t('编号 / 名称 / 资源'),value:query,
            onPointerDown:()=>{editingSearch.current=true;},onCompositionStart:()=>{editingSearch.current=true;},
            onBlur:()=>{editingSearch.current=false;},onChange:e=>{editingSearch.current=true;setQuery(e.target.value);}}),
            query?h('button',{type:'button',className:'paa-mission-search-reset','aria-label':t('清空搜索'),onClick:()=>setQuery('')},'×'):null),
            h(Dropdown,{'aria-label':t('远征排序'),value:order,onChange:setOrder,
              options:[sortOption('number',t('编号顺序')),sortOption('short',t('时长：短到长')),sortOption('long',t('时长：长到短')),
                ...Object.entries(INCOME_ORDERS).map(([key,name])=>sortOption(key,t('{name}净收益/时',{name:t(name)}),name)),
                ...Object.entries(ITEM_ORDERS).map(([key,id])=>sortOption(key,t('{name}/时',{name:t(ITEMS[id])}),ITEMS[id]))]})):null,
          expedition?h('div',{className:'paa-mission-area-tabs',role:'group','aria-label':t('筛选远征海域')},
            ...[{key:'all',name:'全海域'},...missionRegions(catalog,missionMasters)].map(item=>h('button',{
              type:'button',key:item.key,'aria-pressed':region===item.key,'aria-label':item.key==='all'?t('全海域'):t('{region}海域{startNote}',{region:t(item.name),startNote:item.start?t('，远征从 {n} 号开始',{n:item.start}):''}),
              onClick:()=>setRegion(item.key)},t(item.name),item.start?h('span',{className:'paa-mission-area-number','aria-hidden':true},`（${item.start}~）`):null))):null,
          !expedition?h('div',{className:'paa-mission-area-tabs paa-map-area-tabs',role:'group','aria-label':t('筛选海域')},
            h('button',{type:'button','aria-pressed':region==='all','aria-label':t('全海域'),onClick:()=>setRegion('all')},t('全海域')),
            ...groups(catalog).map(group=>h('button',{type:'button',key:group.world,'aria-pressed':region===String(group.world),
              'aria-label':REGIONS[group.world]?t(group.name):t('第 {n} 海域',{n:group.world}),onClick:()=>setRegion(String(group.world))},
              MISSION_REGIONS[group.world]?t(MISSION_REGIONS[group.world]):String(group.world),
              h('span',{className:'paa-mission-area-number','aria-hidden':true},`（${group.world}-X）`)))):null,
          expedition&&!Object.keys(missionProgress?.records||{}).length?h('div',{className:'paa-mission-filter-meta','aria-live':'polite'},t('待同步')):null,
          h('div',{className:'paa-area-regions'},expedition?h('div',{className:'paa-area-maps paa-mission-list'},...visible.map(option)):groups(visible).map(group=>h('section',{key:group.world,className:'paa-area-region','aria-label':REGIONS[group.world]?t(group.name):t('第 {n} 海域',{n:group.world})},
            region==='all'?h('h4',null,h('span',null,group.world),REGIONS[group.world]?t(group.name):t('第 {n} 海域',{n:group.world})):null,
            h('div',{className:'paa-area-maps'},...group.maps.map(option)))),
            !catalog.length?h('p',{className:'paa-muted'},t('{label}资料正在载入，请稍后重试。',{label:t(label)})):!visible.length?h('p',{className:'paa-muted'},t(expedition?'没有符合条件的远征':'没有符合条件的海域')):null)):null));
  };
};
module.exports.groups=groups;
module.exports.sortMissions=sortMissions;
module.exports.missionSummary=missionSummary;
module.exports.filterMissions=filterMissions;
module.exports.missionRegions=missionRegions;
module.exports.panelWidth=panelWidth;
module.exports.panelOffset=panelOffset;
