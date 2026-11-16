'use strict';
const {referenceWeights}=require('../../domain/routes/route_policy');
function routeReasons(row){
  const route=row.route||{},profile=row.profile;
  if(route.fixedArrivalCondition?.confirmedMeets)
    return profile?.incomplete?['部分出口或连接尚未确认；当前地图只展示已核对的连接。']:[];
  const visited=new Set(['start',...(profile?.routePaths||[]).flatMap(p=>p.nodes),
    ...(profile?.examples||[]).flat()]);
  const selectedExits=new Map();
  for(const path of [...(profile?.routePaths||[]).map(p=>p.nodes),...(profile?.examples||[])]){
    let from='start';
    for(const to of path){
      if(!selectedExits.has(from))selectedExits.set(from,new Set());
      selectedExits.get(from).add(to);from=to;
    }
  }
  const reasons=[];
  for(const point of route.pointAssessments||[]){
    if(profile?.status!=='unavailable'&&!visited.has(point.from))continue;
    const a=point.assessment||{};
    if(a.status==='random'||a.status==='tentativeRandom'){
      const probabilities=a.probabilities||[];
      const normalized=referenceWeights(probabilities.map(p=>({to:p.to,weight:p.probability})),route.ships?.length);
      const reference=a.referencePathProbability??normalized.referencePathProbability;
      if(reference!==undefined||!probabilities.length){
        const chosen=[...(selectedExits.get(point.from)||[])].filter(to=>!a.destinations?.length||a.destinations.includes(to));
        const explicit=chosen.length===1?probabilities.find(p=>p.to===chosen[0])?.probability:null;
        const chance=Math.round((Number.isFinite(explicit)?explicit:reference??.5)*100);
        reasons.push(`${point.from==='start'?'起点':`${point.from} 点`}随机分岐：${chosen.length===1?`所选出口 ${chosen[0]} ${chance}%；其余偏航`:'所选出口概率按当前路线计算'}。`);
        continue;
      }
      const choices=normalized.weights.map(p=>`${p.to} ${Math.round(p.probability*100)}%`).join(' / ');
      reasons.push(`${point.from==='start'?'起点':`${point.from} 点`}随机分岐${choices?`：${choices}`:`：可能前往 ${(a.destinations||[]).join(' / ')}`}。${a.rule||'该编成无法固定这一出口。'}`);
    }else if(a.status==='tentative')reasons.push(`${point.from} 点条件待确认。`);
    else if(a.status==='unknown'){
      if(a.choiceKind==='player'){
        reasons.push(`${point.from} 点为能动分岐，可自行选择 ${(a.destinations||[]).join(' / ')}；请按路线预览的出口选择。`);
        continue;
      }
      const losConditions=value=>!value||typeof value!=='object'?[]:value.los?[value.los]:
        [...(value.and||[]),...(value.or||[])].flatMap(losConditions);
      const los=losConditions(a.unconfirmedCondition);
      const values=los.map(condition=>{
        const score=route.lineOfSight?.scoresByCoefficient?.[condition.coefficient];
        return `33 式（系数 ${condition.coefficient}）${Number.isFinite(score)?`约 ${Math.round(score*100)/100}`:'资料不足'}`;
      });
      reasons.push(`${point.from} 点条件待确认：${values.length?`${values.join('、')}；索敌${route.lineOfSight?.status==='estimate'?'来自换装估算':'资料未确认'}`:a.reason||a.rule||'舰队或装备信息尚不能确认该分岐条件。'}${a.destinations?.length?`。可能前往 ${(a.destinations||[]).join(' / ')}。`:''}`);
    }
  }
  const losRelevant=!route.pointAssessments||route.pointAssessments.some(p=>visited.has(p.from)&&
    /索[敵敌]|\bLOS\b/i.test((p.clauses||[]).join(' ')+' '+(p.assessment?.reason||'')));
  if(row.routeAfterEquipPending&&losRelevant)reasons.push('换装后的索敌为估算值，带路仍待游戏回读确认。');
  if(profile?.status==='unavailable')reasons.push(profile.reason||'路线资料不完整，无法列出沿途节点。');
  if(profile?.incomplete)reasons.push('部分出口或连接尚未确认；当前地图只展示已核对的连接。');
  if(profile?.truncated)reasons.push('可达路线过多，预览未覆盖全部路线；补给范围可能不完整。');
  if(!reasons.length&&route.verdict!=='guaranteed')reasons.push(route.note||'带路资料尚不能确认固定到达。');
  return [...new Set(reasons)];
}
// Topological route preview, not game-map coordinates. Stable breadth-first
// layers keep alternate branches readable without inventing geographical data.
module.exports={routeReasons};
