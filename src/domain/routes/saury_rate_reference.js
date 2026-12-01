'use strict';
const observations=require('../../../data/saury_2026_observations.json');
const {nodes}=require('./saury');

// These are observations of mixed fleets and fishing histories, not a fresh
// fishing-ground baseline or a calibrated multiplier for this fleet.
function points(area,field,error){
  return (nodes[area]||[]).map(node=>{
    const local=!error&&field?.points?.find(point=>point.node===node);
    if(local&&Number.isFinite(local.rate))return {node,kind:'local',rate:local.rate,total:local.total,
      interval:local.interval,possiblyDepleted:local.possiblyDepleted};
    const counts=observations.points[area]?.[node];
    return counts?{node,kind:'community',rate:counts[0]/counts[1],drops:counts[0],total:counts[1],
      possiblyDepleted:!!local?.possiblyDepleted}: {node,kind:'unknown',rate:null};
  });
}
module.exports={points,observations};
