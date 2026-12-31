'use strict';
const progress=require('./boss_progress');
const {isCombatMode}=require('../domain/combat/sortie_goal');

// Retain one effective night finisher on a hard fight. Only HP actually
// removed after daylight counts. Retreats, disabled attackers, misses and
// shots spent on escorts do not earn theoretical damage. Never rescore.
function nightReserve(ranked){
  const leader=ranked[0];
  if(!leader?.progress||!isCombatMode(leader.progress.mode)||
    progress.successes(leader)>=leader.arrivals*.5)return null;
  let best=null;
  for(const p of ranked){
    if(p.unmatched||p.incomplete||p.batches!==leader.batches||p.progress?.mode!==leader.progress.mode)continue;
    const damage=p.progress.nightDamage;
    if(Number.isFinite(damage)&&damage<=p.arrivals&&damage>(best?.progress.nightDamage||0))best=p;
  }
  return best;
}

// Only compare a complete common prefix. Rare successes and uncertain branch
// weights need the usual review even if the first few readings look poor.
function screen(field,batches,original){
  if(!field.length||field.some(p=>p.batches!==batches||p.incomplete||p.unmatched||!p.progress))return null;
  const ranked=field.slice().sort(progress.rank),leader=ranked[0];
  const score=p=>progress.value(p.progress,p.wins);
  const best=score(leader),n=batches*64;
  // Cheap retreats provide no evidence of a successful battle.
  const transport=leader.progress.mode==='transport';
  const successes=p=>p.progress.mode==='kill'?progress.successes(p):p.progress.s??p.wins;
  if((transport?leader.progress.a:isCombatMode(leader.progress.mode)?successes(leader):best)<8)return null;
  // A bounded score has variance at most mean*(1-mean). This is a search
  // tolerance, not a confidence interval for correlated battle outcomes.
  // Delivery is a weighted A/S yield. Keep the wider screening tolerance.
  const gap=transport?Math.sqrt(2*n):Math.max(.02*n,2*Math.sqrt(2*best*(1-best/n)));
  const keep=new Set([original,...ranked.slice(0,batches===4?4:2)]);
  const night=nightReserve(ranked);
  if(night)keep.add(night);
  const leaders=[];
  const metrics=[p=>transport?progress.encounterValue(p.progress,p.wins):progress.conditional(successes(p),p.arrivals)];
  for(const value of [p=>p.arrivals,...metrics]){
    const top=ranked.reduce((a,b)=>value(b)>value(a)?b:a);
    keep.add(top);
    if(best-score(top)<=gap)leaders.push(top);
  }
  for(const p of ranked)if(best-score(p)<=gap)keep.add(p);
  return {keep,leaders};
}
module.exports={screen,nightReserve};
