'use strict';
const {routeCoverageAnchors}=require('./quest_constraints');
const {shipFamilyKey}=require('./context');

// Keep the whole starting fleet and append escorts only. Count rules are
// search hints: an earlier rule can override them, and another exit may be
// better. Only the regular outfit, routing and combat checks decide this.
function extensions(ctx,option,cores,sizes,limit=24){
  const max=Math.max(...sizes),counts=[];
  if(!cores.length||max<2)return [];
  routeCoverageAnchors(option.area||cores[0].route.area,[option],option.phase,new Set(),counts);
  const power=ctx.combatScore||((row)=>row.power);
  const pool=ctx.roster.filter(row=>row.available&&!row.sortieRestricted)
    .sort((a,b)=>power(b)-power(a)||b.power-a.power||a.id-b.id);
  const family=new Map(pool.map(row=>[row.id,shipFamilyKey(row)]));
  const roles=counts.map(({match,count})=>({match,count,pool:pool.filter(match)}));
  const seen=new Set(),result=[];
  function* expand(base){
    const core=base.scheme.ships.map(s=>ctx.byId.get(s.id));
    const free=max-core.length;
    if(free<=0)return;
    const used=new Set(core.map(shipFamilyKey));
    const spare=pool.filter(r=>!used.has(family.get(r.id)));
    const bundles=[];
    for(const role of roles){
      const need=role.count-core.filter(role.match).length;
      if(need<=0||need>free)continue;
      const bundle=[],taken=new Set(used);
      for(const row of role.pool){
        const key=family.get(row.id);
        if(taken.has(key))continue;
        bundle.push(row);taken.add(key);
        if(bundle.length===need)break;
      }
      if(bundle.length===need)bundles.push({bundle,available:role.pool.length});
    }
    // Spend early trials on joint thresholds with few eligible hulls.
    // Enumerating every smaller prefix first can starve those thresholds.
    bundles.sort((a,b)=>b.bundle.length-a.bundle.length||a.available-b.available);
    function* fill(first,partial=false){
      const rows=core.slice(),taken=new Set(used);
      for(const row of first.concat(spare)){
        const key=family.get(row.id);
        if(taken.has(key))continue;
        rows.push(row);taken.add(key);
        if(rows.length===max)break;
      }
      const minimum=core.length+Math.max(1,first.length);
      for(let size=partial?rows.length-1:rows.length;size>=minimum;size--){
        if(!sizes.has(size))continue;
        const team=rows.slice(0,size),key=team.map(r=>r.id).join(',');
        if(!seen.has(key)){seen.add(key);yield {base,rows:team};}
        if(!partial)break;
      }
    }
    yield* fill([]);
    for(const {bundle} of bundles)yield* fill(bundle);
    yield* fill([],true);
    for(const {bundle} of bundles)yield* fill(bundle,true);
    for(const [i,a] of bundles.entries())for(const b of bundles.slice(i+1)){
      const pair=[...new Set(a.bundle.concat(b.bundle))];
      if(pair.length<=free)yield* fill(pair);
    }
  }
  // Round-robin by starting size so the first small fleet cannot exhaust
  // the fitting budget with permutations of the same free positions.
  let active=cores.map(expand);
  while(active.length&&result.length<limit){
    active=active.filter(iterator=>{
      if(result.length>=limit)return false;
      const next=iterator.next();
      if(!next.done)result.push(next.value);
      return !next.done;
    });
  }
  return result;
}

// A five-ship fit can outrank all six-ship fits on the same journey.
// Keep the top-ranked extension, then cover the largest viable size on
// distinct paths before testing more variations on a smaller fleet.
function extensionChoices(ranked,journey,eligible,fixedPath,limit=3){
  const {adaptiveShortlist}=require('./gear_shortlist');
  const first=ranked.find(eligible);
  if(!first||limit<1)return [];
  const available=ranked.filter(eligible);
  const largest=Math.max(...available.map(row=>row.scheme.ships.length));
  const full=available.filter(row=>row.scheme.ships.length===largest);
  // A single guaranteed journey can avoid a dangerous random detour.
  // Give it a pilot, not a bonus in the combat comparison.
  const direct=full.find(fixedPath);
  const choices=adaptiveShortlist(full,journey,()=>true,limit);
  const selected=new Set([first,...(direct?[direct]:[]),...choices]);
  if(selected.size<limit)for(const row of adaptiveShortlist(available,journey,()=>true,limit))selected.add(row);
  return [...selected].slice(0,limit);
}

module.exports={extensions,extensionChoices};
