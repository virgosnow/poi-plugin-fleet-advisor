'use strict';
const routeData=require('../../shared/route_data');

// These maps can retain api_cleared across a monthly reset. An active pair,
// even 0/N, always takes precedence. An explicit null or partial pair means
// the observation is unusable, not that the counters were removed on clear.
const monthly=new Set(['1-5','1-6','2-5','3-5','4-5','5-5','5-6','6-5','7-2','7-3','7-4','7-5']);
function countersAbsent(row){
  return !Object.hasOwn(row,'api_required_defeat_count')&&!Object.hasOwn(row,'api_defeat_count');
}

// Returns the final gauge number only for a verified counterless map clear.
// poi may reset api_gauge_num to 1 even on a multi-gauge map (e.g. 7-2).
// The mapinfo sync stamp belongs to the current account and JST month.
function clearedGaugeCount(store,area){
  if(!monthly.has(area)||store?.airbaseSync?.complete!==true)return 0;
  const maps=store.info?.maps,id=Number(area.replace('-','')),row=maps?.[id];
  if(maps?.[11]?.api_id!==11||row?.api_id!==id||row.api_cleared!==1||
    row.api_gauge_type!==1||!countersAbsent(row))return 0;
  const count=routeData.getEncounter(area).gauges.length;
  return row.api_gauge_num===1||row.api_gauge_num===count?count:0;
}

function observedGaugeNumber(store,area){
  return clearedGaugeCount(store,area)||Number(store?.info?.maps?.[Number(area.replace('-',''))]?.api_gauge_num);
}
function remainingTransport(store,area,phase){
  const row=store.info?.maps?.[Number(area.replace('-',''))];
  if(!row||row.api_gauge_type!==3||'gauge'+row.api_gauge_num!==phase)return null;
  const total=row.api_required_defeat_count,done=row.api_defeat_count;
  return Number.isSafeInteger(total)&&total>0&&Number.isSafeInteger(done)&&done>=0&&done<=total?total-done:null;
}
module.exports={resetsMonthly:area=>monthly.has(area),countersAbsent,clearedGaugeCount,observedGaugeNumber,remainingTransport};
