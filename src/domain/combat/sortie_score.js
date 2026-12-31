'use strict';
const {forecastSummary,balancedScore}=require('./sortie_summary');
const {scoringMode}=require('./sortie_goal');
const {capacity,expectedTP}=require('./transport');
const {remainingTransport}=require('../routes/map_gauge');
const {fromRatio}=require('./combat_balance');

// Kanlog 2026, observed drops / battles by rank, for the three fishing
// presets. A and S have separate denominators. No assumed gear multiplier.
// https://kanlog.info/saury2026/
const fishing={
  '1-4':{H:[1496/17004,0/330],J:[274/2024,0/96],L:[3847/17922,0/110]},
  '1-5':{J:[6649/30186,0/1721]},
  '3-3':{G:[3734/10775,48/443],M:[5853/9252,64/296]}
};
function fishingYield(area,rows){
  let amount=0,reference=0;
  for(const {nodes,weight=1} of rows){
    for(const node of nodes||[]){
      const rates=fishing[area]?.[node.id];
      if(!rates)continue;
      const {visits,sVictories:s,aOrBetter:a}=node;
      reference+=weight*rates[0];
      if(!Number.isSafeInteger(visits)||visits<0)return null;
      if(!visits)continue;
      if(!Number.isInteger(s)||s>visits||s<0||rates[1]&&(!Number.isInteger(a)||a<s||a>visits))return null;
      amount+=weight*(s*rates[0]+(rates[1]?(a-s)*rates[1]:0))/visits;
    }
  }
  return reference>0?{amount,reference}:null;
}
function scoreForecast(store,report,option,d,probability){
  const summary=forecastSummary(d,probability);
  if(summary?.arrival==null)return null;
  const {route,scheme}=report;
  const destination=d.target?.id||d.representativePath?.at(-1)||d.branches?.[0]?.path?.at(-1)||option.nodes?.at(-1);
  const mode=scoringMode(route,option,destination);
  if(d.branches?.length&&(option.resourceGoal||option.resource)){
    const branches=d.branches.map(row=>({...row,mode:scoringMode(route,option,row.path.at(-1))}));
    if(new Set(branches.map(row=>row.mode)).size>1){
      // Mixed resource routes have no S result at the passive exit.
      const chance=branches.every(b=>Number.isFinite(b.probability))?
        branches.reduce((sum,b)=>sum+b.probability,0):probability;
      let value=0,wins=0,visits=0;
      for(const {path,weight,mode,journeys,target,cost} of branches){
        const branch=scoreForecast(store,report,{...option,nodes:path},{journeys,target,cost},chance);
        if(!branch)return null;
        value+=weight*branch.value;
        if(mode==='balanced'){
          visits+=weight*branch.arrival;
          wins+=weight*branch.arrival*branch.outcome;
        }
      }
      return {mode:'mixed',value,arrival:summary.arrival,outcome:visits?wins/visits:null,cost:summary.cost};
    }
  }
  const rows=d.branches?.length?d.branches:[d];
  let outcome=summary.reached?summary.bossS:0,amount,reference,sVictoryTP;
  if(mode==='arrival')outcome=null;
  else if(mode==='kill'){
    outcome=summary.reached?summary.supportedFlagshipSunk??summary.flagshipSunk:0;
    if(outcome==null)return null;
  }else if(mode==='saury'){
    const fish=fishingYield(route.area,rows);
    if(!fish)return null;
    ({amount,reference}=fish);
    outcome=amount/reference;
  }else if(mode==='transport'){
    const tp=capacity(store,scheme),remaining=remainingTransport(store,route.area,route.phase);
    if(tp==null||outcome==null)return null;
    // Show full S-rank cargo on an unloading route, even near the end of
    // the gauge. Only the expected progress used for scoring is capped.
    sVictoryTP=rows.some(row=>(row.weight??1)>0&&row.target?.transport?.s!==0)?tp:0;
    // A branch bypassing unloading still counts as an arrival, with zero TP.
    let visits=0,delivered=0;
    for(const {target,journeys,weight=1} of rows){
      if(!target)return null;
      if(!target.visits)continue;
      if(!Number.isInteger(target.sVictories)||!Number.isInteger(target.aOrBetter))return null;
      const n=journeys.samples,rate=target.visits/n;
      const mean=expectedTP(tp,target.sVictories/n,target.aOrBetter/n,rate,remaining,target.transport);
      if(mean==null)return null;
      visits+=weight*rate;
      delivered+=weight*rate*mean;
    }
    amount=visits?delivered/visits:0;
    reference=Math.min(remaining??Infinity,Math.max(option.tpReference||0,tp));
    outcome=reference?amount/reference:0;
  }else if(outcome==null)return null;
  else if(mode==='balanced'&&summary.supportedBossS!=null)outcome=summary.supportedBossS;
  const value=balancedScore(summary.arrival,outcome,summary.cost);
  return {mode,value,arrival:summary.arrival,outcome,cost:summary.cost,
    ...(amount==null?{}:{amount,reference}),...(sVictoryTP==null?{}:{sVictoryTP})};
}
function rateForecast(store,report,option,reading,probability){
  if(reading?.status!=='estimated')return reading;
  const score=scoreForecast(store,report,option,reading.diagnostics,probability);
  return score?{...reading,sortieScore:score,balance:fromRatio((score.value+.05)/(1.05-score.value))}:reading;
}
const fishingRates=(area,node)=>fishing[area]?.[node];
module.exports={fishingRates,scoreForecast,rateForecast,fishingYield};
