'use strict';
// The private archive may also contain imported reports. Do not forward
// raw records, paths, account IDs, battle fingerprints or opponent profiles.
function pick(row,fields){
  return Object.fromEntries(fields.filter(key=>Object.hasOwn(row,key)&&
    (row[key]===null||['number','string','boolean'].includes(typeof row[key]))).map(key=>[key,row[key]]));
}
function battlePage(page,{offset=0}){
  if(page.pending||page.error)return {status:'not_ready'};
  const items=page.items.map(row=>({
    ...pick(row,['at','endAt','mode','source','area','fleet','partial','match','rank','combined']),
    nodes:(row.nodes||[]).map(node=>pick(node,['at','node','cell','boss','rank','mvp','escortMvp','smoke','airState',
      'support','nightSupport','flagshipSunk','dropShipId','exp','airBaseWaves'])),
    outcome:pick(row.outcome||{},['eligible','arrived','rank','flagship','reason']),
    forecast:row.forecast?pick(row.forecast,['model','routeKey','target','samples','arrival','sVictory','aOrBetter','bossS','flagship']):null
  }));
  return {status:'ready',items,total:page.total,matched:page.matched,eligible:page.eligible,
    calibration:page.calibration.map(group=>pick(group,['area','model','metric','band','count','predicted','actual','bias'])),
    offset,nextOffset:offset+items.length<page.total?offset+items.length:null};
}
module.exports={battlePage};
