'use strict';
require('../shared_catalog');
require('../i18n/equipment_picker');
const {t}=require('../../shared/i18n');
const blueBonus=require('../models/equipment_blue_bonus');
const {label:equipmentType}=require('../i18n/equipment_types');
const {retain}=require('./retained_view');

const GROUPS=[
  ['air','航空',[1,2,3,12]],
  ['gun','炮装',[4,5,6]],
  ['torpedo','水雷／对潜',[7,8]],
  ['support','辅助',[9,10,11,13,14]],
];
const STATS={
  fire:['火力','api_houg'],torpedo:['雷装','api_raig'],bomb:['爆装','api_baku'],aa:['对空','api_tyku'],
  asw:['对潜','api_tais'],los:['索敌','api_saku'],armor:['装甲','api_souk'],accuracy:['命中','api_houm'],
  evasion:['回避','api_houk'],range:['航程','api_distance'],
};
const LAYOUTS={
  general:['常用属性',['fire','torpedo','aa','accuracy','asw']],
  air:['航空属性',['aa','bomb','asw','los','range']],
  support:['辅助属性',['los','armor','evasion','accuracy','asw']],
};
const ROW_HEIGHT=44,HEADER_HEIGHT=34,WINDOW_SIZE=20,OVERSCAN=4;
const groupForCategory=id=>GROUPS.find(group=>group[2].includes(Number(id)))?.[0]||'all';
const filterRows=(rows,group,category)=>rows.filter(row=>(group==='all'||groupForCategory(row.categoryId)===group)&&
  (category==='all'||String(row.categoryId)===String(category)));
const labelFor=key=>key==='name'?'装备':key==='count'?'可用':STATS[key][0];
const amount=value=>Number.isFinite(Number(value))?Number(value):0;
const rounded=value=>Number(value.toFixed(1));
const signed=value=>value>0?'+'+value:String(value);
const count=row=>row.count??1;
function statValue(row,key,store){
  const master=store?.const?.$equips?.[row.masterId];
  // Interceptors use these two fields for anti-bomber and interception.
  if(Number(master?.api_type?.[2])===48&&['accuracy','evasion'].includes(key))return 0;
  const base=amount(master?.[STATS[key]?.[1]]);
  return base+(key==='accuracy'&&row.gunFit?.known?amount(row.gunFit.delta):0);
}
function statCell(row,key,store,blue){
  const bonus=blue?.values.find(stat=>stat.label===STATS[key][0])?.value||0;
  const fit=key==='accuracy'&&row.gunFit?.known?rounded(amount(row.gunFit.delta)):0;
  return {total:rounded(statValue(row,key,store)+bonus),bonus,fit};
}
function sortedRows(rows,sort,store,blueFor){
  const [key,direction]=sort.split(':');
  if(key==='default'||key!=='name'&&key!=='count'&&!STATS[key])return rows;
  const order=direction==='asc'?1:-1;
  if(key==='name')return rows.slice().sort((a,b)=>order*a.name.localeCompare(b.name,'ja'));
  return rows.map(row=>({row,value:key==='count'?count(row):statCell(row,key,store,blueFor(row)).total}))
    .sort((a,b)=>order*(a.value-b.value)).map(entry=>entry.row);
}
function shownStats(keys,sortKey,width){
  const limit=width>625?keys.length:width>515?4:width>435?3:width>345?2:1;
  const shown=keys.slice(0,limit);
  if(keys.indexOf(sortKey)>=limit)shown[limit-1]=sortKey;
  return shown;
}

