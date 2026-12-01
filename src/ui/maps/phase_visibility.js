'use strict';

// Display-only reachability for the selected gauge's canonical map state.
// Do not turn this into a fleet-routing decision.
const routeData=require('../../shared/route_data');
const manifest=require('../../../data/sortie/maps/index.json');
const cache=new Map();

function phaseVisibility(area,phase){
  const key=`${area}:${phase||''}`;
  if(cache.has(key))return cache.get(key);
  let map;try{map=routeData.getRoute(area);}catch(_){return null;}
  const physical=manifest.maps[area];
  if(!phase||!map?.graphComplete||!physical?.lines||Object.keys(map.bossPhases||{}).length<2||!map.bossPhases?.[phase])return null;
  const nodes=new Set(['start']),edges=new Set(),queue=['start'];
  // A selected gauge shows its own map, rather than routes unlocked later.
  const blocked=new Set([...(map.unavailableByPhase?.[phase]||[]),
    ...(map.uncertainAvailabilityByPhase?.[phase]||[])]);
  const terminal=new Set([...(map.bossNodes||[]),...(map.terminalNodes||[])]);
  const dead=new Set(map.deadEnds||[]),unresolved=new Set(map.unresolvedNodes||[]);
  while(queue.length){
    const from=queue.shift();
    if(terminal.has(from)||dead.has(`${from}#${phase}`))continue;
    if(unresolved.has(from))return null;
    const phaseFixed=map.fixedEdges?.[`${from}#${phase}`],fixed=phaseFixed??map.fixedEdges?.[from];
    let points=(map.branchPoints||[]).filter(point=>point.from===from&&(!point.phase||point.phase===phase));
    const scoped=points.some(point=>point.phase===phase);
    if(scoped)points=points.filter(point=>point.phase===phase);
    const reviewed=fixed?[fixed]:points.flatMap(point=>point.destinations||[]);
    // Generic graph "dead ends" describe routes to the target, not necessarily
    // the end of the physical map. Keep unscoped physical exits as uncertain
    // alternatives; a phase-specific rule is authoritative for its own fork.
    const physicalExits=Object.keys(physical.lines).flatMap(key=>{
      const [source,to]=key.split('>');
      return (from==='start'?physical.starts.includes(source):source===from)?[to]:[];
    });
    const destinations=[...new Set(phaseFixed||scoped?reviewed:[...reviewed,...physicalExits])];
    if(!destinations.length&&!dead.has(from)&&from==='start')return null;
    for(const to of destinations){
      if(blocked.has(to))continue;
      edges.add(`${from}>${to}`);
      if(!nodes.has(to)){nodes.add(to);queue.push(to);}
    }
  }
  // If the graph does not connect to its stage's target, filtering is unsafe.
  if(!map.bossPhases[phase].some(node=>nodes.has(node)))return null;
  const lineKeys=new Set(Object.keys(physical.lines).filter(key=>{
    const [from,to]=key.split('>');
    return edges.has(`${physical.starts.includes(from)?'start':from}>${to}`);
  }));
  const result={nodes,edges,lineKeys};cache.set(key,result);return result;
}

module.exports={phaseVisibility};
