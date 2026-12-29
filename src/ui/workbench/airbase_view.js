'use strict';
const landBaseDefense=require('../../domain/combat/land_base_defense');
const landBaseCombat=require('../../domain/combat/land_base');
const landBaseRecommendation=require('../../recommendation/land_base');
const {maps}=require('../../../data/sortie/land_base/maps.json');
const V=require('../models/presentation_model');
const proficiency=require('../components/aircraft_proficiency');
const {bomberIcon}=require('../maps/airstrike_overlay');
const {t,registerCatalog}=require('../../shared/i18n');
const catalog=require('../i18n/airbase');
registerCatalog('zh-CN',catalog.zhCN);registerCatalog('ja',catalog.ja);registerCatalog('zh-TW',catalog.zhTW);

const mapFor=area=>maps.find(map=>map.id===area&&map.available);
const number=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
const modes={0:'待机',1:'出击',2:'防空',3:'退避',4:'休息'};
const visibleWarnings=values=>(values||[]).flatMap(value=>String(value).split('；'))
  .filter(value=>value&&!/^(?:第 \d+ 航空队(?:防空)?换装后需完成转场和补给|计划中的飞机需完成转场并补给后才能出击)$/.test(value));
function relocationWindow(startedAt,now=Date.now()){
  if(!Number.isFinite(startedAt)||!Number.isFinite(now)||now<startedAt)return null;
  const elapsed=Math.floor((now-startedAt)/1000),remaining=Math.max(0,720-elapsed);
  if(!remaining)return null; // The server must confirm that it is usable.
  const format=value=>`${Math.floor(value/60)}:${String(value%60).padStart(2,'0')}`;
  const minimum=Math.max(0,360-elapsed);
  return {minimum:format(minimum),remaining:format(remaining)};
}
function relocationLabel(startedAt,now=Date.now()){
  const window=relocationWindow(startedAt,now);
  return window?`转场 ${window.minimum}–${window.remaining}`:'转场中';
}
function range(base){
  const distance=base?.api_distance;
  if(typeof distance==='number')return number(distance);
  const main=number(distance?.api_base),bonus=number(distance?.api_bonus);
  return main===null||bonus===null?null:main+bonus;
}
function basesFor(store,area){
  const map=mapFor(area);
  if(!map)return null;
  const rows=Array.isArray(store.info?.airbase)?store.info.airbase:[];
  return {map,bases:rows.filter(base=>Number(base?.api_area_id)===map.baseAreaId)
    .slice().sort((a,b)=>Number(a.api_rid)-Number(b.api_rid))};
}
// poi may update a base or an equipment instance in place. Capture only the
// selected area's displayed information, not the entire account inventory.
function signature(store,area){
  const view=basesFor(store,area);
  if(!view)return '';
  return JSON.stringify([store.airbaseSync,store.info?.airbaseRelocations,view.bases.map(base=>[base,(base.api_plane_info||[]).map(slot=>{
    const item=store.info?.equips?.[slot.api_slotid];
    return [item,store.const?.$equips?.[item?.api_slotitem_id]];
  })])]);
}
// Planning inventory checks all regions, not just the selected map: a plane
// newly assigned to another area's base must not be treated as warehouse stock.
function planningSignature(store){
  const rows=Array.isArray(store.info?.airbase)?store.info.airbase:[];
  return JSON.stringify([store.airbaseSync,store.info?.airbaseRelocations,rows.map(base=>[base,(base.api_plane_info||[]).map(slot=>{
    const item=store.info?.equips?.[slot.api_slotid];return [item,store.const?.$equips?.[item?.api_slotitem_id]];
  })])]);
}
function airValue(store,base,planned){
  const input=planned?.slots==null?base:planned,slots=input?.slots??input?.api_plane_info;
  const defense=planned?.targets?.some(Boolean)?false:
    Number(planned?.modePlanned?planned.mode:base.api_action_kind)===2;
  const label=defense?'防空制空':'出击制空';
  const reading=defense?landBaseDefense.defenseAirPower(store,input):
    landBaseCombat.inspectSquadron(store,input);
  const power=Array.isArray(slots)&&slots.length===4?reading.airPower:null;
  const value=Number.isFinite(power?.min)&&Number.isFinite(power?.max)?
    power.min===power.max?`${power.min}`:`${power.min}–${power.max}`:'待确认';
  const reasons=visibleWarnings(Array.isArray(reading.reasons)?reading.reasons:reading.reason?[reading.reason]:[]).join('；');
  return {label,value,power,...(reading.jetSteel?{jetSteel:reading.jetSteel}:{}),
    tooltip:[`${label}：${value}`,reasons].filter(Boolean).join('\n')};
}
function model(store,area,draft){
  const view=basesFor(store,area);
  if(!view)return null;
  return {...view,locked:!view.bases.length&&store.airbaseSync?.complete===true&&Array.isArray(store.info?.airbase),bases:view.bases.map(base=>{
    const planned=draft?.find(row=>row.rid===Number(base.api_rid));
    const changed=planned?.slots?.some(slot=>slot.planned||slot.locked);
    const plannedRange=changed||planned?.targets?.some(Boolean)?landBaseRecommendation.inspectSquadron(store,planned):null;
    const radii={};
    for(const node of planned?.targets||[])if(node)
      radii[node]=landBaseCombat.requiredRadius(area,node,plannedRange.slots);
    const distance=changed?(Number.isFinite(plannedRange?.range)?plannedRange.range:null):range(base),planes=Array.isArray(base.api_plane_info)?base.api_plane_info:[];
    const byNumber=new Map(planes.filter(p=>Number.isInteger(p?.api_squadron_id)&&p.api_squadron_id>0)
      .map(p=>[p.api_squadron_id,p]));
    const isPlanned=!!planned?.targets?.some(Boolean)||!!planned?.modePlanned&&!!modes[planned.mode];
    const modeLabel=planned?.targets?.some(Boolean)?modes[1]:planned?.modePlanned&&modes[planned.mode]?modes[planned.mode]:modes[base.api_action_kind]||'状态待确认';
    return {id:base.api_rid,name:base.api_name||`第 ${base.api_rid} 航空队`,nameIsFallback:!base.api_name,targets:planned?.targets||['',''],radii,air:airValue(store,base,planned),modeLabel,modePlanned:isPlanned,
      mode:planned?.targets?.some(Boolean)?'出击方案':planned?.modePlanned&&modes[planned.mode]?
        `${modes[planned.mode]}方案`:modes[base.api_action_kind]||'状态待确认',distance,
      slots:Array.from({length:4},(_,i)=>{
        const slot=byNumber.get(i+1),edit=planned?.slots?.find(row=>row.slotId===i+1);
        const id=edit?number(edit.itemId):number(slot?.api_slotid),count=edit?number(edit.count):number(slot?.api_count),max=edit?number(edit.maxCount):number(slot?.api_max_count);
        const item=id>0?V.equipmentItem(store,id,i):null;
        const relocation=(store.info?.airbaseRelocations||[]).find(row=>row.itemId===id);
        return {number:i+1,item,unknown:id===null,name:id===null?'资料待同步':id===0?'空槽':item?.tooltip.replace(/^.*? · /,'')||'飞机资料待同步',
          count:id>0?`${count===null?'?':count}/${max===null?'?':max}`:null,
          relocating:Number(slot?.api_state)===2,
          state:Number(slot?.api_state)===2?'转场中':edit?.planned?(edit.withinBase?'交换后参考':'转场补给后参考'):id>0&&slot?.api_state!==1?'状态待确认':null,
          relocationStartedAt:Number.isFinite(relocation?.startedAt)?relocation.startedAt:null};
      })};
  })};
}
function planWarnings(store,bases,values){
  const warnings=visibleWarnings(values);
  if(store.airbaseSync?.relocationsComplete===false)warnings.push('飞机转场状态待同步，请返回母港');
  return [...new Set(warnings)];
}
function render(React,EquipmentIcon,store,area,editor,view=model(store,area,editor?.bases)){
  const h=React.createElement,Dropdown=require('../components/dropdown')(React);
  if(!view)return null;
  const warnings=editor?.warnings||[];
  // All locale-sensitive formatting stays downstream of the original mode,
  // slot state and warning filters; none of these display strings decide an
  // operation or alter source game names.
  const baseName=base=>base.nameIsFallback?t('airbase.name',{number:base.id}):base.name;
  const slotName=slot=>slot.item?slot.name:t(slot.name);
  const relocationText=slot=>{
    const window=relocationWindow(slot.relocationStartedAt,editor?.now);
    return window?t('airbase.relocation',window):t('转场中');
  };
  const airTooltip=base=>{
    const [, ...reasons]=base.air.tooltip.split('\n');
    const detail=[t('airbase.metric',{label:t(base.air.label),value:t(base.air.value)}),
      ...reasons.map(line=>line.split('；').map(value=>t(value)).join('；'))];
    if(base.air.jetSteel)detail.push(t('airbase.jetSteel',{steel:base.air.jetSteel}));
    return detail.join('\n');
  };
  const modeBadge=base=>{
    const mode=base.modeLabel;
    return h('span',{className:'paa-airbase-mode','data-mode':mode,'aria-label':t('airbase.mode',{name:baseName(base),mode:t(mode)})},t(mode));
  };
  const airMetric=base=>h('span',{className:'paa-airbase-air',
    'data-tooltip':airTooltip(base),
    'aria-label':`${t(base.air.label)} ${t(base.air.value)}`,tabIndex:0},h('span',null,t('制空')),
    h('span',null,t(base.air.value)));
  const rangeMetric=base=>{
    const value=base.distance===null?t('待确认'):base.distance;
    return h('span',{className:'paa-airbase-range','aria-label':t('airbase.range',{value})},
      h('span',null,t('airbase.rangeLabel')),h('span',null,value));
  };
  const heading=h('div',{className:'paa-airbase-heading'},h('h3',null,t('基地航空队')),
    h('span',{className:'paa-airbase-sortie-limit'},t('airbase.maxSortie',{number:view.map.maxSortieSquadrons})));
  return h('section',{className:'paa-airbase-editor','aria-label':t('基地航空队')},heading,
      h('div',{className:'paa-airbase-list'},...view.bases.map(base=>{
        const targets=editor?h('div',{className:'paa-airbase-targets'},...[0,1].map(wave=>
          h('label',{key:wave,'data-tooltip':t('airbase.waveTarget',{wave:wave+1})},h('span',{className:'paa-airbase-wave','aria-hidden':true},wave+1),
            h(Dropdown,{'aria-label':t('airbase.baseWaveTarget',{name:baseName(base),wave:wave+1}),value:base.targets[wave]||'',disabled:editor.disabled,
            onChange:value=>editor.onTarget(base.id,wave,value),options:[['',t('不出击')],
            base.targets[wave]&&!(editor.targets||[]).some(target=>target.id===base.targets[wave])?[base.targets[wave],t('airbase.offRoute',{node:base.targets[wave]}),true]:null,
            ...(editor.targets||[]).map(target=>[target.id,
              target.label===`${target.id} 点`?t('airbase.node',{node:target.id}):target.label===`${target.id} 点 · Boss`?t('airbase.nodeBoss',{node:target.id}):target.label])].filter(Boolean)})))):null;
        const slots=h('div',{className:'paa-airbase-slots'},...base.slots.map(slot=>
          h(editor?'button':'div',{type:editor?'button':undefined,className:'paa-airbase-slot',key:slot.number,disabled:editor?(editor.disabled||slot.unknown||slot.relocating):undefined,
            ...(slot.item?{...V.equipmentTooltipProps(slot.item),'data-tooltip-focus-only':true,'data-equipment-tooltip-group':true}:{}),
            onClick:editor?()=>editor.onEditSlot(base.id,slot.number):undefined,'aria-label':editor?t('airbase.slot',{name:baseName(base),slot:slot.number,item:slotName(slot)}):undefined},
            h('span',{className:'paa-airbase-slot-number'},slot.number),
            slot.item?h(EquipmentIcon,{item:slot.item}):h('span',{className:'paa-airbase-slot-empty','aria-hidden':true},'—'),
            proficiency.slotName(h,slot.item,slotName(slot),{className:'paa-airbase-slot-name',...(slot.item?V.equipmentTooltipProps(slot.item):{'data-tooltip':slotName(slot)})}),
            slot.relocating?h('span',{className:'paa-airbase-slot-state',role:'status',
              'data-tooltip':t('转场时间取决于基地整备等级，最终状态以游戏数据为准')},relocationText(slot)):
              slot.count?h('span',{className:'paa-airbase-slot-count','aria-label':t('airbase.loaded',{count:slot.count})},slot.count):null)));
        return h('div',{className:'paa-airbase-unit',key:base.id},
          h('div',{className:'paa-airbase-unit-heading'},h('strong',null,baseName(base)),
            modeBadge(base),h('span',{className:'paa-airbase-metrics'},airMetric(base),rangeMetric(base))),targets,slots);
      }),warnings.length?h('p',{className:'paa-airbase-note',role:'status'},warnings.map(value=>t(value)).join('；')):null));
}
function strips(h,EquipmentIcon,view,{disabled,selected,onPreview,onPreviewEnd}){
  if(!view)return null;
  const label=t('基地航空队');
  const heading=h('span',{className:'paa-airbase-strip-heading'},bomberIcon(h),h('span',null,t('airbase.shortName')));
  if(!view.bases.length)return h('div',{className:'paa-airbase-empty',role:'status','data-state':view.locked?'locked':'pending'},
    heading,t(view.locked?'待解锁':'airbase.syncing'));
  const squads=view.bases.map(base=>{
      const targets=base.targets.slice(0,2),playable=base.modeLabel==='防空'||base.modeLabel==='出击'&&targets.some(Boolean);
      const name=base.nameIsFallback?t('airbase.name',{number:base.id}):base.name;
      const nodes=targets.map(node=>node&&t('airbase.node',{node}));
      const air=t('airbase.metric',{label:t(base.air.label),value:t(base.air.value)});
      const destination=nodes[0]&&nodes[0]===nodes[1]?`${nodes[0]} ×2`:nodes.filter(Boolean).join(' → ');
      const title=`${t(`airbase.region.${view.map.baseAreaId}`)} · ${name}`;
      const tooltip=[title,...(base.modeLabel==='出击'
        ?[t('airbase.bombingTargets',{targets:destination||t('未指定')})]:[]),air,
        ...(base.air.jetSteel&&base.modeLabel==='出击'?[t('airbase.jetSteel',{steel:base.air.jetSteel})]:[])].join('\n');
      const detail=[t('airbase.mode',{name,mode:t(base.mode)}),
        ...nodes.flatMap((target,i)=>target?[t('airbase.waveDetail',{wave:i+1,target})]:[]),air,
        t('airbase.range',{value:base.distance??t('待确认')})].join(' · ');
      const interactive=playable&&!disabled;
      return h('div',{key:base.id,role:'group',tabIndex:interactive?0:undefined,className:'paa-airbase-strip',
        'data-mode':base.modeLabel,'data-selected':playable&&selected===base.id||undefined,
        'aria-label':detail,'data-tooltip':tooltip,
        onPointerEnter:interactive?()=>onPreview(base.id):undefined,
        onPointerLeave:interactive?()=>onPreviewEnd(base.id):undefined,
        onFocus:interactive?event=>{if(event.currentTarget.matches(':focus-visible'))onPreview(base.id);}:undefined,
        onBlur:interactive?event=>{if(!event.currentTarget.matches(':hover'))onPreviewEnd(base.id);}:undefined},
        h('span',{className:'paa-airbase-unit-label'},
          h('span',{className:'paa-airbase-id'},base.id),
          h('span',{className:'paa-airbase-state'},t(base.modeLabel==='状态待确认'?'airbase.unknown':base.modeLabel))),
        ...base.slots.map(slot=>h('span',{key:slot.number,className:'paa-airbase-mini-slot','data-relocating':slot.relocating||undefined,
          ...(slot.item?{}:{'data-tooltip':t(slot.name)})},slot.item?h(EquipmentIcon,{item:slot.item,showName:true,focusable:!playable,
            notes:[slot.count?t('airbase.loaded',{count:slot.count}):null,slot.state?t(slot.state):null].filter(Boolean)}):slot.unknown?'?':'–')));
    });
  return h('div',{className:'paa-airbase-strips',role:'group','aria-label':label},heading,
    h('div',{className:'paa-airbase-units','data-count':squads.length},...squads));
}
module.exports={model,render,strips,planWarnings,signature,planningSignature,relocationLabel};
