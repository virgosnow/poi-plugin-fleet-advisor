'use strict';
const {shipClassOptions,classKey}=require('./ship_class_options');
const workbenchModel=require('../workbench/workbench_model');
const portraitModel=require('../../application/models/portrait');
const presentationModel=require('../models/presentation_model');
require('../shared_catalog');
const i18n=require('../../shared/i18n');
const renderShipPortrait=require('./ship_portrait');
const statIcon=require('./stat_icon');
i18n.registerCatalog('ja',{'舰名':'艦名','士气':'士気','状态':'状態','距改造经验':'改装までの経験値','不限':'すべて','更多属性':'その他の能力値',
  '裸装{stat}从高到低':'装備なしの{stat}が高い順','裸装{stat}从低到高':'装備なしの{stat}が低い順','耐久上限':'最大耐久',
  '按舰型排序':'艦型順','按舰型逆序':'艦型の逆順','士气从低到高':'士気の低い順','舰种细类':'艦種の詳細'});
i18n.registerCatalog('zh-TW',{'舰名':'艦名','士气':'士氣','状态':'狀態','距改造经验':'距改造經驗','不限':'不限','更多属性':'更多屬性',
  '裸装{stat}从高到低':'裸裝{stat}由高到低','裸装{stat}从低到高':'裸裝{stat}由低到高','耐久上限':'耐久上限',
  '按舰型排序':'依艦型排序','按舰型逆序':'依艦型反向排序','士气从低到高':'士氣從低到高','舰种细类':'艦種細類'});
const SHIP_GROUPS=[['destroyer','驱逐',[2]],['coastal','海防',[1]],['cruiser','巡洋舰',[3,4,5,6,21]],['battleship','战舰',[8,9,10,12]],['carrier','空母',[7,11,18]],['submarine','潜艇',[13,14]],['other','辅助舰',[16,17,19,20,22]]];
const PANEL_COLUMNS={hp:'耐久',firePower:'火力',torpedo:'雷装',antiAir:'对空',armor:'装甲',asw:'对潜',scout:'索敌',evasion:'回避',luck:'运'};
const panelKeys=Object.keys(PANEL_COLUMNS);
// Rank controls visibility only. Keep the same left-to-right order at every width.
const panelPriority={
  all:['firePower','torpedo','antiAir','asw','scout','armor','hp','evasion','luck'],
  destroyer:['torpedo','asw','firePower','antiAir','luck','scout','evasion'],
  coastal:['asw','evasion','hp','armor','antiAir','scout','luck'],
  cruiser:['firePower','torpedo','scout','antiAir','armor','asw'],
  battleship:['firePower','armor','hp','antiAir','scout','luck'],
  carrier:['antiAir','scout','firePower','hp','armor','evasion','asw'],
  submarine:['torpedo','luck','evasion','hp','armor','scout'],
  other:['scout','asw','antiAir','armor','hp','evasion']
};
function panelRanks(group,sort){
  const ranked=panelPriority[group]||panelPriority.all;
  const active=sort.split('-')[0];
  const keys=[...new Set([...(panelKeys.includes(active)?[active]:[]),...ranked,...panelPriority.all])];
  return Object.fromEntries(keys.map((key,index)=>[key,index+1]));
}
const ROW_STEP=57,WINDOW_SIZE=20,OVERSCAN=4;
const shipGroup=type=>SHIP_GROUPS.find(group=>group[2].includes(Number(type)))?.[0]||'other';
function matchesType(row,filter){
  if(filter==='all')return true;
  if(!filter.startsWith('type:'))return shipGroup(row.typeId)===filter;
  const type='type:'+row.typeId;
  return filter===type||filter===type+':'+classKey(row.typeId,row.classId);
}
function compareShipRows(a,b,sort='level-desc'){
  if(sort==='level-asc')return a.level-b.level||a.id-b.id;
  const byLevel=b.level-a.level||a.id-b.id;
  if(sort==='name'||sort==='name-desc'){
    // The game's ship order uses api_sort_id, including the remodel form.
    const knownA=Number.isSafeInteger(a.sortId)&&a.sortId>0,knownB=Number.isSafeInteger(b.sortId)&&b.sortId>0;
    if(!knownA||!knownB)return Number(knownB)-Number(knownA)||byLevel;
    return (sort==='name'?a.sortId-b.sortId:b.sortId-a.sortId)||byLevel;
  }
  if(sort==='level-desc')return byLevel;
  const key=sort.split('-')[0],label=PANEL_COLUMNS[key];
  const x=key==='morale'?a.cond:a.bare?.[label],y=key==='morale'?b.cond:b.bare?.[label];
  if(!Number.isFinite(x)||!Number.isFinite(y))return Number(Number.isFinite(y))-Number(Number.isFinite(x))||byLevel;
  return (sort.endsWith('-asc')?x-y:y-x)||byLevel;
}
const matchesLock=(store,id,filter)=>filter==='all'||(store?.info?.ships?.[id]?.api_locked!=null&&
  Number(store.info.ships[id].api_locked)===(filter==='locked'?1:filter==='unlocked'?0:-1));
