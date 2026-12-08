'use strict';
const metricTooltips=require('./metric_tooltips');
const {equipmentIconUrl}=require('../../application/models/equipment_detail');
const {orderStats}=require('../../application/models/equipment_stats_order');
const {shipName}=require('../shell/model');
const {t}=require('../../shared/i18n');
require('../i18n/workbench_catalog');
const equipmentTypes=require('../i18n/equipment_types');
const {equipmentAirPower}=require('../i18n/metric_display');
function equipmentTooltip(item){return item?[item.tooltip||item.name,equipmentTypes.line(item.equipmentTypeId??item.aircraftType,item.equipmentTypeName),item.statsText].filter(Boolean).join('\n'):'';}
function equipmentTooltipProps(item,notes=[]){
  if(!item)return {'data-tooltip':t('空槽')};
  const input=[...(item.stats||[]),...(item.airPowerText!==undefined?[['制空',item.airPowerText]]:[])],rows=[],statKeys=[];
  // Older callers can provide plain label/value pairs. New equipment models
  // carry stable stat IDs so translation never controls fit highlighting.
  const inputKeys=[...(item.stats||[]).map((row,index)=>item.statKeys?.[index]||(row[0]==='命中'?'accuracy':null)),
    ...(item.airPowerText!==undefined?['airPower']:[])];
  const {values,keys}=orderStats(input,inputKeys);
  const fitDelta=item.gunFit?.known?Number(item.gunFit.delta):0,roundedFit=Number.isFinite(fitDelta)?Number(fitDelta.toFixed(1)):0;
  for(let i=0;i<values.length;i+=2){
    rows.push([...values[i],...(values[i+1]||['',''])]);
    statKeys.push([keys[i]||null,keys[i+1]||null]);
  }
  return metricTooltips.attributes({kind:'equipment',title:item.tooltip||item.name,compact:true,
    equipmentTitle:item.displayTitle||null,
    blueBonusContext:item.blueBonusContext||null,
    equipmentMasterId:item.masterId??null,equipmentTypeId:item.equipmentTypeId??item.aircraftType??null,equipmentTypeName:item.equipmentTypeName||null,equipmentIcon:item.icon||null,sections:values.length?
    [{layout:'equipment-stats',columns:['属性','数值','属性','数值'],rows,statKeys,numeric:[1,3],fitTone:roundedFit>0?'positive':roundedFit<0?'negative':null}]:[],notes:[...notes,item.gunFitNote,
      item.stats?.length?'':item.stats?'无属性加成':'装备属性资料待同步'].filter(Boolean)},
    [equipmentTooltip(item),item.airPowerText!==undefined?`${t('制空')}：${equipmentAirPower(item.airPowerText)}`:'',...notes].filter(Boolean).join('\n'));
}
const {equipmentMasterItem,equipmentItem,withAirPower,withGunFit,withBlueContext}=require('../../application/models/equipment_detail');

function rosterRows(store){
  const busy=new Set((store.info?.fleets||[]).filter(f=>Number(f.api_mission?.[0])!==0)
    .flatMap(f=>f.api_ship||[]).filter(id=>id>0));
  const repairing=new Set((store.info?.repairs||[]).map(row=>Number(typeof row==='object'?row.api_ship_id:row)));
  return Object.entries(store.info?.ships||{}).map(([key,ship])=>{
    const id=Number(key),master=store.const?.$ships?.[ship.api_ship_id];
    return {id,name:master?.api_name||`舰娘 #${id}`,level:Number(ship.api_lv||0),
      label:shipName(store,id),unavailable:busy.has(id)?'远征中':
        repairing.has(id)||ship.api_situation===2?'修理中':null};
  }).sort((a,b)=>b.level-a.level||a.id-b.id);
}
const nodeKind={start:'出发',battle:'水上战',nightBattle:'夜战',asw:'对潜战',
  aerialCombat:'航空战',aerialRaid:'空袭',noBattle:'无战斗',resources:'资源',transport:'运输卸载',
  item:'资源',whirlpool:'涡潮',activeBranch:'能动分岐',airRecon:'航空侦察',unknown:'资料不足'};
const {portraitUrl,shipPortrait}=require('../../application/models/portrait');
function fleetRows(store,scheme){
  return (scheme?.ships||[]).map((entry,index)=>{
    const ship=store.info?.ships?.[entry.id],master=store.const?.$ships?.[ship?.api_ship_id];
    const slots=entry.slots||ship?.api_slot||[];
    const gearIcons=[];
    const equipmentRow=(id,slot)=>{
      if(id<=0)return null;
      const item=store.info?.equips?.[id],equipment=store.const?.$equips?.[item?.api_slotitem_id];
      const name=equipment?.api_name||'未知装备',extra=slot==='ex';
      const tooltip=`${extra?'增设':`${slot+1} 槽`} · ${name}`+
        (item?.api_level>0?` ★${item.api_level}`:'')+
        (item?.api_alv>0?` · 熟练度 ${item.api_alv}`:'');
      gearIcons.push(withBlueContext(entry,withGunFit(store,entry,equipmentItem(store,id,slot)),slot)||{id,slot,extra,name,tooltip,
        icon:equipmentIconUrl(equipment?.api_type?.[3])});
      return tooltip;
    };
    const gear=slots.map(equipmentRow).filter(Boolean);
    const extra=entry.ex??ship?.api_slot_ex;
    if(extra>0)gear.push(equipmentRow(extra,'ex'));
    return {id:entry.id,name:master?.api_name||`舰娘 #${entry.id}`,level:ship?.api_lv||'?',
      type:store.const?.$shipTypes?.[master?.api_stype]?.api_name||'',flagship:index===0,
      ...shipPortrait(store,ship),gear,gearIcons};
  });
}
const {routeReasons}=require('../../application/models/route_reasons');
function mapLayout(preview){
  if(!preview?.nodes?.length)return null;
  const ids=new Set(preview.nodes.map(n=>n.id)),depth=new Map([['start',0]]),queue=['start'];
  for(let i=0;i<queue.length;i++)for(const edge of preview.edges||[]){
    if(edge.from===queue[i]&&ids.has(edge.to)&&!depth.has(edge.to)){
      depth.set(edge.to,depth.get(edge.from)+1);queue.push(edge.to);
    }
  }
  const groups=new Map();
  for(const node of preview.nodes){
    if(!depth.has(node.id))continue;
    const d=depth.get(node.id);if(!groups.has(d))groups.set(d,[]);groups.get(d).push(node);
  }
  const layers=Math.max(...groups.keys())+1;
  const width=Math.max(360,layers*72+24),height=Math.max(160,Math.max(...[...groups.values()].map(g=>g.length))*66+40);
  const nodes=[...groups].flatMap(([d,group])=>group.sort((a,b)=>a.id.localeCompare(b.id)).map((n,i)=>({...n,
    x:28+d*(width-56)/Math.max(1,layers-1),y:height/2+(i-(group.length-1)/2)*66})));
  return {width,height,nodes,edges:(preview.edges||[]).filter(e=>depth.has(e.from)&&depth.has(e.to))};
}
module.exports={equipmentIconUrl,equipmentItem,equipmentMasterItem,equipmentTooltip,equipmentTooltipProps,withAirPower,withGunFit,withBlueContext,rosterRows,nodeKind,portraitUrl,shipPortrait,fleetRows,routeReasons,mapLayout};
