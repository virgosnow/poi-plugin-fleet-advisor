'use strict';
const routeData=require('../shared/route_data');
// Route-specific search seeds and path evidence; final fleet validation stays with the caller.
const routePlans=require('../domain/routes/route_plans');
const {previewForMap}=require('../domain/routes/sortie_profile');
const {hasDuplicateShipFamily,idsKey,shipFamilyKey}=require('./context');
const {specialPositionLocks}=require('./strategies');
// Adaptive search has no preset fleet structure. Divide its real paths among
// independent hull beams so a common path cannot crowd out a rare one. All
// paths remain covered; these groups are search-only, never displayed routes.
function adaptiveHullGroups(option){
  const paths=routePlans.optionPaths(option),count=Math.min(paths.length,12);
  const groups=Array.from({length:count},()=>[]);
  paths.forEach((nodes,index)=>groups[index%count].push(nodes));
  return groups.map((paths,index)=>({...option,key:`${option.key}:coverage:${index}`,nodes:paths[0],paths}));
}

// Fixed hulls are membership constraints, not a fixed flagship. Hull beams
// otherwise begin with the fixed prefix and can miss flagship-based branches.
// Seed a bounded set of alternative flagships only where the requested paths
// actually contain such rules; explicit draft positions remain authoritative.
function flagshipRouteSeeds(ctx,args,options,seeds){
  if(!ctx.fixed.length)return [];
  const locked=specialPositionLocks(ctx,args.heldSlots);
  if(locked.has(0))return [];
  const map=routeData.getRoute(args.area),nodes=new Set(['start',
    ...options.flatMap(option=>routePlans.optionPaths(option).flatMap(path=>path.slice(0,-1)))]);
  const types=new Set(),names=new Set();
  const scan=value=>{
    if(!value||typeof value!=='object')return;
    if(Array.isArray(value.flagshipStype))for(const type of value.flagshipStype)types.add(Number(type));
    if(Array.isArray(value.flagshipName?.prefixes))for(const name of value.flagshipName.prefixes)names.add(name);
    for(const child of Object.values(value))if(Array.isArray(child))child.forEach(scan);else scan(child);
  };
  for(const [key,rules] of Object.entries(map.machineRules||{})){
    const [node,phase]=key.split('#');
    // Some non-Boss route requests do not specify a phase. Keep any
    // phase-specific flagship rules in that case; route evaluation will
    // still validate the actual phase and path for each candidate.
    if(nodes.has(node)&&(!phase||!args.phase||phase===args.phase||options.some(option=>option.phase===phase)))scan(rules);
  }
  options.forEach(option=>scan(option.fleetRequirement));
  if(!types.size&&!names.size)return [];
  const required=new Set([...ctx.fixed,...(args.heldSlots||[]).filter(slot=>slot&&(slot.pin||Object.keys(slot.keep||{}).length)).map(slot=>slot.id)]);
  const fixedRows=ctx.fixed.map(id=>ctx.byId.get(id));
  const sorted=ctx.roster.slice().sort((a,b)=>b.power-a.power||a.id-b.id);
  const groups=new Map();
  for(const row of sorted){
    const key=JSON.stringify([row.stype,[...names].filter(name=>row.name.startsWith(name))]);
    if(!groups.has(key))groups.set(key,[]);
    const group=groups.get(key);
    if(group.length<3&&!group.some(other=>shipFamilyKey(other)===shipFamilyKey(row)))group.push(row);
  }
  const flags=[...new Map([...fixedRows,...[...groups.values()].flat()].map(row=>[row.id,row])).values()]
    .filter(row=>![...locked].some(([position,id])=>position!==0&&id===row.id))
    .sort((a,b)=>Number(types.has(b.stype)||[...names].some(name=>b.name.startsWith(name)))-
      Number(types.has(a.stype)||[...names].some(name=>a.name.startsWith(name))));
  const result=[],known=new Set(seeds.map(ids=>ids.join(',')));
  for(const flag of flags){
    let added=0;
    for(const seed of seeds){
      const ids=seed.slice(),index=ids.indexOf(flag.id);
      if(index===0)continue;
      if(index<0){
        let replace=ids.length-1;while(replace>=0&&required.has(ids[replace]))replace--;
        if(replace<0)continue;
        ids[replace]=flag.id;
      }
      const position=ids.indexOf(flag.id);ids.splice(position,1);ids.unshift(flag.id);
      const rows=ids.map(id=>ctx.byId.get(id));
      if(rows.some(row=>!row)||hasDuplicateShipFamily(rows))continue;
      const key=idsKey(rows);if(known.has(key))continue;known.add(key);
      result.push(rows);if(++added>=4||result.length>=128)break;
    }
    if(result.length>=128)break;
  }
  return result;
}

function confirmedRouteEvidence(route,profile){
  const paths=(profile?.routePaths||[]).map(path=>({selectedPath:path.nodes,
    pathChance:routePlans.planningPath(route,path.nodes,{allowTentative:false}).chance}));
  return paths.filter(path=>path.pathChance.probability>0).sort((a,b)=>
    b.pathChance.probability-a.pathChance.probability||a.selectedPath.length-b.selectedPath.length||
    a.selectedPath.join('>').localeCompare(b.selectedPath.join('>')))[0]||null;
}
function bestPathDiagnostics(route,profile,target){
  const paths=profile?.routePaths?.length?profile.routePaths:previewForMap(route.area,{target,phase:route.phase,encounterStage:route.encounterStage}).routePaths;
  const choices=paths.map(path=>({nodes:path.nodes,
    chance:routePlans.planningPath(route,path.nodes,{allowTentative:false}).chance})).sort((a,b)=>
    b.chance.min-a.chance.min||b.chance.max-a.chance.max||a.nodes.length-b.nodes.length);
  return choices.length?routePlans.routeDiagnostics(route,choices[0]):null;
}
module.exports={adaptiveHullGroups,flagshipRouteSeeds,confirmedRouteEvidence,bestPathDiagnostics};
