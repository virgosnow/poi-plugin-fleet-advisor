'use strict';
const guides=require('../../../data/normal_route_guides.json').maps;
// Authored resource objectives may end at different safe return points.
// Keep a stable symbolic target for queries while walking the real nodes.
function targetNodes(area,target,bossNodes){
  if(target==='boss')return bossNodes||[];
  const guide=guides[`${area}:${target}`];
  return guide?.category==='resource'&&Array.isArray(guide.targetNodes)?guide.targetNodes:[target];
}
function targetPhase(area,target){
  return target!=='boss'&&guides[`${area}:${target}`]?.phase==='gimmick'?'gimmick':undefined;
}
module.exports={targetNodes,targetPhase};
