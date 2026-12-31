'use strict';

// Display-only reachability for the selected gauge's canonical map state.
// Do not turn this into a fleet-routing decision.
const routeData=require('../../shared/route_data');
const {isTerminal,phasePoints}=require('../../domain/routes/route_policy');
const manifest=require('../../../data/sortie/maps/index.json');
const cache=new Map();
// Unlock objectives are not Boss gauges. Use the authored objective only to
// check that the display graph reaches it, never to create a connection.
const gimmickTargets=new Map(Object.entries(require('../../../data/normal_route_guides.json').maps)
  .filter(([,guide])=>guide.phase==='gimmick').map(([key,guide])=>[key.split(':')[0],[guide.target]]));

function phaseVisibility(area,phase){
  if(!area||!phase)return null;
  const key=`${area}:${phase}`;
  if(cache.has(key))return cache.get(key);
  let map;try{map=routeData.getRoute(area);}catch(_){return null;}
  const physical=manifest.maps[area];
  const targets=phase==='gimmick'?gimmickTargets.get(area):map.bossPhases?.[phase];
  if(!targets?.length||!map.graphComplete||!physical?.lines||Object.keys(map.bossPhases||{}).length<2)return null;
  const nodes=new Set(['start']),edges=new Set(),queue=['start'];
  // A selected gauge shows its own map, rather than routes unlocked later.
  const blocked=new Set([...(map.unavailableByPhase?.[phase]||[]),
    ...(map.uncertainAvailabilityByPhase?.[phase]||[])]);
  const points=phasePoints(map,phase),unresolved=new Set(map.unresolvedNodes||[]);
  const scopedForks=new Set(points.filter(point=>point.phase===phase).map(point=>point.from));
  while(queue.length){
    const from=queue.shift();
    if(isTerminal(map,from,phase))continue;
    if(unresolved.has(from))return null;
    const phaseFixed=map.fixedEdges?.[`${from}#${phase}`],fixed=phaseFixed??map.fixedEdges?.[from];
    if(phaseFixed)scopedForks.add(from);
    // An atlas may include a later-stage line between two already visible
    // nodes. Match sprites only after traversing the reviewed stage graph.
    const destinations=fixed?[fixed]:points.filter(point=>point.from===from).flatMap(point=>point.destinations);
    for(const to of destinations){
      if(blocked.has(to))continue;
      edges.add(`${from}>${to}`);
      if(!nodes.has(to)){nodes.add(to);queue.push(to);}
    }
  }
  // If the graph does not connect to its stage's target, filtering is unsafe.
  if(!targets.some(node=>nodes.has(node)))return null;
  const lineKeys=new Set(Object.keys(physical.lines).filter(key=>{
    const [from,to]=key.split('>');
    return edges.has(`${physical.starts.includes(from)?'start':from}>${to}`);
  }));
  const result={nodes,edges,lineKeys,scopedForks};cache.set(key,result);return result;
}

// A documented selection may be absent from an incomplete display graph.
// Preserve the full-map fallback for it, but never let a stale selection
// reopen a phase-locked node or continue past a phase-specific endpoint.
function visibilityForPaths(area,phase,paths){
  const visibility=phaseVisibility(area,phase);
  // An unlock chart is the pre-unlock state even if a saved highlight
  // skips a junction before reaching a later node.
  if(!visibility||phase==='gimmick')return visibility;
  const map=routeData.getRoute(area);
  for(const path of paths){
    const missing=path.findIndex((to,i)=>!visibility.edges.has(`${path[i-1]||'start'}>${to}`));
    if(missing<0)continue;
    const from=path[missing-1]||'start';
    if(!visibility.scopedForks.has(from)&&!map.deadEnds?.includes(`${from}#${phase}`)&&
      !map.unavailableByPhase?.[phase]?.includes(path[missing]))return null;
  }
  return visibility;
}

function stagePreview(area,preview,phase,paths){
  const visibility=visibilityForPaths(area,phase,paths);
  if(!visibility||!preview?.nodes)return preview;
  return {...preview,nodes:preview.nodes.filter(node=>visibility.nodes.has(node.id)),
    edges:(preview.edges||[]).filter(edge=>visibility.edges.has(`${edge.from}>${edge.to}`))};
}

module.exports={phaseVisibility,visibilityForPaths,stagePreview};
