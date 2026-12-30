'use strict';
const progress=require('./boss_progress');

// Only compare a complete common prefix. Rare kills and uncertain branch
// weights need the usual review even if the first few readings look poor.
function screen(field,batches,original){
  if(!field.length||field.some(p=>p.batches!==batches||p.incomplete||p.unmatched||!p.progress||
    p.progress.mode==='kill'&&(!Number.isFinite(p.progress.damage)||!Number.isFinite(p.progress.fleetDamage))))return null;
  const ranked=field.slice().sort(progress.rank),leader=ranked[0];
  const score=p=>progress.value(p.progress,p.wins);
  const best=score(leader),n=batches*64;
  // Cheap retreats provide no evidence of a successful battle.
  const transport=Number.isFinite(leader.progress.transportPoints);
  if((transport?leader.progress.a:leader.progress.mode==='balanced'?leader.wins:best)<8)return null;
  // A bounded score has variance at most mean*(1-mean). This is a search
  // tolerance, not a confidence interval for correlated battle outcomes.
  // Transport can exceed 100 TP. Use the widest tolerance for that score.
  const gap=transport?Math.sqrt(2*n):Math.max(.02*n,2*Math.sqrt(2*best*(1-best/n)));
  const keep=new Set([original,...ranked.slice(0,batches===4?4:2)]);
  const leaders=[];
  const metrics=leader.progress.mode==='kill'?[p=>p.progress.damage,p=>p.progress.fleetDamage,p=>p.progress.kills]:
    [p=>progress.encounterValue(p.progress,p.wins)];
  for(const value of [p=>p.arrivals,...metrics]){
    const top=ranked.reduce((a,b)=>value(b)>value(a)?b:a);
    keep.add(top);
    if(best-score(top)<=gap)leaders.push(top);
  }
  for(const p of ranked)if(best-score(p)<=gap)keep.add(p);
  return {keep,leaders};
}
module.exports={screen};
