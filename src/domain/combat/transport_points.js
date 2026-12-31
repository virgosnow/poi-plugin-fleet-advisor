'use strict';
// Standard transport gauges. The simulation retreats on heavy damage before
// unloading, and subsequent damage at the Boss cannot remove delivered cargo.
// https://zekamashi.net/kancolle-kouryaku/yusou-tp/
const shipTP={2:5,3:2,6:4,10:7,14:1,16:9,17:12,20:7,21:6,22:15};
const itemTP={24:8,30:5,43:1,46:2};

const hullTP=master=>(shipTP[master.api_stype]??0)+(master.api_name==='鬼怒改二'?8:0);
// Apply the A-rank reduction once to the full fleet, before any gauge cap.
const aVictoryTP=s=>Number.isFinite(s)?Math.floor(s*7/10):null;
function isTransportGauge(map,destination,stage,route){
  return !route?.priorGaugeCleared&&!route?.transportCleared&&route?.phase!=='gimmick'&&stage!=='after'&&stage!=='priorCleared'&&!!map?.gauges?.some(g=>g.mechanism==='transport'&&g.bossNode===destination);
}
function transportPoints(map,path,stage,projected,remaining=null,route){
  if(remaining===0||!isTransportGauge(map,path.at(-1),stage,route))return null;
  let s=0;
  if(path.some(id=>map.nodes[id]?.kind==='transport')){
    for(const {master,items} of projected){
      s+=hullTP(master);
      for(const item of items)s+=itemTP[item.type]??0;
    }
  }
  const cap=remaining??Infinity;
  return {s:Math.min(s,cap),a:Math.min(aVictoryTP(s),cap)};
}
module.exports={isTransportGauge,transportPoints,hullTP,itemTP,aVictoryTP};
