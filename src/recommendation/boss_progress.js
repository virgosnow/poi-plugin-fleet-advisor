'use strict';
const routeData=require('../shared/route_data');

// All components use the same denominator (departures, including retreats).
// The UI's conditional damage and kill rates remain per boss encounter.
function mode(route,goal){
  if(goal.code||goal.rank!=='S')return null;
  // N and Z both require a sinking on every step, even before final form.
  // A preview of an unopened gauge uses the same progress rule.
  if(route.area==='5-6'&&route.encounterStage!=='after'){
    const gauge=routeData.getEncounter(route.area).gauges.find(g=>g.bossNode===goal.destination);
    if(gauge?.mechanism==='bossSunk')return 'kill';
  }
  return 'tie';
}
function sample(rows,probability){
  let kills=0,damage=0,a=0;
  for(const {target,weight} of rows){
    const {visits,flagshipSunk,flagshipDamage,aOrBetter}=target;
    if(!Number.isInteger(flagshipSunk)||flagshipSunk<0||flagshipSunk>visits||
       visits&&(!Number.isFinite(flagshipDamage)||flagshipDamage<0||flagshipDamage>1))return null;
    kills+=weight*flagshipSunk;
    damage+=weight*visits*(flagshipDamage??0);
    if(a!==null)a=Number.isInteger(aOrBetter)&&aOrBetter>=0&&aOrBetter<=visits?a+weight*aOrBetter:null;
  }
  return {kills:kills*probability,damage:damage*probability,a:a===null?null:a*probability};
}
function extend(plan,suffix,mode){
  if(!mode||plan.batches&&!plan.progress||suffix.some(r=>!r.progress||r.incomplete||r.unmatched))return null;
  const sum=plan.progress?{...plan.progress}:{mode,kills:0,damage:0,a:0};
  for(const {progress:p} of suffix){
    sum.kills+=p.kills;sum.damage+=p.damage;
    sum.a=sum.a===null||p.a===null?null:sum.a+p.a;
  }
  return sum;
}
function rates(plan){
  const n=64*plan.batches,{mode,kills,damage,a}=plan.progress;
  return {mode,kills:kills/n,damage:damage/n,a:a===null?null:a/n};
}
// Compare like evidence only. Never reinterpret winRate as a kill rate or
// override a quest's prescribed S/A rank.
function compare(a,b,aw,bw){
  if(!a||!b||a.mode!==b.mode||a.mode==='tie'&&(aw||bw))return 0;
  return b.kills-a.kills||b.damage-a.damage||(a.a!=null&&b.a!=null?b.a-a.a:0);
}
module.exports={mode,sample,extend,rates,compare};
