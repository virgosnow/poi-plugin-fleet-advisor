'use strict';

// These are presentation heuristics, not a model of the game's hidden stock.
// A recent sample describes past A/S results, not a verified current drop rate.
const {nodes}=require('./saury');
const WINDOW_MS=48*60*60*1000,MAX_SAMPLES=20,MIN_SAMPLES=3;
const warning=rows=>rows.length>=3&&rows.slice(-3).every(row=>row.fish===0);
function estimateSample(rows){
  const sample=rows.slice(-MAX_SAMPLES),total=sample.length,drops=sample.filter(row=>row.fish>0).length;
  if(total<MIN_SAMPLES)return {total,drops,rate:null,interval:null};
  // Wilson score interval, treating individual observations as Bernoulli trials.
  const p=drops/total,z=1.96,z2=z*z,denom=1+z2/total;
  const center=(p+z2/(2*total))/denom,half=z*Math.sqrt(p*(1-p)/total+z2/(4*total*total))/denom;
  return {total,drops,rate:p,interval:[Math.max(0,Math.floor((center-half)*100)),Math.min(100,Math.ceil((center+half)*100))]};
}
function estimateField(rows,area,now){
  const matching=(rows||[]).filter(row=>row.area===area&&nodes[area]?.includes(row.node)&&
    Number.isFinite(row.at)&&row.at<=now&&row.fish!==null&&Number.isSafeInteger(row.fish)&&row.fish>=0)
    .sort((a,b)=>a.at-b.at);
  const recent=matching.filter(row=>now-row.at<=WINDOW_MS);
  const areaSample=estimateSample(recent);
  const status=warning(recent)?'possiblyDepleted':areaSample.rate===null?(areaSample.total?'observing':'assumedUnfished'):
      areaSample.rate<=0.15?'scarce':areaSample.rate<=0.35?'low':'active';
  // An explicitly assumed starting state, gradually reduced by up to two
  // confirmed misses. This is an indicator, not an estimate of hidden stock.
  const earlyLevel=status==='observing'?Math.max(2,4-(areaSample.total-areaSample.drops)):null;
  return {status,...areaSample,earlyLevel,points:(nodes[area]||[]).map(node=>{
    const pointRows=recent.filter(row=>row.node===node),sample=estimateSample(pointRows);
    const previous=matching.some(row=>row.node===node);
    return {node,...sample,possiblyDepleted:warning(pointRows),stale:previous&&!pointRows.length};
  })};
}
module.exports={estimateField,estimateSample,WINDOW_MS,MAX_SAMPLES,MIN_SAMPLES};
