'use strict';
const {inspectSquadron}=require('../domain/combat/land_base');

// Only for validated dispatches within one immutable search. The battle
// indexes remaining aircraft by squadron and slot, so retain squadron
// boundaries, launch order and both target waves. Instance ownership and
// transfer flags have already been resolved into effective flight counts.
function sortieKey(store,bases=[]){
  const active=bases.filter(b=>b.targets?.some(Boolean)).sort((a,b)=>a.rid-b.rid);
  if(!active.length)return null;
  const waves=[];
  for(const base of active){
    const view=inspectSquadron(store,base);
    if(view.status==='unknown')return null;
    waves.push([base.targets,view.range,view.reconMultiplier,view.jetSteel,
      view.slots.map(({itemId,planned,...slot})=>slot)]);
  }
  return JSON.stringify(waves);
}

// One route, option, objective and seed schedule per call. Keep the original
// plans (and their independent prefix/cache keys) in the coordinator.
function* dispatchSamples(store,batch){
  const {items,inputs}=batch,byReport=new Map(),work=[],copies=[];
  for(let start=0;start<items.length;){
    const id=items[start][0],{report,landBases}=inputs[id];
    let end=start+1;
    while(end<items.length&&items[end][0]===id)end++;
    let group=byReport.get(report);
    if(!group){group=new Map();byReport.set(report,group);}
    const key=sortieKey(store,landBases);
    const prior=key===null?undefined:group.get(key);
    // All suffixes end at the same seed. A partial cache hit may change
    // their lengths, in which case the original independent work remains.
    if(prior&&prior.count===end-start&&work.slice(prior.offset,prior.offset+prior.count)
      .every((item,i)=>item[1]===items[start+i][1])){
      copies.push({start,end,offset:prior.offset});
    }else{
      if(key!==null)group.set(key,{offset:work.length,count:end-start});
      for(let i=start;i<end;i++)work.push(items[i]);
    }
    start=end;
  }
  if(!copies.length)return yield batch;
  const readings=yield {...batch,items:work};
  if(readings?.length!==work.length)return [];
  const restored=[],retry=[];
  let offset=0;
  for(const copy of copies){
    while(restored.length<copy.start)restored.push(readings[offset++]);
    const suffix=readings.slice(copy.offset,copy.offset+copy.end-copy.start);
    const probability=inputs[items[copy.start][0]].basis.probability;
    if(suffix.every(r=>r&&!r.incomplete&&!r.unmatched&&Number.isFinite(r.wins)&&Number.isFinite(r.arrivals)&&
        r.wins>=0&&r.wins<=r.arrivals&&r.arrivals<=64*probability+1e-8)){
      restored.push(...suffix);
    }else{
      for(let i=copy.start;i<copy.end;i++){retry.push(i);restored.push(null);}
    }
  }
  while(offset<work.length)restored.push(readings[offset++]);
  if(retry.length){
    const fresh=yield {...batch,items:retry.map(i=>items[i])};
    if(fresh?.length!==retry.length)return [];
    retry.forEach((index,i)=>restored[index]=fresh[i]);
  }
  return restored;
}
module.exports={dispatchSamples};
