'use strict';
// Authored resource objectives may end at different safe return points.
// Keep a stable symbolic target for queries while walking the real nodes.
function targetNodes(area,target,bossNodes){
  if(target==='boss')return bossNodes||[];
  const guide=require('../../../data/normal_route_guides.json').maps[`${area}:${target}`];
  return guide?.category==='resource'&&Array.isArray(guide.targetNodes)?guide.targetNodes:[target];
}
module.exports={targetNodes};