function nextRemodel(master,ship){
  const next=Number(master?.api_aftershipid),level=Number(master?.api_afterlv);
  return master?.api_aftershipid==null?'改造等级待确认':next<=0?'无后续改造':Number.isFinite(level)&&level>0?
    `下一改造 Lv.${level}${Number(ship?.api_lv)>=level?'（已达）':''}`:'改造等级待确认';
}
function currentStatus(ship,row){
  if(row.unavailable)return row.unavailable;
  const hp=Number(ship?.api_nowhp),max=Number(ship?.api_maxhp);
  if(Number.isFinite(hp)&&max>0&&hp<max){const ratio=hp/max;return ratio<=.25?'大破':ratio<=.5?'中破':ratio<=.75?'小破':'轻伤';}
  if(Number.isFinite(Number(ship?.api_cond))&&Number(ship.api_cond)<40)return '疲劳';
  return row.fleet?`第 ${row.fleet} 舰队`:'待命';
}

// Shared by normal sorties, expeditions and practice. State, candidate
// selection and the action applied to a pick stay with the owning page.
function createShipPicker(React){
  const h=React.createElement;
  function PanelToggle({disabled,ranks,setShipSort}){
    const [expanded,setExpanded]=React.useState(false),trigger=React.useRef(null);
    const close=()=>{setExpanded(false);trigger.current?.focus();};
    return h('div',{className:'paa-ship-more',
      onBlur:e=>{if(!e.currentTarget.contains(e.relatedTarget))setExpanded(false);},
      onKeyDown:e=>{if(expanded&&e.key==='Escape'){e.stopPropagation();close();}}},
      h('button',{type:'button',className:'paa-ship-expand',ref:trigger,disabled,'aria-expanded':expanded,
        onClick:()=>setExpanded(value=>!value)},i18n.t('更多属性'),
        h('svg',{width:12,height:12,viewBox:'0 0 12 12',fill:'none',stroke:'currentColor',strokeWidth:1.4,'aria-hidden':true},
          h('path',{d:expanded?'M2 8l4-4 4 4':'M2 4l4 4 4-4'}))),
      expanded?h('div',{className:'paa-ship-options'},...panelKeys.filter(key=>ranks[key]>4).map(key=>
        h('button',{type:'button',key,disabled,'data-rank':ranks[key],
          'aria-label':i18n.t('裸装{stat}从高到低',{stat:i18n.t(key==='hp'?'耐久上限':PANEL_COLUMNS[key])}),
          onClick:()=>{close();setShipSort(key+'-desc');}},i18n.t(PANEL_COLUMNS[key])))):null);
  }
  // Scrolling must update this child alone: the owning workbench also derives
  // fleet, route, combat and candidate data during its render.
  function ShipPickerList({rows,store,kind,disabled,onPick,listRef,resetKey,shipSort,ranks}){
    const [start,setStart]=React.useState(0),pending=React.useRef(null),portraitCache=React.useRef(null);
    const graphs=store?.const?.$shipgraph,server=store?.info?.server?.ip;
    if(!portraitCache.current||portraitCache.current.graphs!==graphs||portraitCache.current.server!==server||portraitCache.current.rows!==rows)
      portraitCache.current={graphs,server,rows,graphIndex:Array.isArray(graphs)?new Map(graphs.filter(Boolean).map(g=>[Number(g.api_id),g])):null,urls:new Map()};
    const placementEffect=React.useLayoutEffect||React.useEffect;
    placementEffect(()=>{if(listRef?.current)listRef.current.scrollTop=0;pending.current=null;setStart(0);},[resetKey]);
    placementEffect(()=>{if(pending.current==null)return;listRef?.current?.querySelector(`[data-ship-index="${pending.current}"]`)?.focus();pending.current=null;},[start]);
    const t=i18n.t,knownTypes=workbenchModel.TYPES;
    const displayType=(id,label)=>Object.hasOwn(knownTypes,Number(id))?t(label):store?.const?.$shipTypes?.[id]?.api_name===label?label:t(label);
    const localStatus=value=>{
      const fleet=/^第 (\d+) 舰队$/.exec(value||'');
      if(fleet)return t('第 {n} 舰队',{n:fleet[1]});
      const remodel=/^下一改造 Lv\.(\d+)(（已达）)?$/.exec(value||'');
      if(remodel)return t('下一改造 Lv.{level}{achieved}',{level:remodel[1],achieved:remodel[2]?t('（已达）'):''});
      return t(value);
    };
    const {shipPortrait,damageState}=portraitModel;
    const portrait=row=>{const ship=store?.info?.ships?.[row.id],key=`${ship?.api_ship_id}:${damageState(ship)||'normal'}`,cache=portraitCache.current;
      if(!cache.urls.has(key))cache.urls.set(key,shipPortrait(store,ship,undefined,cache.graphIndex,presentationModel.portraitUrl));
      const image=cache.urls.get(key);return renderShipPortrait(h,{name:row.name,...image,portrait:image.portrait||row.portrait,sparkled:renderShipPortrait.isSparkled(ship?.api_cond)},
        {props:{className:'paa-wb-portrait'},lazy:true});};
    const first=Math.min(start,Math.max(0,rows.length-WINDOW_SIZE)),end=Math.min(rows.length,first+WINDOW_SIZE);
    const windowStart=top=>Math.min(Math.max(0,Math.floor(top/ROW_STEP)-OVERSCAN),Math.max(0,rows.length-WINDOW_SIZE));
    const keys=e=>{if(e.key!=='Tab')return;const current=e.target.closest?.('button[data-ship-index]');if(!current)return;
      let next=Number(current.dataset.shipIndex)+(e.shiftKey?-1:1);
      while(next>=0&&next<rows.length&&(disabled||rows[next].unavailable))next+=e.shiftKey?-1:1;
      if(next<0||next>=rows.length||next>=first&&next<end)return;
      e.preventDefault();pending.current=next;const top=Math.max(0,(next-(e.shiftKey?0:4))*ROW_STEP);
      e.currentTarget.scrollTop=top;setStart(windowStart(top));
    };
    return h('div',{className:'paa-wb-popup-list','aria-label':t('舰娘列表'),ref:listRef,
      onScroll:e=>setStart(windowStart(e.currentTarget.scrollTop)),onKeyDown:keys},
      first?h('div',{'aria-hidden':true,style:{height:first*ROW_STEP}}):null,...rows.slice(first,end).map((row,offset)=>{
      const ship=store?.info?.ships?.[row.id],master=store?.const?.$ships?.[ship?.api_ship_id];
      const detail=row.unavailable||(kind==='practice'?nextRemodel(master,ship):currentStatus(ship,row));
      const exp=kind==='practice'&&shipSort?.startsWith('remodel-exp')&&!row.unavailable?
        (row.remodelExperience?.status==='remaining'?t('还需 {value} 经验',{value:row.remodelExperience.remaining.toLocaleString()}):row.remodelExperience?.status==='unknown'?t('经验待确认'):''):'';
      const cond=row.cond??ship?.api_cond;
      return h('button',{key:row.id,type:'button','data-ship-index':first+offset,disabled:disabled||!!row.unavailable,onClick:()=>onPick(row)},
        h('span',{className:'paa-ship-candidate'},portrait(row),h('span',null,h('strong',null,row.name),h('small',null,displayType(master?.api_stype,row.type)))),
        h('span',{className:'paa-ship-level'},'Lv.'+row.level),
        kind!=='practice'?h('span',{className:'paa-ship-cond'},Number.isFinite(cond)?String(cond):'—'):null,
        h('span',{className:'paa-ship-attributes'},...panelKeys.map(key=>{
          const label=PANEL_COLUMNS[key],value=row.bare?.[label]??'—';
          return h('span',{key,'data-stat':key,'data-rank':ranks[key],'data-active':shipSort.startsWith(key+'-'),'aria-label':t(label)+' '+value},value);
        })),
        h('small',{className:'paa-ship-detail'},localStatus(detail),exp?h('span',null,exp):null));
    }),end<rows.length?h('div',{'aria-hidden':true,style:{height:(rows.length-end)*ROW_STEP}}):null,
      !rows.length?h('p',{className:'paa-muted'},t('没有匹配舰娘，请调整筛选或搜索。')):null);
  }
  return function ShipPicker({index,rows=[],search,setSearch,shipLock,setShipLock,shipType='all',setShipType,
    shipSort='level-desc',setShipSort,replacementType,replacementTypeLabel,disabled,onClose,onPick,listRef,store,kind}){
    const t=i18n.t,knownTypes=workbenchModel.TYPES;
    const displayType=(id,label)=>Object.hasOwn(knownTypes,Number(id))?t(label):store?.const?.$shipTypes?.[id]?.api_name===label?label:t(label);
    const exact=shipType.startsWith('type:')?Number(shipType.split(':')[1]):null;
    const group=exact===null?shipType:shipGroup(exact);
    const ranks=panelRanks(group,shipSort);
    const types=SHIP_GROUPS.find(([key])=>key===group)?.[2]||[];
    const typeLabel=id=>knownTypes[id]||store?.const?.$shipTypes?.[id]?.api_name||(id===replacementType?replacementTypeLabel:null);
    // The game's stype table also contains unused entries such as 12.
    const subtypes=types.filter(id=>Object.hasOwn(knownTypes,id));
    if(replacementType!=null&&shipGroup(replacementType)===group&&!subtypes.includes(replacementType))subtypes.push(replacementType);
    const classes=types.length===1?shipClassOptions(store,types[0],i18n.getLocale()):[];
    const choices=classes.length?classes:subtypes.length>1?subtypes.map(id=>['type:'+id,displayType(id,typeLabel(id))]):[];
    const filter=(key,label,pressed,choose)=>h('button',{key,type:'button',disabled,'aria-pressed':pressed,onClick:()=>choose(key)},label);
    const sortHeader=(label,first,second,firstHint,secondHint,params)=>{
      const active=shipSort===first||shipSort===second,reverse=shipSort===first;
      const ascending=shipSort==='name'||shipSort==='remodel-exp'||shipSort.endsWith('-asc');
      const hint=t(reverse?secondHint:firstHint,params);
      return h('button',{key:first,type:'button',disabled,'data-sort':first,'data-rank':ranks[first.split('-')[0]],'aria-pressed':active,'aria-label':hint,
        onClick:()=>setShipSort(reverse?second:first)},statIcon.react(React,label),t(label),
        active?h('svg',{className:'paa-ship-sort-arrow',width:7,height:10,viewBox:'0 0 7 10',fill:'none',
          stroke:'currentColor',strokeWidth:1.4,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
          h('path',{d:ascending?'M3.5 9V1M1 3.5 3.5 1 6 3.5':'M3.5 1V9M1 6.5 3.5 9 6 6.5'})):null);
    };
    return h('div',{className:'paa-wb-popup-shade','data-picker':'ship',onClick:onClose},
      h('section',{className:'paa-wb-popup','data-picker':'ship','data-practice':kind==='practice',role:'dialog','aria-modal':true,
        'aria-label':t('替换舰娘'),onClick:e=>e.stopPropagation(),onKeyDown:e=>{if(e.key==='Escape'){e.stopPropagation();onClose?.();}}},
        h('header',{className:'paa-picker-head'},h('h3',null,t('第 {n} 位 · 选择舰娘',{n:index+1})),
          h('span',{className:'paa-ship-picker-count','aria-live':'polite'},t('{n} 艘',{n:rows.length})),
          h(PanelToggle,{disabled,ranks,setShipSort}),
          h('button',{type:'button',onClick:onClose,'aria-label':t('关闭')},'×')),
        h('div',{className:'paa-ship-tools'},
          h('div',{className:'paa-picker-search'},
            h('svg',{width:15,height:15,viewBox:'0 0 16 16',fill:'none',stroke:'currentColor',strokeWidth:1.5,'aria-hidden':true},
              h('circle',{cx:6.6,cy:6.6,r:4.8}),h('path',{d:'M10 10l4 4'})),
            h('input',{autoFocus:true,type:'search',value:search,disabled,'aria-label':t('搜索候选'),placeholder:t('舰名 / 舰种 / ID'),onChange:e=>setSearch(e.target.value)})),
          h('div',{className:'paa-ship-lock',role:'group','aria-label':t('锁定筛选')},
            ...[['all','全部'],['locked','已锁定'],['unlocked','未锁定']].map(([key,label])=>filter(key,t(label),shipLock===key,setShipLock)))),
        h('div',{className:'paa-picker-toolbar','data-compact':true},
          h('div',{className:'paa-picker-group-row',role:'group','aria-label':t('舰种筛选')},
            ...[['all','全部'],...SHIP_GROUPS].map(([key,label])=>filter(key,t(label),group===key,setShipType)))),
        choices.length?h('div',{className:'paa-picker-subcategories','data-classes':classes.length>0,role:'group','aria-label':t('舰种细类')},
          filter(group,t('不限'),!choices.some(([key])=>shipType===key),setShipType),
          ...choices.map(([key,label])=>filter(key,label,shipType===key,setShipType))):null,
        h('div',{className:'paa-ship-columns',role:'group','aria-label':t('排序方式')},
          sortHeader('舰名','name','name-desc','按舰型排序','按舰型逆序'),
          sortHeader('等级','level-desc','level-asc','等级从高到低','等级从低到高'),
          kind!=='practice'?sortHeader('士气','morale-desc','morale-asc','士气从高到低','士气从低到高'):null,
          h('div',{className:'paa-ship-attributes'},...panelKeys.map(key=>sortHeader(PANEL_COLUMNS[key],key+'-desc',key+'-asc',
            '裸装{stat}从高到低','裸装{stat}从低到高',{stat:t(key==='hp'?'耐久上限':PANEL_COLUMNS[key])}))),
          kind==='practice'?sortHeader('距改造经验','remodel-exp','remodel-exp-desc','距改造经验由少到多','距改造经验由多到少'):
            h('span',null,t('状态'))),
        h(ShipPickerList,{rows,store,kind,disabled,onPick,listRef,shipSort,ranks,resetKey:JSON.stringify([index,search,shipType,shipLock,shipSort])})));
  };
}
module.exports=createShipPicker;
module.exports.SHIP_GROUPS=SHIP_GROUPS;
module.exports.shipGroup=shipGroup;
module.exports.matchesType=matchesType;
module.exports.compareShipRows=compareShipRows;
module.exports.matchesLock=matchesLock;
module.exports.nextRemodel=nextRemodel;
module.exports.currentStatus=currentStatus;
