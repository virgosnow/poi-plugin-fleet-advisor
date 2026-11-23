'use strict';
const gunFit=require('../../domain/combat/gun_fit');
const path=require('path'),{pathToFileURL}=require('url');
const {orderStats}=require('./equipment_stats_order');
const equipmentIcons=new Map(require('../../../data/equip_icon_index.json').icons.map(icon=>
  [icon.t3,pathToFileURL(path.join(__dirname,'../../../data/icons',icon.file)).href]));
const equipmentIconUrl=type=>equipmentIcons.get(Number(type))||null;
function withAirPower(item,reading,shipId,{current=false}={}){
  if(!item||![6,7,8,9,10,11,25,26,41,45,56,57,58,59].includes(item.aircraftType)||item.slot==='ex')return item;
  const participates=[6,7,8,11,26,45,56,57,58].includes(item.aircraftType);
  const slot=reading?.slots?.find(s=>s.shipId===shipId&&s.slot===item.slot&&s.itemId===item.id);
  const known=slot&&!slot.unknown&&Number.isFinite(slot.min)&&Number.isFinite(slot.max);
  const text=!participates?'0':!reading?'待计算':!known?'待确认':slot.min===slot.max?String(slot.min):`${slot.min}–${slot.max}`;
  return {...item,airPowerText:text,airPowerBasis:current?'制空按当前搭载':'制空按出击前满载'};
}
function equipmentMasterItem(master,item={},id=0,slot=null,typeNames){
  if(!master)return null;
  const name=master.api_name||'未知装备',extra=slot==='ex';
  const interceptor=Number(master.api_type?.[2])===48;
  const fields=[['api_houg','火力','firepower'],['api_raig','雷装','torpedo'],['api_baku','爆装','bomber'],['api_tyku','对空','antiAir'],['api_tais','对潜','antiSubmarine'],['api_saku','索敌','lineOfSight'],['api_houm',interceptor?'对爆':'命中',interceptor?'bomberDefense':'accuracy'],['api_houk',interceptor?'迎击':'回避',interceptor?'interception':'evasion'],['api_souk','装甲','armor']];
  const values=[],statKeys=[];
  for(const [key,label,statKey]of fields){const n=Number(master[key]);if(Number.isFinite(n)&&n!==0){values.push([label,`${n>0?'+':''}${n}`]);statKeys.push(statKey);}}
  if(Number(master.api_leng)>0){values.push(['射程',({1:'短',2:'中',3:'长',4:'超长',5:'超超长'}[master.api_leng]||String(master.api_leng))]);statKeys.push('range');}
  if(Number(master.api_distance)>0){values.push(['航程',String(master.api_distance)]);statKeys.push('flightRange');}
  const sorted=orderStats(values,statKeys),stats=sorted.values.map(row=>row.join(' '));
  const typeId=Number(master.api_type?.[2]);
  const masterId=Number(item.api_slotitem_id??master.api_id);
  return {id,masterId:Number.isSafeInteger(masterId)&&masterId>0?masterId:null,slot,extra,name,aircraftType:typeId,equipmentTypeId:Number.isSafeInteger(typeId)&&typeId>0?typeId:null,
    equipmentTypeName:typeNames?.[typeId]?.api_name||null,stats:sorted.values,statKeys:sorted.keys,statsSummary:stats.map(s=>s.replace(' ','')).join(' '),statsText:stats.length?'基础属性：'+stats.join(' · '):'',icon:equipmentIconUrl(master.api_type?.[3]),
    displayTitle:{name,slot,extra,improvement:Number(item.api_level)||0,proficiency:Number(item.api_alv)||0},
    tooltip:(slot===null?'':`${extra?'增设':`${Number(slot)+1} 槽`} · `)+name+(item.api_level>0?` ★${item.api_level}`:'')+(item.api_alv>0?` · 熟练度 ${item.api_alv}`:'')};
}
function equipmentItem(store,id,slot){
  const item=store.info?.equips?.[id],master=store.const?.$equips?.[item?.api_slotitem_id];
  return id>0?equipmentMasterItem(master,item,id,slot,store.const?.$equipTypes):null;
}
function withGunFit(store,entry,item){
  if(!item||![1,2,3].includes(item.aircraftType)||!entry?.id)return item;
  const result=gunFit.fitChange(store,entry.id,entry,item.slot,item.id);
  if(!result.applicable)return item;
  const rounded=n=>Number(n.toFixed(1));
  const signed=n=>`${rounded(n)>=0?'+':''}${rounded(n)}`;
  const base=Number(store.const?.$equips?.[store.info?.equips?.[item.id]?.api_slotitem_id]?.api_houm||0);
  const hasFit=result.known&&rounded(result.delta)!==0;
  const accuracy=result.known?`${signed(base+result.delta)}${hasFit?`（${signed(result.delta)}）`:''}`:`${signed(base)}（待确认）`;
  const stats=[],statKeys=[];
  for(const [index,row]of (item.stats||[]).entries()){
    const key=item.statKeys?.[index];
    if(key==='accuracy'||['命中','适重','适重总计'].includes(row[0]))continue;
    stats.push(row);statKeys.push(key||null);
  }
  stats.push(['命中',accuracy]);statKeys.push('accuracy');
  const sorted=orderStats(stats,statKeys);
  return {...item,gunFit:result,stats:sorted.values,statKeys:sorted.keys,statsSummary:sorted.values.map(row=>row.join('')).join(' '),
    gunFitNote:result.known?(hasFit?`括号内为昼战适重${result.estimated?'（预估）':''}`:result.estimated?'适重预估':''):'适重待确认'};
}

// Keep only draft identity in the DOM; the blue bonus is calculated on hover.
function withBlueContext(entry,item,slot=item?.slot){
  if(!item||!entry?.id||!Array.isArray(entry.slots)||!Number.isInteger(Number(item.id))||Number(item.id)<=0)return item;
  if(slot!=='ex'&&(!Number.isInteger(slot)||slot<0||slot>=entry.slots.length))return item;
  return {...item,blueBonusContext:{shipId:entry.id,slots:entry.slots.slice(),ex:entry.ex??-1,slot,equipmentId:item.id}};
}
module.exports={equipmentIconUrl,equipmentMasterItem,equipmentItem,withAirPower,withGunFit,withBlueContext};