function createEquipmentPicker(React){
  const h=React.createElement;
  // The icon is decorative; the equipment name labels the row action.
  const chooseIcon=row=>row.icon?h('img',{src:row.icon,alt:'',draggable:false}):null;

  function EquipmentPickerTable({rows,sourceRows,prepared,store,shipEntry,slot,group,category,search,sort,setSort,disabled,onPick,listRef,
    currentEquipment,searchControl,groupControl,categoryControl}){
    const [layout,setLayout]=React.useState(()=>group==='air'||!shipEntry?'air':group==='support'?'support':'general');
    const [width,setWidth]=React.useState(750),[start,setStart]=React.useState(0);
    const fallbackRef=React.useRef(null),focusIndex=React.useRef(null),bonusCache=React.useRef(null),orderCache=React.useRef(null);
    const scrollRef=listRef||fallbackRef;
    const place=React.useLayoutEffect||React.useEffect;
    const layoutKeys=LAYOUTS[layout][1],keys=['name',...layoutKeys,'count'];
    const [sortKey,direction]=sort.split(':');
    const columns=['name',...shownStats(layoutKeys,sortKey,width),'count'];
    const sizeClass=width>625?'wide':width>435?'medium':'narrow';
    place(()=>{
      const node=scrollRef.current;
      if(!node)return;
      const measure=()=>setWidth(node.clientWidth||750);
      measure();
      const Resize=node.ownerDocument?.defaultView?.ResizeObserver;
      if(!Resize)return;
      const observer=new Resize(measure);
      observer.observe(node);
      return ()=>observer.disconnect();
    },[scrollRef]);
    place(()=>{
      if(scrollRef.current)scrollRef.current.scrollTop=0;
      focusIndex.current=null;
      setStart(0);
    },[search,group,category,sort,layout,shipEntry?.id,slot]);
    place(()=>{
      if(focusIndex.current===null)return;
      scrollRef.current?.querySelector?.('[data-equipment-index="'+focusIndex.current+'"]')?.focus?.({preventScroll:true});
      focusIndex.current=null;
    },[start]);

    // Reuse only within this set of candidate records and draft. Scrolling
    // never scans inventory or recalculates an already visited configuration.
    const blueFor=retain(bonusCache,false,prepared?[prepared]:[rows,store,shipEntry,slot],()=>{
      const read=blueBonus.createEquipmentBlueBonusReader(store,shipEntry,slot),bonuses=new Map();
      return row=>{
        if(!shipEntry)return null;
        if(!bonuses.has(row.id))bonuses.set(row.id,read(row.id));
        return bonuses.get(row.id);
      };
    });
    const ordered=retain(orderCache,false,[sourceRows,group,category,sort,blueFor],()=>sortedRows(rows,sort,store,blueFor));
    const windowStart=top=>Math.min(Math.max(0,Math.floor(top/ROW_HEIGHT)-OVERSCAN),Math.max(0,ordered.length-WINDOW_SIZE));
    const first=Math.min(start,Math.max(0,ordered.length-WINDOW_SIZE)),end=Math.min(ordered.length,first+WINDOW_SIZE);
    place(()=>{
      const node=scrollRef.current;
      if(!node||sort!=='default')return;
      const currentIndex=ordered.findIndex(row=>row.id===currentEquipment);
      if(currentIndex<0||(currentIndex+1)*ROW_HEIGHT+HEADER_HEIGHT<=node.clientHeight)return;
      node.scrollTop=currentIndex*ROW_HEIGHT;
      setStart(windowStart(node.scrollTop));
    },[shipEntry?.id,slot]);
    const selectSort=key=>setSort?.(sortKey===key&&direction!=='asc'?key+':asc':sortKey===key?key+':desc':key+(key==='name'?':asc':':desc'));
    const moveFocus=event=>{
      const button=event.target.closest?.('[data-equipment-index]');
      if(!button||!['ArrowUp','ArrowDown','Tab'].includes(event.key)||disabled)return;
      const delta=event.key==='ArrowUp'||event.key==='Tab'&&event.shiftKey?-1:1;
      let next=Number(button.dataset.equipmentIndex)+delta;
      while(next>=0&&next<ordered.length&&ordered[next].unavailable)next+=delta;
      if(next<0||next>=ordered.length||event.key==='Tab'&&next>=first&&next<end)return;
      event.preventDefault();
      const node=event.currentTarget;
      const rowTop=next*ROW_HEIGHT;
      if(rowTop<node.scrollTop)node.scrollTop=rowTop;
      else if(rowTop+ROW_HEIGHT+HEADER_HEIGHT>node.scrollTop+node.clientHeight)
        node.scrollTop=rowTop+ROW_HEIGHT+HEADER_HEIGHT-node.clientHeight;
      const target=node.querySelector('[data-equipment-index="'+next+'"]');
      if(target)target.focus({preventScroll:true});
      else{focusIndex.current=next;setStart(windowStart(node.scrollTop));}
    };
    const spacer=(name,height)=>height>0?h('tr',{key:name,className:'paa-equipment-spacer','aria-hidden':true},
      h('td',{colSpan:columns.length,style:{height}})):null;
    const header=key=>{
      const active=sortKey===key;
      return h('th',{key,scope:'col','data-column':key,'aria-sort':active?(direction==='asc'?'ascending':'descending'):undefined},
        h('button',{type:'button','aria-label':t('按{attribute}排序',{attribute:t(labelFor(key))}),disabled,onClick:()=>selectSort(key)},
          t(labelFor(key)),h('span',{className:'paa-equipment-sort-arrow','aria-hidden':true},active?(direction==='asc'?'↑':'↓'):'↕')));
    };
    const formatBonus=value=>'（'+signed(value)+'）';
    const dataCell=(row,key,blue)=>{
      if(key==='count')return h('td',{key,'data-column':key,'data-active-sort':sortKey===key||undefined},count(row));
      const value=statCell(row,key,store,blue),hasValue=value.total!==0||value.bonus!==0||value.fit!==0;
      const fitClass=value.fit>0?'is-fit-positive':'is-fit-negative';
      return h('td',{key,'data-column':key,'data-active-sort':sortKey===key||undefined},
        h('span',{className:'paa-equipment-stat'+(value.bonus?' is-blue':value.fit?' '+fitClass:'')},
          h('span',{className:hasValue?'paa-equipment-stat-value':'paa-equipment-stat-empty'},hasValue?(key==='range'?String(value.total):signed(value.total)):'—'),
          h('span',{className:'paa-equipment-stat-modifiers'},
            value.fit?h('span',{className:fitClass},value.bonus?'（'+signed(value.fit):formatBonus(value.fit)):null,
            value.bonus?h('span',{className:'is-blue'},value.fit?signed(value.bonus)+'）':formatBonus(value.bonus)):null)));
    };
    const renderRow=(row,index)=>{
      const blue=blueFor(row),current=row.id===currentEquipment;
      const available=!disabled&&!row.unavailable;
      const details=row.equipmentTypeId||row.aircraftType?equipmentType(row.equipmentTypeId??row.aircraftType,row.equipmentTypeName):t(row.category);
      const quality=[row.stars>0?'★'+row.stars:'',row.proficiency>0?t('熟练 {n}',{n:row.proficiency}):''].filter(Boolean).join(' · ');
      return h('tr',{key:row.id,'aria-rowindex':index+2,'data-current':current||undefined,'data-unavailable':!available||undefined,
        'data-alt':index%2===1||undefined,
        onClick:available?event=>{if(!event.target.closest?.('button'))onPick(row);}:undefined},
        h('td',null,h('button',{type:'button',className:'paa-wb-equipment-option','data-equipment-index':index,'aria-current':current?'true':undefined,
          disabled:!available,onClick:()=>onPick(row)},
          h('span',{className:'paa-equipment-row-icon','aria-hidden':true},chooseIcon(row)),
          h('span',{className:'paa-equipment-row-label'},
            h('strong',null,row.name),
            h('small',null,details,quality?h('span',{className:'paa-equipment-quality'},quality):null,
              current?h('span',{className:'paa-wb-equipment-current'},t('当前')):null,
              shipEntry&&!blue?.known?h('span',{className:'paa-equipment-unknown','aria-label':t('部分装备加成待确认')},' *'):null)))),
        ...columns.slice(1).map(key=>dataCell(row,key,blue)));
    };
    const options=[h('option',{key:'default',value:'default'},t('默认顺序')),...keys.flatMap(key=>['desc','asc'].map(dir=>
      h('option',{key:key+':'+dir,value:key+':'+dir},t(labelFor(key))+(dir==='asc'?' ↑':' ↓'))))];
    return h(React.Fragment,null,
      h('div',{className:'paa-wb-popup-filters paa-equipment-filters'},searchControl,
        h('select',{'aria-label':t('显示属性列'),value:layout,disabled,onChange:event=>{
          const next=event.target.value;
          setLayout(next);
          if(STATS[sortKey]&&!LAYOUTS[next][1].includes(sortKey))setSort?.(LAYOUTS[next][1][0]+':desc');
        }},...Object.entries(LAYOUTS).map(([key,[label]])=>h('option',{key,value:key},t(label))))),
      h('div',{className:'paa-equipment-table-tools','data-size':width>625?'wide':'compact'},groupControl,categoryControl,
        h('select',{className:'paa-equipment-compact-sort','aria-label':t('排序方式'),value:keys.includes(sortKey)?sort:'default',
          disabled,onChange:event=>setSort?.(event.target.value)},...options)),
      h('div',{className:'paa-wb-popup-list paa-equipment-table-scroll',ref:scrollRef,'data-size':sizeClass,
        onScroll:event=>setStart(windowStart(event.currentTarget.scrollTop)),onKeyDown:moveFocus},
        h('table',{className:'paa-equipment-table','aria-label':t('可选装备'),'aria-rowcount':ordered.length+1},
          h('colgroup',null,...columns.map(key=>h('col',{key,'data-column':key}))),
          h('thead',null,h('tr',{'aria-rowindex':1},...columns.map(header))),
          h('tbody',null,spacer('before',first*ROW_HEIGHT),...ordered.slice(first,end).map((row,i)=>renderRow(row,first+i)),
            spacer('after',(ordered.length-end)*ROW_HEIGHT))),
        ordered.length?null:h('p',{className:'paa-muted paa-equipment-table-empty'},t('没有匹配装备，请调整筛选或搜索。'))));
  }

  return function EquipmentPicker({index,slot,rows=[],prepared,search,setSearch,group='all',setGroup,category='all',setCategory,
    sort='default',setSort,store,currentEquipment,shipEntry,disabled,onClose,onPick,onClear,onAuto,listRef,title}){
    // null follows the equipped item on open; 'all' is an explicit user choice.
    group??=groupForCategory(prepared?.currentCategory);
    category??=String(prepared?.currentCategory??'all');
    const categories=new Map();
    for(const row of rows)if((group==='all'||groupForCategory(row.categoryId)===group)&&!categories.has(String(row.categoryId)))
      categories.set(String(row.categoryId),row.category);
    const visible=filterRows(rows,group,category);
    const owned=store?.info?.ships?.[shipEntry?.id],shipName=store?.const?.$ships?.[owned?.api_ship_id]?.api_name;
    const slotName=slot==='ex'?t('补强增设'):t('第 {n} 槽',{n:Number(slot)+1});
    const context=title||(shipName?shipName+' · '+slotName:t('第 {n} 位 · {slot}',{n:index+1,slot:slotName}));
    const searchControl=h('input',{autoFocus:true,type:'search',value:search,'aria-label':t('搜索候选'),placeholder:t('搜索装备'),
      disabled,onChange:event=>setSearch?.(event.target.value)});
    const categoryControl=h('select',{'aria-label':t('装备细类'),value:category,disabled,onChange:event=>setCategory?.(event.target.value)},
      h('option',{value:'all'},t('全部细类')),...[...categories].map(([key,label])=>h('option',{key,value:key},t(label))));
    const groupControl=h('div',{className:'paa-wb-ship-filter-row paa-equipment-group-row',role:'group','aria-label':t('装备大类')},
      h('div',{className:'paa-wb-ship-filter-options'},...[['all','全部'],...GROUPS].map(([key,label])=>
        h('button',{key,type:'button','aria-pressed':group===key,disabled,onClick:()=>{setGroup?.(key);setCategory?.('all');}},t(label)))));
    return h('div',{className:'paa-wb-popup-shade','data-picker':'equipment',onClick:onClose},
      h('section',{className:'paa-wb-popup','data-picker':'equipment',role:'dialog','aria-modal':true,'aria-label':t('替换装备'),
        onClick:event=>event.stopPropagation(),onKeyDown:event=>{if(event.key==='Escape'){event.stopPropagation();onClose?.();}}},
        h('header',{className:'paa-equipment-picker-head'},
          h('h3',null,t('选择装备')),h('span',{className:'paa-equipment-context','data-tooltip':context},context),
          h('span',{className:'paa-equipment-count','aria-live':'polite'},t('{n} 种配置',{n:visible.length})),
          h('button',{type:'button',onClick:onClose,'aria-label':t('关闭')},'×')),
        h(EquipmentPickerTable,{key:shipEntry?.id??'airbase',rows:visible,sourceRows:rows,prepared,store,shipEntry,slot,group,category,search,sort,setSort,disabled,onPick,listRef,
          currentEquipment,searchControl,groupControl,categoryControl}),
        shipEntry||onClear||onAuto?h('footer',{className:'paa-equipment-picker-foot'},
          shipEntry?h('span',null,h('span',{className:'is-blue'},'（+3）'),' ',t('本舰装备加成')):null,
          h('span',{className:'paa-equipment-picker-actions'},
            onClear?h('button',{type:'button',disabled,onClick:onClear},t('清空此槽')):null,
            onAuto?h('button',{type:'button',disabled,onClick:onAuto},t('交给自动配装')):null)):null));
  };
}
module.exports=createEquipmentPicker;
module.exports.groupForCategory=groupForCategory;
module.exports.filterRows=filterRows;
module.exports.statValue=statValue;
module.exports.statCell=statCell;
module.exports.sortedRows=sortedRows;
module.exports.shownStats=shownStats;
