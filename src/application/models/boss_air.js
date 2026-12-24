'use strict';

// All paths must meet the strongest formation at the lower arrival bound.
// A favorable formation or loss roll only establishes possible superiority.
function bossAir(profile,reference,estimate){
  if(reference.status!=='known'||estimate.status!=='estimated'||!estimate.paths?.length||
    estimate.margins.superiority.min>=0||profile?.target&&profile.target!=='boss')return null;
  const steps=estimate.paths.map(path=>path.boss);
  if(steps.some(s=>!s?.boss||!Number.isFinite(s.before?.min)||!(s.required?.superiority>0)))return null;
  const id=steps[0].node,node=reference.nodes.find(n=>n.id===id&&n.boss);
  if(!node||steps.some(s=>s.node!==id))return null;
  if(steps.every(s=>s.before.min>=s.required.superiority)){
    return steps.every(s=>s.before.min>=s.required.supremacy)?
      {state:'Boss 空确',code:'bossSupremacy'}:{state:'Boss 空优',code:'bossSuperiority'};
  }
  // Never apply the original enemy line to air power reduced by base waves.
  const thresholds=node.enemyAirPowerRange||node.issues?.length?[]:(node.airFormations||[])
    .map(f=>f.enemyAirPower).filter(n=>Number.isFinite(n)&&n>=0).map(n=>Math.max(1,Math.ceil(n*1.5)));
  const possible=steps.some(s=>s.before.max>=Math.min(s.requiredLow?.superiority??s.required.superiority,...thresholds));
  return possible?{state:'Boss 可能空优',code:'bossPartial'}:{state:'Boss 制空不足',code:'below'};
}
module.exports={bossAir};
