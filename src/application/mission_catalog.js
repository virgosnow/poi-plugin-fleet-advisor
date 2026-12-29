'use strict';
// Shared mission filtering and ordering for both UI and application queries.
const {normalizeName}=require('../shared/name_matching');
const {pickerQuery}=require('../shared/picker_search');
const {ITEM_ORDERS}=require('./models/expedition_model');
const INCOME_ORDERS={fuel:'燃料',ammo:'弹药',steel:'钢材',bauxite:'铝土'};
const MISSION_SORTS=Object.freeze(['number','short','long',...Object.keys(INCOME_ORDERS),...Object.keys(ITEM_ORDERS)]);
const MISSION_REGIONS={1:'镇守府',2:'南西诸岛',3:'北方',4:'西方',5:'南方',6:'中部',7:'南西'};
function missionRegion(m,masters={}){
  const world=Number(m.world??masters[m.missionId]?.api_maparea_id);
  return Number.isInteger(world)&&world>0&&MISSION_REGIONS[world]?String(world):'other';
}
function missionRegions(missions,masters={}){
  const keys=new Set(missions.map(m=>missionRegion(m,masters)));
  return ['1','2','3','7','4','5','6','other'].filter(key=>keys.has(key))
    .map(key=>{
      const numbers=key==='other'?[]:missions.filter(m=>missionRegion(m,masters)===key).map(m=>{
        // Lettered expeditions have internal numeric IDs; use the displayed
        // number so A/B/D/E missions are not mistaken for 100+ entries.
        const display=masters[m.missionId]?.api_disp_no??m.number??(m.missionId<100?m.missionId:'');
        return /^\d+$/.test(String(display))?Number(display):null;
      }).filter(number=>Number.isInteger(number)&&number>0);
      return {key,name:key==='other'?'其他':MISSION_REGIONS[key],start:numbers.length?Math.min(...numbers):null};
    });
}
function filterMissions(missions,summary,{query='',region='all',masters={}}={}){
  const words=normalizeName(query).toLowerCase().trim().split(/\s+/).filter(Boolean).map(pickerQuery);
  const aliases={燃料:'油 fuel',弹药:'弹 ammo 弾薬 彈藥',钢材:'钢 steel 鋼材',铝土:'铝 bauxite ボーキサイト 鋁土',高速修复材:'桶 修复 高速修復材',高速建造材:'建造 高速建造材',开发资材:'钉子 开发 開発資材 開發資材',改修资材:'螺丝 改修資材'};
  return missions.filter(m=>{
    if(region!=='all'&&missionRegion(m,masters)!==region)return false;
    if(!words.length)return true;
    const row=summary(m),rewards=row.rewards.flatMap(r=>[r.name,...(aliases[r.name]||'').split(' ')]);
    const text=normalizeName([m.missionId,row.number,row.name,row.time,...rewards].join(' ')).toLowerCase();
    return words.every(word=>word.matches(text,row.name,...rewards));
  });
}
function sortMissions(missions,summary,order='number'){
  return missions.slice().sort((a,b)=>{
    const left=summary(a),right=summary(b);let difference=0;
    if(INCOME_ORDERS[order]||ITEM_ORDERS[order]){
      const av=ITEM_ORDERS[order]?left.itemHourly:left.income?.hourly?.[INCOME_ORDERS[order]];
      const bv=ITEM_ORDERS[order]?right.itemHourly:right.income?.hourly?.[INCOME_ORDERS[order]];
      difference=Number(Number.isFinite(bv))-Number(Number.isFinite(av));
      if(!difference&&Number.isFinite(av))difference=bv-av;
    }else if(order==='short'||order==='long'){
      const knownLeft=Number.isFinite(left.minutes)&&left.minutes>0,knownRight=Number.isFinite(right.minutes)&&right.minutes>0;
      difference=Number(knownRight)-Number(knownLeft);
      if(!difference&&knownLeft)difference=(left.minutes-right.minutes)*(order==='long'?-1:1);
    }
    return difference||a.missionId-b.missionId;
  });
}
module.exports={INCOME_ORDERS,MISSION_SORTS,MISSION_REGIONS,missionRegion,missionRegions,filterMissions,sortMissions};
