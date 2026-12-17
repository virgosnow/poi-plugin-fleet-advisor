'use strict';
const {CLOSE_DELAY}=require('./hover_timing');
const EQUIPMENT_CLOSE_DELAY=80;
const {EVENT:POINTER_GUARD}=require('./tooltip_pointer_guard');
const {t,registerCatalog,subscribe:subscribeLocale}=require('../../shared/i18n');
const mechanismDisplay=require('../i18n/mechanism_display');
const metricDisplay=require('../i18n/metric_display');
const equipmentTypes=require('../i18n/equipment_types');
const {rewardOwnedCount}=require('../models/reward_inventory');
const {equipmentBlueBonus}=require('../models/equipment_blue_bonus');
const statIcon=require('./stat_icon');
registerCatalog('ja',{'位置':'位置','槽位':'スロット','节点':'マス','分岐':'分岐','系数':'係数','速力':'速力','预计结果':'予測結果',
  '类型':'種類','阵型':'陣形','攻击阶段':'攻撃段階','舰娘':'艦娘','提速装备':'増速装備','战前制空':'戦闘前制空値','敌方制空':'敵制空値',
  '门槛':'閾値','当前':'現在','属性':'項目','数值':'数値','火力':'火力','雷装':'雷装','爆装':'爆装','对空':'対空','对潜':'対潜','索敌':'索敵',
  '命中':'命中','对爆':'対爆','迎击':'迎撃','回避':'回避','装甲':'装甲','射程':'射程','航程':'航続距離','制空值':'制空値',
  '短':'短','中':'中','长':'長','超长':'超長','超超长':'超超長'});
registerCatalog('zh-TW',{'位置':'位置','槽位':'裝備格','节点':'節點','分岐':'分歧','系数':'係數','速力':'速力','预计结果':'預計結果',
  '类型':'類型','阵型':'陣形','攻击阶段':'攻擊階段','舰娘':'艦娘','提速装备':'提速裝備','战前制空':'戰前制空','敌方制空':'敵方制空',
  '门槛':'門檻','当前':'目前','属性':'屬性','数值':'數值','火力':'火力','雷装':'雷裝','爆装':'爆裝','对空':'對空','对潜':'對潛','索敌':'索敵',
  '命中':'命中','对爆':'對爆','迎击':'迎擊','回避':'迴避','装甲':'裝甲','射程':'射程','航程':'航程','制空值':'制空值',
  '短':'短','中':'中','长':'長','超长':'超長','超超长':'超超長'});
registerCatalog('zh-CN',{'tooltip.nightZuiun':'夜瑞×{count}','tooltip.nightZuiunRadar':'夜瑞×{count}＋水上电探','tooltip.hitsUnknown':'（次数待确认）','tooltip.aaType':'{n}型','tooltip.fleetRate':'全队参考发动率'});
registerCatalog('ja',{'tooltip.nightZuiun':'夜瑞雲×{count}','tooltip.nightZuiunRadar':'夜瑞雲×{count}＋水上電探','tooltip.hitsUnknown':'（回数は要確認）','tooltip.aaType':'{n}型','tooltip.fleetRate':'艦隊全体の参考発動率'});
registerCatalog('zh-TW',{'tooltip.nightZuiun':'夜瑞雲×{count}','tooltip.nightZuiunRadar':'夜瑞雲×{count}＋水上電探','tooltip.hitsUnknown':'（次數待確認）','tooltip.aaType':'{n}型','tooltip.fleetRate':'全隊參考發動率'});
registerCatalog('zh-CN',{'tooltip.equipmentOwned':'持有 {count} 件'});
registerCatalog('zh-TW',{'tooltip.equipmentOwned':'持有 {count} 件'});
registerCatalog('ja',{'tooltip.equipmentOwned':'所持 {count} 個'});
registerCatalog('zh-CN',{'tooltip.itemOwnedUnknown':'持有数量待确认'});
registerCatalog('zh-TW',{'tooltip.itemOwnedUnknown':'持有數量待確認'});
registerCatalog('ja',{'tooltip.itemOwnedUnknown':'所持数は要確認'});
registerCatalog('zh-CN',{'tooltip.blueUnknown':'部分装备加成待确认','tooltip.blueBonus':'装备加成（含联动）','tooltip.dayFit':'昼战适重'});
registerCatalog('zh-TW',{'tooltip.blueUnknown':'部分裝備加成待確認','tooltip.blueBonus':'裝備加成（含聯動）','tooltip.dayFit':'晝戰適重'});
registerCatalog('ja',{'tooltip.blueUnknown':'一部の装備ボーナスは要確認','tooltip.blueBonus':'装備ボーナス（組合せ含む）','tooltip.dayFit':'昼砲撃フィット'});
registerCatalog('zh-CN',{'tooltip.includesModifiers':'包含{terms}','tooltip.modifierAnd':'和','tooltip.fitGainLegend':'适重增益','tooltip.fitLossLegend':'适重减益','tooltip.equipmentBonusLegend':'装备加成'});
registerCatalog('zh-TW',{'tooltip.includesModifiers':'包含{terms}','tooltip.modifierAnd':'與','tooltip.fitGainLegend':'適重增益','tooltip.fitLossLegend':'適重減益','tooltip.equipmentBonusLegend':'裝備加成'});
registerCatalog('ja',{'tooltip.includesModifiers':'{terms}を含む','tooltip.modifierAnd':'と','tooltip.fitGainLegend':'フィット加算','tooltip.fitLossLegend':'フィット減算','tooltip.equipmentBonusLegend':'装備ボーナス'});
const equipmentLegendKeys={'is-fit-positive':'tooltip.fitGainLegend','is-fit-negative':'tooltip.fitLossLegend','is-blue':'tooltip.equipmentBonusLegend'};
let nextId=0;
// Some labels need help only when their rendered text is actually clipped.
function tooltipAllowed(node){return !node?.hasAttribute?.('data-tooltip-overflow')||node.scrollWidth>node.clientWidth;}
function equipmentHoverContains(group,x,y){
  if(!Number.isFinite(x)||!Number.isFinite(y))return false;
  const icon=group.querySelector('.paa-equipment-icon,.paa-equipment-row-icon');
  const name=group.querySelector('.paa-wb-gear-name,.paa-equipment-row-label strong,.paa-airbase-slot-name');
  if(!icon||!name)return false;
  const a=icon.getBoundingClientRect(),nameRect=name.getBoundingClientRect(),b=nameRect.width>2?nameRect:a,row=group.getBoundingClientRect();
  const extras=[...(group.querySelectorAll?.('.paa-wb-aircraft-count,.paa-wb-kept,.paa-airbase-slot-state')||[])]
    .map(node=>node.getBoundingClientRect()).filter(rect=>rect.width>2&&rect.left>=b.right);
  const left=Math.max(row.left+1,a.left-2),right=Math.min(row.right-2,b.right+6,...extras.map(rect=>rect.left-2));
  return x>=left&&x<=right&&y>=row.top+.5&&y<=row.bottom-.5;
}
function equipmentTooltipTarget(node){
  try{return JSON.parse(node?.dataset?.tooltipContent||'null')?.kind==='equipment';}catch(_){return false;}
}
// An SVG group can include a clipped, full-size game texture atlas. Browsers
// include that image in its client bounds despite the visible clip, so map
// tooltip placement must use the node's own circular hit/marker geometry.
function anchorRect(anchor){
  const marker=anchor?.classList?.contains('paa-map-node')?
    anchor.querySelector('.paa-map-boss-hit,.paa-map-start-hit,.paa-map-node-body'):null;
  return (marker||anchor).getBoundingClientRect();
}
// Layout uses stable keys; legacy Chinese-only callers remain supported while
// all new structured tables can translate labels without changing alignment.
const legacyColumnKeys={'位置':'position','槽位':'slot','节点':'node','分岐':'branch','系数':'coefficient',
  '速力':'speed','预计结果':'outcome','类型':'type','阵型':'formation','攻击阶段':'attackPhase'};
