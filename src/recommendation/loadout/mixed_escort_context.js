'use strict';
// Enable role-sharing only for a selected route which actually reaches a
// surface battle and contains submarines. Pure-submarine objectives must
// retain their dedicated ASW policy. Missing route evidence is not a match.
const routeData=require('../../shared/route_data');
const {submarineEncounters}=require('../../domain/combat/asw_combat');
const contexts=new WeakMap();
function mixedEscortContext(profile){
  if(!profile?.area||!profile.targetNodes?.length||!profile.routePaths?.length)return null;
  if(contexts.has(profile))return contexts.get(profile);
  const result=readContext(profile);contexts.set(profile,result);return result;
}
function readContext(profile){
  const paths=profile.routePaths.map(path=>path.nodes).filter(Array.isArray);
  const selected=new Set(paths.flat());
  let map;try{map=routeData.getEncounter(profile.area);}catch(_){return null;}
  const targets=profile.targetNodes.filter(id=>selected.has(id));
  if(!targets.length||targets.some(id=>map.nodes[id]?.kind!=='battle'))return null;
  const preview=profile.mapPreview?.nodes||[];
  if(targets.some(id=>{
    const node=preview.find(row=>row.id===id);
    return !node||node.submarineFlagship!==false||node.threatStatus!=='qualitative'||
      node.boss&&(!node.bossFlagship?.identityVerified||!node.bossFlagship?.type||/潜水/.test(node.bossFlagship.type));
  }))return null;
  // Preview nodes are scoped to the selected gauge/phase. Do not activate
  // role sharing because another phase of the same node contains submarines.
  const subNodes=preview.filter(node=>selected.has(node.id)&&['asw','battle'].includes(node.kind)&&node.submarines?.maximum>0);
  const subIds=new Set(subNodes.map(node=>node.id));
  if(!subNodes.length||!submarineEncounters(profile).some(node=>subIds.has(node.id)))return null;
  const ground=targets.some(id=>/陸上|沿岸砲台/.test(preview.find(node=>node.id===id)?.bossFlagship?.type||''));
  return {submarineCount:Math.max(...subNodes.map(node=>node.submarines.maximum)),ground,
    coastal:profile.area==='7-4'&&targets.includes('P')};
}
// The 7-4 coastal strategy already proved a stronger three-escort floor.
// Elsewhere preserve the original fleet's useful ASW up to the observed
// maximum, including readiness and any existing opening torpedo.
function preservesMixedEscort(base,next,context){
  if(!context||next.aswCombat?.status!=='known'||base.aswCombat?.status!=='known')return false;
  const count=context.coastal?3:Math.min(base.openingAswCount,context.submarineCount);
  const readiness=context.coastal?.5:base.aswCombat.readiness;
  if(!Number.isFinite(readiness)||!Number.isFinite(next.aswCombat.readiness))return false;
  if(!context.coastal&&(base.aswCombat.nodes||[]).some(node=>{
    const candidate=(next.aswCombat.nodes||[]).find(row=>row.id===node.id);
    return !Number.isFinite(node.readiness)||!Number.isFinite(candidate?.readiness)||candidate.readiness+1e-9<node.readiness;
  }))return false;
  return next.openingAswCount>=count&&next.aswCombat.readiness+1e-9>=readiness&&
    (next.groundAttack?.bonus??0)+1e-9>=(base.groundAttack?.bonus??0)&&
    (next.openingTorpedoCount??0)>=(base.openingTorpedoCount??0);
}
module.exports={mixedEscortContext,preservesMixedEscort};
