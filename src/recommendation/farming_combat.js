'use strict';
const {SCREEN,COMPARISON}=require('../domain/combat/forecast_samples');
const perf=require('../shared/performance_trace');

// One immutable search only. Do not share checkpoints with displayed forecasts,
// other equipment inventories, or battles with different objective counters.
function createSession(){
  const cache=new Map(),events={};
  function note(reason){
    perf.count('farming.'+reason);
    events[reason]=(events[reason]||0)+1;
  }
  function diagnostics(){
    return Object.keys(events).length?{farmingDiagnostics:events}:{};
  }
  function measure(store,scheme,route,profile,landBases,objective,samples,read){
    const key=JSON.stringify([scheme.ships,profile.area,profile.phase,route.phase,profile.encounterStage,
      profile.targetNodes,profile.routePaths,landBases,objective]);
    if(!cache.has(key))cache.set(key,{checkpoints:{}});
    const entry=cache.get(key);
    if(samples in entry){perf.count('farming.reused');return entry[samples];}
    const {evaluateRoute}=require('../domain/combat/route_estimate');
    for(let attempt=0;attempt<2;attempt++){
      let result;
      try{
        result=evaluateRoute(store,scheme,{...profile,selectedPathsVerified:true},
          {route,landBases,...objective,samples,checkpoints:entry.checkpoints,
            ...(attempt?{timeBudgetMs:200}:{})},{runs:new Map(),includeThreats:false});
      }catch(_){note('error');break;}
      if(result.reasonCode==='timeBudgetExceeded'||result.refinementTimedOut){
        note('timeout');
        if(!attempt){note('retry');continue;}
        break;
      }
      const value=result.status==='estimated'&&result.diagnostics?.journeys?.samples===samples&&read(result.diagnostics);
      if(value){
        const option={questRank:'S',nodes:result.path};
        const score=require('../domain/combat/sortie_score').scoreForecast(store,{scheme,route},option,
          result.diagnostics,route.probability);
        return entry[samples]=score?{...value,score:score.value}:value;
      }
      break;
    }
    note('unavailable');
    return entry[samples]=null;
  }
  return {measure,note,diagnostics};
}

// Keep the strongest fitted hull group even when a cheap challenger times
// out. Only the anchor itself can force a complete fallback. Compare equal
// sample counts, never a 32-run screen against a 256-run review.
function review(rows,session,measure,choose,referenceRow,unverified=referenceRow){
  if(rows.length<2)return rows[0];
  const anchor=referenceRow||rows.reduce((a,b)=>a.rawRank>=b.rawRank?a:b);
  const fallback=(safe=anchor)=>{session.note('fallback');return safe;};
  const screen=rows.map(r=>({...r,combat:measure(r.row,SCREEN)}));
  const reference=screen.find(r=>r.row===anchor.row);
  const known=screen.filter(r=>r.combat);
  // With no enemy data at all, 2-2 keeps its normal route ranking. Never
  // promote cargo for presumed savings when the refit check is unavailable.
  if(!known.length)return fallback(unverified||anchor);
  if(!reference.combat)return fallback();
  if(known.length<2)return fallback();
  const ranked=choose(known);
  if(!ranked?.length)return fallback();
  const best=known.slice().sort(compareQuality)[0];
  const shortlist=[...new Set([reference,best,...ranked])].slice(0,4);
  if(shortlist.length===1)return anchor;
  const reviewed=shortlist.map(r=>({...r,combat:measure(r.row,COMPARISON)}));
  if(!reviewed[0].combat)return fallback();
  const valid=reviewed.filter(r=>r.combat);
  if(valid.length<2)return fallback();
  return choose(valid)?.[0]||fallback();
}
function compareQuality(a,b){
  return b.combat.score-a.combat.score||quality(b.combat)-quality(a.combat)||b.rawRank-a.rawRank;
}
function quality(c){
  return (c.carrier??c.clear)+c.transport+c.completed/c.samples-c.severe;
}
function comparable(readings){
  if(readings.length<2||readings.some(r=>!r.combat||r.combat.samples!==readings[0].combat.samples))return null;
  const baseline=readings.slice().sort(compareQuality)[0];
  const b=baseline.combat,tolerance=b.samples>=COMPARISON ? .02 : 3/b.samples;
  return readings.filter(({combat:c,airTier})=>airTier>=baseline.airTier&&
    (c.carrier??c.clear)>=(b.carrier??b.clear)-tolerance&&c.transport>=b.transport-tolerance&&
    c.completed/c.samples>=b.completed/b.samples-tolerance&&c.severe<=b.severe+tolerance);
}
function ranked(readings){
  if(!readings.length||!readings.every(r=>Number.isFinite(r.combat?.score)&&r.combat.samples===readings[0].combat.samples))return null;
  const tier=Math.max(...readings.map(r=>r.airTier));
  return readings.filter(r=>r.airTier===tier).sort(compareQuality);
}
module.exports={createSession,review,comparable,ranked,SCREEN,COMPARISON};