function tableColumns(labels,{numeric=[],compact=false,indexed=false,keys=[]}={}){
  const semantic=labels.map((label,i)=>keys[i]||legacyColumnKeys[label]||null);
  const centered=new Set(['position','slot','node','coefficient','speed','outcome','type','formation','attackPhase']);
  let widths=labels.map(()=>100/labels.length);
  if(!compact){
    if(indexed&&labels.length===3)widths=[20,44,36];
    else if(indexed&&labels.length===4)widths=[16,32,26,26];
    else if(semantic[0]==='node'&&labels.length===4)widths=[18,28,28,26];
    else if(semantic[0]==='branch'&&labels.length===4)widths=[28,18,27,27];
    else if(semantic[0]==='position'&&labels.length===4)widths=[16,30,24,30];
  }
  return labels.map((label,i)=>({width:widths[i],align:centered.has(semantic[i])?'center':numeric.includes(i)?'right':'left'}));
}
function alignCell(cell,column,header=false){
  cell.className+=' paa-tooltip-align-'+column.align;
  if(header&&cell.style)cell.style.width=column.width+'%';
  return cell;
}
function equipmentOwnedCount(store,masterId){
  const inventory=store?.info?.equips,id=Number(masterId);
  if(!Number.isSafeInteger(id)||id<1||!inventory||typeof inventory!=='object'||Array.isArray(inventory))return null;
  return Object.values(inventory).reduce((count,item)=>count+(Number(item?.api_slotitem_id)===id?1:0),0);
}
const BLUE_FIELDS={火力:'api_houg',雷装:'api_raig',爆装:'api_baku',对空:'api_tyku',对潜:'api_tais',索敌:'api_saku',命中:'api_houm',回避:'api_houk',装甲:'api_souk'};
const legacyEquipmentStatKeys={命中:'accuracy',射程:'range',航程:'flightRange',制空:'airPower',制空值:'airPower'};
const {orderStats}=require('../../application/models/equipment_stats_order');
function addBlueStats(content,store){
  const blue=equipmentBlueBonus(store,content.blueBonusContext);
  if(!blue)return null;
  if(blue.values.length){
    let section=content.sections.find(s=>s.layout==='equipment-stats');
    if(!section){section={layout:'equipment-stats',columns:['属性','数值','属性','数值'],rows:[],statKeys:[],numeric:[1,3]};content.sections.unshift(section);}
    const existing=new Set(section.rows.flatMap(row=>[row[0],row[2]]).filter(Boolean));
    const raw=store?.info?.equips?.[content.blueBonusContext.equipmentId],master=store?.const?.$equips?.[raw?.api_slotitem_id];
    for(const row of blue.values)if(!existing.has(row.label)){
      const base=master?.[BLUE_FIELDS[row.label]],known=typeof base==='number'&&Number.isFinite(base);
      section.rows.push([row.label,known?(base>=0?`+${base}`:String(base)):'—','','']);
      section.statKeys=section.statKeys||[];section.statKeys.push([null,null]);
    }
    const values=[],keys=[];
    for(const [i,row] of section.rows.entries())for(let j=0;j<row.length;j+=2)if(row[j]){
      values.push([row[j],row[j+1]]);keys.push(section.statKeys?.[i]?.[j/2]||null);
    }
    const sorted=orderStats(values,keys);section.rows=[];section.statKeys=[];
    for(let i=0;i<sorted.values.length;i+=2){
      section.rows.push([...sorted.values[i],...(sorted.values[i+1]||['',''])]);
      section.statKeys.push([sorted.keys[i]||null,sorted.keys[i+1]||null]);
    }
  }
  return blue;
}
function signedStat(value){return value>=0?'+'+value:String(value);}
function equipmentValueTone(blueAmount,fitTone,value){
  if(fitTone)return (blueAmount?' is-mixed-':' is-fit-')+fitTone;
  if(blueAmount)return ' is-blue';
  return /^[−-]/.test(value)?' is-negative':'';
}
function equipmentModifiers(text,fit,blue){
  const group=text('span','paa-tooltip-equipment-modifiers',''),labels=[];
  if(fit){
    const signed=signedStat(fit);
    group.appendChild(text('span',fit>0?'is-fit-positive':'is-fit-negative','（'+signed+(blue?'':'）')));
    labels.push(t('tooltip.dayFit')+' '+signed);
  }
  if(blue){
    const signed=signedStat(blue);
    group.appendChild(text('span','is-blue',(fit?'\u2009':'（')+signed+'）'));
    labels.push(t('tooltip.blueBonus')+' '+signed);
  }
  group.role='img';group.ariaLabel=labels.join(' · ');
  return group;
}
function renderStructured(doc,tip,raw,store){
  let content;try{content=JSON.parse(raw);}catch(_){return false;}
  if(content?.kind==='mechanism')return renderStructuredMechanism(doc,tip,content);
  if(!content||!Array.isArray(content.sections)||content.sections.some(s=>!Array.isArray(s.columns)||!Array.isArray(s.rows)||s.rows.some(r=>!Array.isArray(r))))return false;
  const blue=content.kind==='equipment'&&content.blueBonusContext?addBlueStats(content,store):null;
  const blueValues=new Map((blue?.values||[]).map(row=>[row.label,row.value]));
  const modifierTones=new Set();
  const text=(tag,cls,value)=>{const el=doc.createElement(tag);el.className=cls;el.textContent=String(value??'—');return el;};
  tip.className+=' paa-tooltip-structured'+(content.compact?' paa-tooltip-compact':'')+(content.kind==='equipment'?' paa-tooltip-equipment':'');
  if(content.title&&content.kind!=='reward-item'){
    const heading=text('div','paa-tooltip-heading',metricDisplay.title(content));
    if(content.kind==='equipment'&&content.equipmentIcon){
      const icon=doc.createElement('img');icon.className='paa-tooltip-equipment-icon';icon.src=content.equipmentIcon;icon.alt='';
      icon.onerror=()=>icon.remove();heading.prepend(icon);
    }
    tip.appendChild(heading);
  }
  if(content.kind==='equipment'){
    const line=text('div','paa-tooltip-equipment-type',equipmentTypes.label(content.equipmentTypeId,content.equipmentTypeName));
    const ship=store?.info?.ships?.[content.blueBonusContext?.shipId],name=store?.const?.$ships?.[ship?.api_ship_id]?.api_name;
    if(name)line.appendChild(text('span','paa-tooltip-equipment-ship',name));
    const count=equipmentOwnedCount(store,content.equipmentMasterId);
    if(count!==null)line.appendChild(text('span','paa-tooltip-equipment-owned',t('tooltip.equipmentOwned',{count})));
    tip.appendChild(line);
  }
  if(content.kind==='reward-item'){
    const count=rewardOwnedCount(store,content.rewardItemId);
    tip.appendChild(text('div','paa-tooltip-reward-owned',count===null?t('tooltip.itemOwnedUnknown'):t('tooltip.equipmentOwned',{count})));
  }
  for(const s of content.sections){
    if(!s.rows.length)continue;
    const section=doc.createElement('div');section.className='paa-tooltip-section';
    if(s.title)section.appendChild(text('div','paa-tooltip-subheading',t(s.title)));
    if(s.layout==='equipment-stats'){
      const list=doc.createElement('dl');list.className='paa-tooltip-equipment-stats';
      for(const [rowIndex,values] of s.rows.entries())for(let i=0;i<values.length;i+=2){
        if(!values[i])continue;
        const pair=doc.createElement('div');pair.className='paa-tooltip-equipment-stat';
        const statKey=s.statKeys?.[rowIndex]?.[i/2]||legacyEquipmentStatKeys[values[i]];
        const iconName=statKey==='airPower'?'制空值':values[i];
        const label=text('dt','paa-tooltip-equipment-label',t(values[i])),icon=statIcon.dom(doc,iconName);
        if(icon)label.prepend(icon);
        pair.appendChild(label);
        const rawValue=String(values[i+1]??'—');
        const fitMatch=statKey==='accuracy'&&s.fitTone&&rawValue.match(/^([+-]?\d+(?:\.\d+)?)（([+-]?\d+(?:\.\d+)?)）$/);
        // The accuracy supplied by withGunFit already includes the fit adjustment.
        let statValue=fitMatch?fitMatch[1]:rawValue;
        const fit=fitMatch?Number(fitMatch[2]):0;
        const amount=blueValues.get(values[i]);
        const base=amount&&statValue.match(/^([+-]?\d+(?:\.\d+)?)(（待确认）)?$/);
        if(base)statValue=signedStat(Number((Number(base[1])+amount).toFixed(1)))+(base[2]||'');
        const pending=statValue.endsWith('（待确认）');
        const mainValue=statValue.replace(/（待确认）$/,'');
        const display=statKey==='airPower'?metricDisplay.equipmentAirPower(mainValue):t(mainValue);
        const numeric=statKey!=='range'&&/^[+-]?\d+(?:\.\d+)?(?:[–～][+-]?\d+(?:\.\d+)?)?$/.test(display);
        const tone=equipmentValueTone(base&&!base[2]?amount:0,fit?s.fitTone:null,display);
        const value=text('dd','paa-tooltip-equipment-value'+tone+(numeric?'':' is-text'),display);
        const annotation=pending?text('span','paa-tooltip-equipment-pending','（'+t('待确认')+'）'):value;
        if(fit||amount){
          const modifiers=equipmentModifiers(text,fit,amount);
          for(const part of modifiers.children)modifierTones.add(part.className);
          annotation.appendChild(modifiers);
        }
        if(pending)value.appendChild(annotation);
        if(!value.children.length&&(statKey==='flightRange'||(numeric&&!/[+-]/.test(display))))value.className+=' has-sign-space';
        pair.appendChild(value);
        list.appendChild(pair);
      }
      section.appendChild(list);if(s.note)section.appendChild(text('div','paa-tooltip-notes',mechanismDisplay.text(s.note)));tip.appendChild(section);continue;
    }
    const table=doc.createElement('table');table.className='paa-tooltip-data-table';
    const layout=tableColumns(s.columns,{numeric:s.numeric,compact:content.compact,keys:s.columnKeys});
    const head=doc.createElement('thead'),header=doc.createElement('tr');
    s.columns.forEach((label,i)=>{const cell=alignCell(text('th',(s.numeric||[]).includes(i)?'paa-tooltip-numeric':'',t(label)),layout[i],true);cell.scope='col';header.appendChild(cell);});
    head.appendChild(header);table.appendChild(head);
    const appendRows=(tag,rows)=>{const body=doc.createElement(tag);for(const values of rows){const row=doc.createElement('tr');s.columns.forEach((_,i)=>row.appendChild(alignCell(text('td',(s.numeric||[]).includes(i)?'paa-tooltip-numeric':'',metricDisplay.cell(content,s,i,values[i])),layout[i])));body.appendChild(row);}table.appendChild(body);};
    appendRows('tbody',s.rows);if(s.footer)appendRows('tfoot',[s.footer]);
    section.appendChild(table);if(s.note)section.appendChild(text('div','paa-tooltip-notes',mechanismDisplay.text(s.note)));tip.appendChild(section);
  }
  if(modifierTones.size){
    const [prefix,suffix]=t('tooltip.includesModifiers').split('{terms}');
    const legend=text('div','paa-tooltip-section paa-tooltip-equipment-legend',prefix);
    const terms=Object.entries(equipmentLegendKeys).filter(([tone])=>modifierTones.has(tone));
    terms.forEach(([tone,key],index)=>{
      if(index)legend.appendChild(doc.createTextNode(t('tooltip.modifierAnd')));
      legend.appendChild(text('span',tone,t(key)));
    });
    if(suffix)legend.appendChild(doc.createTextNode(suffix));
    tip.appendChild(legend);
  }
  const notes=metricDisplay.notes(content).map((note,index)=>{
    const source=content.notes?.[index];
    if(content.kind==='equipment'&&(source==='适重预估'||String(source).startsWith('括号内为昼战适重')))return '';
    return blueValues.size&&source==='无属性加成'?'':note;
  }).filter(Boolean);
  if(blue&&!blue.known)notes.push(t('tooltip.blueUnknown'));
  if(notes.length)tip.appendChild(text('div','paa-tooltip-section paa-tooltip-notes',notes.join('\n')));
  return true;
}
function position(rect,size,viewport,quest){
  const pad=8,maxTop=viewport.height-size.height-pad,maxLeft=viewport.width-size.width-pad;
  const above=rect.top-size.height-pad;
  let left=rect.left,top=rect.bottom+pad;
  if(quest){
    const x=Number.isFinite(quest.x)?quest.x:rect.right;
    // Pick the side for the entire icon so moving across it cannot flip the panel.
    const cursorGap=28;
    if(rect.right+cursorGap<=maxLeft){
      left=x+cursorGap;top=quest.titleTop;
    }else{
      left=x-size.width-4;top=rect.bottom+(rect.left-size.width-4>=pad?2:16);
      if(top>maxTop)top=above;
    }
  }else if(top>maxTop)top=above;
  return {left:Math.max(pad,Math.min(left,maxLeft)),top:Math.max(pad,Math.min(top,maxTop))};
}
function structuredWidth(content,viewportWidth){
  const columns=Math.max(0,...content.sections.map(s=>s.columns.length));
  const limit=content.kind==='equipment'?320:content.compact?360:columns>=5?560:columns>=4?480:340;
  return Math.max(40,Math.min(limit,viewportWidth-16));
}
function fitEquipmentStats(tip){
  const lists=Array.from(tip.querySelectorAll('.paa-tooltip-equipment-stats'));
  for(const list of lists){
    const labels=Array.from(list.querySelectorAll('dt'),label=>label.offsetWidth);
    if(labels.length)list.style.setProperty('--paa-stat-label-width',Math.max(...labels)+'px');
  }
  const freeSpace=list=>list.parentElement.clientWidth-list.offsetWidth;
  const compact=lists.filter(list=>freeSpace(list)<0);
  if(compact.length){
    // Keep the available width while trying a smaller gap, then one pair per row.
    tip.style.width=tip.getBoundingClientRect().width+'px';
    for(const list of compact)list.classList.add('is-compact');
  }
  for(const list of compact)if(freeSpace(list)<0)list.classList.add('is-constrained');
}
function renderAttackTable(doc,section,groups,kind,rowHeading){
  const single=groups.length===1&&!groups[0].title&&groups[0].rows.length===1;
  if(!single&&groups.some(g=>!g.title))return false;
  const key=row=>row.label.replace(/参考$/,''),columns=[...new Set(groups.flatMap(g=>g.rows.map(key)))];
  // Keep unfamiliar or duplicate metrics in their original groups rather than
  // forcing different meanings into the same table cell.
  if(columns.length>2||groups.some(g=>new Set(g.rows.map(key)).size!==g.rows.length))return false;
  const aircraft=kind==='opening-air'||kind==='jet-assault';
  const indexUnit=aircraft?'槽':kind?.startsWith('special-')?'位':null;
  const identities=indexUnit?groups.map(g=>Number.isInteger(g.index)&&typeof g.name==='string'?[null,String(g.index),indexUnit,g.name]:g.title?.match(/^第\s*(\d+)\s*(位|槽)\s+(.+)$/)):[];
  const indexed=!single&&identities.length>0&&identities.every(match=>match&&match[2]===indexUnit);
  const labels=[...(indexed?[indexUnit==='槽'?'槽位':'位置']:[]),...(!single?[rowHeading||(kind?.startsWith('special-')?'参与舰':aircraft?indexed?'装备':'航空槽位':kind==='ground'?'目标':'攻击方式')]:[]),...columns];
  const layout=tableColumns(labels,{numeric:columns.map((_,i)=>labels.length-columns.length+i),indexed});
  const table=doc.createElement('table');table.className='paa-tooltip-attack-table'+(single?' paa-tooltip-attack-single':columns.length===2?' paa-tooltip-attack-table-two':'')+(indexed?' paa-tooltip-attack-indexed':'');
  const head=doc.createElement('thead'),header=doc.createElement('tr');
  if(indexed){const index=doc.createElement('th');index.scope='col';index.className='paa-tooltip-attack-label paa-tooltip-attack-index';index.textContent=t(indexUnit==='槽'?'槽位':'位置');header.appendChild(index);}
  if(!single){const heading=doc.createElement('th');heading.scope='col';heading.className='paa-tooltip-attack-label';
    heading.textContent=t(rowHeading||(kind?.startsWith('special-')?'参与舰':aircraft?indexed?'装备':'航空槽位':kind==='ground'?'目标':'攻击方式'));
    if(indexed)heading.className+=' paa-tooltip-attack-name';header.appendChild(heading);}
  for(const column of columns){const cell=doc.createElement('th');cell.scope='col';cell.className='paa-tooltip-attack-label paa-tooltip-attack-number';cell.textContent=t(column);header.appendChild(cell);}
  Array.from(header.children).forEach((cell,i)=>alignCell(cell,layout[i],true));
  head.appendChild(header);table.appendChild(head);
  const body=doc.createElement('tbody');
  for(const [i,g]of groups.entries()){
    const row=doc.createElement('tr');
    if(indexed){const index=doc.createElement('td');index.className='paa-tooltip-attack-index';index.textContent=identities[i][1];row.appendChild(index);}
    if(!single){const title=doc.createElement('th');title.scope='row';title.className='paa-tooltip-attack-title'+(indexed?' paa-tooltip-attack-name':'');title.textContent=indexed?(aircraft?mechanismDisplay.aircraftTitle(identities[i][3]):identities[i][3]):g.semanticTitle?t(g.title):g.title;row.appendChild(title);}
    for(const column of columns){
      const cell=doc.createElement('td');cell.className='paa-tooltip-attack-number';
      const metric=g.rows.find(r=>key(r)===column);
      const value=doc.createElement('span');value.className='paa-tooltip-attack-value'+(/^\d+(?: 或 \d+)* × \d+击$/.test(metric?.value)?' paa-tooltip-attack-short':'');value.textContent=mechanismDisplay.value(metric?.value??'—');cell.appendChild(value);
      if(metric?.label.endsWith('参考')){const reference=doc.createElement('span');reference.className='paa-tooltip-attack-reference';reference.textContent=t('参考');cell.appendChild(reference);}
      row.appendChild(cell);
    }
    Array.from(row.children).forEach((cell,i)=>alignCell(cell,layout[i]));
    body.appendChild(row);
    if(g.notes.length){const noteRow=doc.createElement('tr');noteRow.className='paa-tooltip-attack-note-row';const notes=doc.createElement('td');notes.colSpan=columns.length+(single?0:indexed?2:1);notes.className='paa-tooltip-attack-notes';notes.textContent=mechanismDisplay.text(g.notes.join('\n'));noteRow.appendChild(notes);body.appendChild(noteRow);}
  }
  table.appendChild(body);section.appendChild(table);return true;
}
function renderStructuredMechanism(doc,tip,content){
  if(content.layout==='antiAir'&&Array.isArray(content.cutins)&&content.cutins.length){
    const pct=n=>n==null?t('待确认'):(n*100).toFixed(1)+'%';
    const activation=doc.createElement('div');activation.className='paa-tooltip-section';
    activation.textContent=`${t('参考发动率')}：${pct(content.rate)}${content.showFleetRate?t('（本舰）'):''}`+
      (content.showFleetRate?`\n${t('tooltip.fleetRate')}：${pct(content.fleetRate)}`:'');tip.appendChild(activation);
    const section=doc.createElement('div');section.className='paa-tooltip-section paa-tooltip-aaci';
    const grid=doc.createElement('div');grid.className='paa-tooltip-aa-grid';
    for(const [i,label] of ['类型','发动率','击落效果'].entries()){
      const el=doc.createElement('span');el.className=['paa-tooltip-aa-type','paa-tooltip-aa-rate','paa-tooltip-aa-effect'][i]+' paa-tooltip-aa-head';el.textContent=t(label);grid.appendChild(el);
    }
    for(const row of content.cutins)for(const [i,text] of [t('tooltip.aaType',{n:row.id}),pct(row.rate),row.multiplier==null?t('击落加成待确认'):t('固定击坠×{multiplier}，保底+{count}机',{multiplier:row.multiplier,count:row.fixed})].entries()){
      const el=doc.createElement('span');el.className=['paa-tooltip-aa-type','paa-tooltip-aa-rate','paa-tooltip-aa-effect'][i];el.textContent=text;grid.appendChild(el);
    }
    section.appendChild(grid);tip.appendChild(section);
    if(content.notes?.length){const notes=doc.createElement('div');notes.className='paa-tooltip-section';notes.textContent=mechanismDisplay.text(content.notes.filter(Boolean).join('\n'));tip.appendChild(notes);}
    return true;
  }
  if(!['aircraft','special','ground','modes'].includes(content.layout)||!Array.isArray(content.attacks)||!content.attacks.length)return false;
  const text=(value)=>{const section=doc.createElement('div');section.className='paa-tooltip-section';section.textContent=mechanismDisplay.text(value);tip.appendChild(section);};
  const value=(power,hits=1)=>{
    const powers=(Array.isArray(power)?power:[power]).map(n=>n==null?t('待确认'):String(n)).join(` ${t('或')} `);
    const hitCount=typeof hits==='number'||typeof hits==='string'&&/^[\d–]+$/.test(hits)?hits:t('待确认');
    return t('{value} × {hits}击',{value:powers,hits:hitCount});
  };
  const aircraft=content.layout==='aircraft',ground=content.layout==='ground',modes=content.layout==='modes';
  const modeName=row=>row.id==='nightZuiun'?t(row.radar?'tooltip.nightZuiunRadar':'tooltip.nightZuiun',{count:row.planeCount}):
    String(row.label||'').split(' / ').map(part=>t(part)).join(' / ');
  const groups=content.attacks.map(row=>{
    const index=ground||modes?null:aircraft?Number(row.slot)+1:Number(row.position);
    const name=ground?row.label:modes?modeName(row):aircraft?`${row.name}${t('（{n} 架）',{n:row.planes==null?t('待确认'):row.planes})}`:row.name;
    const powers=aircraft?(Array.isArray(row.powers)?row.powers:[row.power]):null;
    const unavailable=aircraft&&(row.planes===0||row.legal===false||Array.isArray(row.powers)&&!row.powers.length);
    const rows=aircraft?[{label:'攻击力',value:unavailable?t('不可用'):value(powers)}]:modes?[{label:'攻击力',value:value(row.power,row.displayHits??row.hits)+(row.hitsUncertain?t('tooltip.hitsUnknown'):'')}]:ground?[
      {label:row.dayHits===2?'昼战连击':'昼战',value:content.canDay?value(row.day,row.dayHits):t('不可用')},
      ...(content.surfaceNight?[{label:row.nightReference?'夜战参考':'夜战',value:value(row.night,row.nightHits)}]:[])]:[
      ...(content.mechanism==='special-night'?[]:[{label:row.reference?'昼战参考':'昼战',value:value(row.day,row.hits)}]),
      {label:row.reference?'夜战参考':'夜战',value:value(row.night,row.hits)}];
    return {index,name,title:name,rows,notes:row.reason?[row.reason]:[]};
  });
  if(groups.some(group=>!group.name||!ground&&!modes&&(!Number.isInteger(group.index)||group.index<1)))return false;
  const section=doc.createElement('div');section.className='paa-tooltip-section';
  if(!renderAttackTable(doc,section,groups,content.mechanism,content.rowHeading))return false;
  if(content.activationRows?.length){
    const lines=content.activationRows.map(row=>`${row.key==='rate'?t('发动率'):modeName(row)}：${row.percent==null?t('待确认'):(row.percent*100).toFixed(1)+'%'}`);
    const part=doc.createElement('div');part.className='paa-tooltip-section';part.textContent=lines.join('\n');tip.appendChild(part);
  }else if(content.activation)text(content.activation);
  tip.appendChild(section);
  if(Array.isArray(content.notes)&&content.notes.filter(Boolean).length)text(content.notes.filter(Boolean).join('\n'));
  return true;
}
function renderAttacks(doc,section,text,kind){
  const lines=text.split('\n'),metric=line=>line.match(/^((?:(?:昼战(?:连击)?|夜战|单横|单纵|航空战|喷式强袭)(?:参考)?)?攻击力)：\s*(.+)$/);
  const groups=[];let group;
  for(let i=0;i<lines.length;i++){
    const line=lines[i],match=metric(line);
    if(!match&&i+1<lines.length&&metric(lines[i+1])){
      group={title:line,rows:[],notes:[]};groups.push(group);
    }else{
      if(!group){group={rows:[],notes:[]};groups.push(group);}
      if(match)group.rows.push({label:match[1]==='攻击力'?match[1]:match[1].replace(/攻击力$/,''),value:match[2]});
      else group.notes.push(line);
    }
  }
  if(groups.some(g=>!g.rows.length))return false;
  if(groups.length===1&&!groups[0].title){
    const g=groups[0],labels=g.rows.map(r=>r.label.replace(/参考$/,''));
    if(labels.every(label=>label!=='攻击力')){
      const heading=labels.every(label=>['单横','单纵'].includes(label))?'阵型':labels.every(label=>['昼战','夜战'].includes(label))?'攻击阶段':'攻击方式';
      const rows=g.rows.map((r,i)=>({title:labels[i],semanticTitle:true,rows:[{label:'攻击力'+(r.label.endsWith('参考')?'参考':''),value:r.value}],notes:i===g.rows.length-1?g.notes:[]}));
      return renderAttackTable(doc,section,rows,kind,heading);
    }
  }
  if(renderAttackTable(doc,section,groups,kind))return true;
  for(const g of groups){
    const item=doc.createElement('div');item.className='paa-tooltip-attack-group'+(g.title?' paa-tooltip-attack-named':'');
    if(g.title){const title=doc.createElement('div');title.className='paa-tooltip-attack-title';title.textContent=g.title;item.appendChild(title);}
    const values=doc.createElement('div');values.className='paa-tooltip-attack-values';
    for(const row of g.rows){
      const label=doc.createElement('span');label.className='paa-tooltip-attack-label';label.textContent=t(row.label);
      const value=doc.createElement('span');value.className='paa-tooltip-attack-value';value.textContent=mechanismDisplay.value(row.value);
      values.appendChild(label);values.appendChild(value);
    }
    item.appendChild(values);
    if(g.notes.length){const notes=doc.createElement('div');notes.className='paa-tooltip-attack-notes';notes.textContent=mechanismDisplay.text(g.notes.join('\n'));item.appendChild(notes);}
    section.appendChild(item);
  }
  return true;
}
function renderContent(doc,tip,text,kind){
  if(kind&&/\n\s*\n/.test(text)){
    for(const [index,part]of text.split(/\n\s*\n/).map(s=>s.trim()).filter(Boolean).entries()){
      const section=doc.createElement('div');section.className='paa-tooltip-section';
      if(index!==1||kind==='aaci'||!renderAttacks(doc,section,part,kind))renderContent(doc,section,part,kind);
      tip.appendChild(section);
    }
    return;
  }
  if(kind!=='aaci'){tip.textContent=kind?mechanismDisplay.text(text):text;return;}
  tip.className+=' paa-tooltip-aaci';let rows=null;
  for(const line of text.split('\n')){
    const match=line.match(/^\s*(\d+型)：\s*(\d+(?:\.\d+)?%|待确认)，(.+)$/);
    if(match){
      if(!rows){rows=doc.createElement('div');rows.className='paa-tooltip-aa-grid';
        for(const [i,text]of ['类型','发动率','击落效果'].entries()){
          const heading=doc.createElement('span');heading.className=['paa-tooltip-aa-type','paa-tooltip-aa-rate','paa-tooltip-aa-effect'][i]+' paa-tooltip-aa-head';heading.textContent=t(text);rows.appendChild(heading);
        }
        tip.appendChild(rows);}
      for(const [i,content]of match.slice(1).entries()){
        const cell=doc.createElement('span');cell.className=['paa-tooltip-aa-type','paa-tooltip-aa-rate','paa-tooltip-aa-effect'][i];
        cell.textContent=mechanismDisplay.value(content);rows.appendChild(cell);
      }
    }else{
      rows=null;const description=doc.createElement('div');description.textContent=mechanismDisplay.line(line)||'\u00a0';tip.appendChild(description);
    }
  }
}
module.exports=function useTooltip(React,root,scope,getStore){
  React.useEffect(()=>{
    const page=root.current;if(!page)return;
    const doc=page.ownerDocument,win=doc.defaultView;
    let tip=null,target=null,anchor=null,previousDescription=null,timer=null,leaveTimer=null,descriptionAdded=false,shownText=null,shownContent=null,shownTitle=null,pointerGuard=null,pendingPopover=null,lastPointer=null,fastTip=false;
    const popoverTimers=new Set();
    let followQuest=null;
    const hide=()=>{
      if(timer!==null){win.clearTimeout(timer);timer=null;}
      if(leaveTimer!==null){win.clearTimeout(leaveTimer);leaveTimer=null;}
      tip?.remove();tip=null;followQuest=null;shownText=null;shownContent=null;shownTitle=null;fastTip=false;
      if(anchor&&descriptionAdded){if(previousDescription===null)anchor.removeAttribute('aria-describedby');else anchor.setAttribute('aria-describedby',previousDescription);}
      target=null;anchor=null;descriptionAdded=false;
    };
    // Tooltips can contain cached source text or DOM labels from the previous
    // locale. Dismiss immediately; the next hover renders the current locale.
    const unsubscribeLocale=subscribeLocale(hide);
    const cancelLeave=()=>{if(leaveTimer!==null){win.clearTimeout(leaveTimer);leaveTimer=null;}};
    const instant=node=>node?.dataset.questDescription||node?.dataset.tooltipInstant==='true';
    const scheduleLeave=()=>{
      if(!tip||instant(target)){hide();return;}
      if(leaveTimer===null)leaveTimer=win.setTimeout(hide,fastTip?EQUIPMENT_CLOSE_DELAY:CLOSE_DELAY);
    };
    const visible=node=>node?.isConnected&&page.contains(node)&&node.getClientRects().length>0&&!node.closest('[hidden],[inert],[aria-hidden="true"]');
    const display=pointerX=>{
      timer=null;
      if(!visible(target)||!visible(anchor)||!target.dataset.tooltip||!tooltipAllowed(target)){hide();return;}
      tip=doc.createElement('div');tip.className='paa-tooltip';tip.id=`paa-tip-${++nextId}`;tip.setAttribute('role','tooltip');
      if(target.dataset.tooltipSize==='large')tip.setAttribute('data-tooltip-size','large');
      if(page.dataset?.windowsFont)tip.setAttribute('data-windows-font',page.dataset.windowsFont);
      if(instant(target))tip.style.pointerEvents='none';
      if(target.dataset.questDescription)tip.setAttribute('lang','ja');
      else if(page.lang)tip.setAttribute('lang',page.lang);
      shownText=target.dataset.tooltip;shownContent=target.dataset.tooltipContent;shownTitle=target.dataset.tooltipTitle;
      let store;try{store=getStore?.();}catch(_){/* An unavailable inventory must not block the tooltip. */}
      const structured=shownContent&&renderStructured(doc,tip,shownContent,store);
      if(!structured)renderContent(doc,tip,shownText,target.dataset.mechanism);
      if(shownTitle&&!tip.querySelector('.paa-tooltip-heading')){
        const heading=doc.createElement('div');heading.className='paa-tooltip-heading';heading.textContent=shownTitle;
        if(tip.textContent===shownTitle)tip.textContent='';
        tip.prepend(heading);
      }
      const theme=win.getComputedStyle(page);
      for(const key of ['--paa-bg','--paa-card','--paa-text','--paa-line','--paa-good','--paa-bad','--paa-accent'])tip.style.setProperty(key,theme.getPropertyValue(key));
      const content=structured?JSON.parse(shownContent):null;
      fastTip=content?.kind==='equipment'||target.dataset.tooltipFast==='true';
      const columns=structured?Math.max(0,...content.sections.map(s=>s.columns.length)):0;
      tip.style.maxWidth=(structured?structuredWidth(content,win.innerWidth):Math.max(40,Math.min(360,win.innerWidth-16)))+'px';tip.style.maxHeight=Math.max(40,Math.min(structured?480:Infinity,win.innerHeight-16))+'px';
      if(columns>=4&&content.kind!=='equipment')tip.style.width=tip.style.maxWidth;
      tip.addEventListener('pointerenter',()=>{if(fastTip)scheduleLeave();else cancelLeave();});
      tip.addEventListener('pointerleave',event=>{if(!target?.contains(event.relatedTarget))scheduleLeave();});
      const attack=tip.querySelector('.paa-tooltip-attack-indexed');
      if(attack){
        if(attack.querySelectorAll('thead th').length>=4)tip.style.maxWidth=Math.max(40,Math.min(440,win.innerWidth-16))+'px';
        tip.style.width=tip.style.maxWidth;
      }
      // During a flight, keep new tooltips inside their dialog or document so
      // they remain usable under the transparent animation layer.
      if(typeof tip.showPopover==='function'&&!page.querySelector('.paa-airstrike-layer:popover-open')){tip.setAttribute('popover','manual');doc.body.appendChild(tip);tip.showPopover();}
      else (anchor.closest('dialog[open]')||doc.body).appendChild(tip);
      if(content?.kind==='equipment')fitEquipmentStats(tip);
      const rect=anchorRect(anchor),size=tip.getBoundingClientRect(),viewport={width:win.innerWidth,height:win.innerHeight};
      const quest=target.dataset.questDescription?{titleTop:target.closest('h4,li')?.getBoundingClientRect().top??rect.top,x:pointerX}:null;
      const xy=position(rect,size,viewport,quest);
      tip.style.left=xy.left+'px';tip.style.top=xy.top+'px';
      if(quest)followQuest=x=>{
        if(!Number.isFinite(x)||x===quest.x)return;
        quest.x=x;tip.style.left=position(rect,size,viewport,quest).left+'px';
      };
      previousDescription=anchor.getAttribute('aria-describedby');anchor.setAttribute('aria-describedby',[previousDescription,tip.id].filter(Boolean).join(' '));descriptionAdded=true;
    };
    const show=event=>{
      // Opening the flight layer can restore focus to the map while the pointer
      // remains on the squadron; keep its tooltip until the pointer leaves.
      if(event.type==='focusin'&&tip&&target?.matches?.('.paa-airbase-strip:hover')&&
        page.querySelector('.paa-airstrike-layer')&&!target.contains(event.target))return;
      if(pointerGuard&&event.type?.startsWith('pointer')){
        const dx=event.clientX-pointerGuard.x,dy=event.clientY-pointerGuard.y;
        if(Number.isFinite(dx)&&Number.isFinite(dy)&&dx*dx+dy*dy>16)pointerGuard=null;
        else {hide();return;}
      }
      if(event.buttons){hide();return;}
      const pointer=event.type?.startsWith('pointer'),group=pointer?event.target.closest?.('[data-equipment-tooltip-group]'):null;
      const inGroup=group&&equipmentHoverContains(group,event.clientX,event.clientY);
      let next=event.target.closest?.('[data-tooltip]');
      if(inGroup)next=group;
      if(pointer&&!inGroup&&next?.hasAttribute?.('data-tooltip-focus-only')){scheduleLeave();return;}
      if(!next||!page.contains(next)||!next.dataset.tooltip||!tooltipAllowed(next)){scheduleLeave();return;}
      if(next===target){cancelLeave();if(pointer)followQuest?.(event.clientX);return;}
      hide();target=next;
      const control=event.target.closest('button,input,select');
      anchor=next.dataset.tooltipAnchorSelf==='true'?next:control&&next.contains(control)?control:next.querySelector('button,input,select')||next;
      // Equipment and explicitly marked value breakdowns follow the pointer immediately.
      if(instant(next)||pointer&&(equipmentTooltipTarget(next)||next.dataset.tooltipFast==='true'))display(event.clientX);
      else timer=win.setTimeout(display,350);
    };
    const leave=event=>{if(target?.contains(event.relatedTarget)||(!fastTip&&!instant(target)&&tip?.contains(event.relatedTarget)))return;scheduleLeave();};
    const focusLeave=event=>{if(!event.target||target?.contains(event.target)||anchor?.contains(event.target))hide();};
    const dismiss=event=>{if(!tip?.contains(event.target))hide();};
    const guardPointer=event=>{if(Number.isFinite(event.detail?.x)&&Number.isFinite(event.detail?.y)){pointerGuard=event.detail;hide();}};
    // Track real pointer clicks while a lightweight picker is open. React can
    // remove the picker after the click, exposing a different tooltip target
    // under the same pointer without any deliberate hover by the player.
    const trackPointer=event=>{if(Number.isFinite(event.clientX)&&Number.isFinite(event.clientY))lastPointer={x:event.clientX,y:event.clientY};};
    const trackPopover=event=>{
      trackPointer(event);pendingPopover=null;
      if(!lastPointer)return;
      const nodes=[...page.querySelectorAll('.paa-area-panel,.paa-fleet-target-menu,.paa-fleet-import-menu,.paa-practice-training-panel,.paa-wb-priority-menu')].filter(visible);
      if(nodes.length)pendingPopover={nodes,position:{...lastPointer}};
    };
    const checkPopover=event=>{
      const pending=pendingPopover;pendingPopover=null;
      if(!pending||event.detail===0)return;
      const id=win.setTimeout(()=>{
        popoverTimers.delete(id);
        const dx=(lastPointer?.x??pending.position.x)-pending.position.x,dy=(lastPointer?.y??pending.position.y)-pending.position.y;
        if(dx*dx+dy*dy<=16&&pending.nodes.some(node=>!visible(node))){pointerGuard=pending.position;hide();}
      },0);
      popoverTimers.add(id);
    };
    const escape=event=>{if(event.key==='Escape')hide();};
    page.addEventListener('pointerover',show);page.addEventListener('pointermove',show);page.addEventListener('pointerout',leave);
    page.addEventListener('focusin',show);page.addEventListener('focusout',focusLeave);page.addEventListener(POINTER_GUARD,guardPointer);doc.addEventListener('pointerdown',dismiss,true);doc.addEventListener('pointerdown',trackPopover,true);doc.addEventListener('pointermove',trackPointer,true);doc.addEventListener('click',dismiss,true);doc.addEventListener('click',checkPopover,true);page.addEventListener('dragstart',hide);doc.addEventListener('keydown',escape);
    win.addEventListener('blur',hide);win.addEventListener('scroll',dismiss,true);win.addEventListener('resize',hide);win.visualViewport?.addEventListener('resize',hide);
    const observer=new win.MutationObserver(()=>{
      if(!target)return;
      if(!visible(target)||!visible(anchor)||!target.dataset.tooltip){hide();return;}
      if(!tip)return;
      const {tooltip,tooltipContent,tooltipTitle,tooltipLive,mechanism}=target.dataset;
      if(shownContent!==tooltipContent||shownTitle!==tooltipTitle){hide();return;}
      if(shownText===tooltip)return;
      // Keep focus and the existing popover for ticking plain-text hints only.
      if(tooltipLive==='true'&&!tooltipContent&&!tooltipTitle&&!mechanism){shownText=tooltip;tip.textContent=tooltip;}
      else hide();
    });
    observer.observe(page,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','inert','open','aria-hidden','data-tooltip','data-tooltip-content','data-tooltip-title']});
    for(let node=page.parentElement;node;node=node.parentElement)observer.observe(node,{attributes:true,attributeFilter:['hidden','inert','class','style','aria-hidden']});
    return()=>{
      unsubscribeLocale();observer.disconnect();hide();page.removeEventListener('pointerover',show);page.removeEventListener('pointermove',show);page.removeEventListener('pointerout',leave);
      for(const id of popoverTimers)win.clearTimeout(id);popoverTimers.clear();
      page.removeEventListener('focusin',show);page.removeEventListener('focusout',focusLeave);page.removeEventListener(POINTER_GUARD,guardPointer);doc.removeEventListener('pointerdown',dismiss,true);doc.removeEventListener('pointerdown',trackPopover,true);doc.removeEventListener('pointermove',trackPointer,true);doc.removeEventListener('click',dismiss,true);doc.removeEventListener('click',checkPopover,true);page.removeEventListener('dragstart',hide);doc.removeEventListener('keydown',escape);
      win.removeEventListener('blur',hide);win.removeEventListener('scroll',dismiss,true);win.removeEventListener('resize',hide);win.visualViewport?.removeEventListener('resize',hide);
    };
  },[scope]);
};
module.exports.position=position;
module.exports.anchorRect=anchorRect;
module.exports.tooltipAllowed=tooltipAllowed;
module.exports.equipmentHoverContains=equipmentHoverContains;
module.exports.equipmentOwnedCount=equipmentOwnedCount;
module.exports.renderContent=renderContent;
module.exports.renderStructured=renderStructured;
module.exports.structuredWidth=structuredWidth;
module.exports.fitEquipmentStats=fitEquipmentStats;
