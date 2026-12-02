'use strict';
// Only reuse attack information assessed for the same model at the same node.
function withThreatMechanisms(enemy,threats){
  if(!enemy?.apiId||enemy.identityVerified===false)return enemy;
  const reports=[threats?.target,threats?.enroute].filter(Boolean),nodes=enemy.nodes||[];
  const evidence=reports.flatMap(row=>row.mechanismEvidence||[]).filter(row=>row.apiId===enemy.apiId&&nodes.includes(row.node));
  if(evidence.length){
    const readings=new Map();
    for(const reading of enemy.attackPowers||[])readings.set(JSON.stringify(reading),reading);
    for(const row of evidence)for(const reading of row.attackPowers||[])readings.set(JSON.stringify(reading),reading);
    return {...enemy,mechanisms:[...new Set([...(enemy.mechanisms||[]),...evidence.flatMap(row=>row.mechanisms||[])])],
      attackPowers:readings.size?[...readings.values()]:enemy.attackPowers};
  }
  if(enemy.mechanisms?.length)return enemy;
  const match=reports.flatMap(row=>row.enemies||[]).find(row=>row.apiId===enemy.apiId&&row.mechanisms?.length&&
    nodes.some(node=>(row.nodes||[]).includes(node)));
  return match?{...enemy,mechanisms:match.mechanisms,attackPowers:nodes.includes(match.node??match.nodes?.[0])?match.attackPowers:undefined}:enemy;
}
module.exports={withThreatMechanisms};
