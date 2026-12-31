'use strict';
const {balancedScore,resourceCost}=require('./sortie_summary');
const {recordRepair}=require('../fleet/repair_cost');
const {recordSupply}=require('./route_supply');

const neededForA=n=>[null,1,1,2,2,3,4][n];
// A formation is selected before seeing the enemy draw. On an approach
// optimize safe passage. At the destination the fleet already arrived,
// so only the selected objective and incurred cost can differ.
function pilot({target,mode='balanced',transport,fishing,costs,remaining,steel=0}){
  let samples=0,severe=0,loss=0,outcome=0;
  let cost=costs&&remaining?{fuel:0,ammo:0,repairFuel:0,steel:0,buckets:0}:null;
  function add(result,baseSteel=0){
    samples++;
    severe+=Number(!!result.severe);
    loss+=result.ownLost||0;
    if(cost){
      if(result.ownHp?.length!==costs.length||!recordSupply(remaining,Number(!!result.followupNight),result.specialAmmoCost,cost))cost=null;
      else{
        recordRepair(costs,result.ownHp,cost);
        cost.steel+=steel+baseSteel;
      }
    }
    if(!target||mode==='arrival')return;
    const enemy=result.enemyHp;
    if(mode==='kill'){outcome+=Number(enemy[0]===0);return;}
    if(result.ownHp?.some(hp=>hp<=0))return;
    const sunk=enemy.reduce((n,hp)=>n+Number(hp===0),0),s=sunk===enemy.length;
    if(mode==='transport'||mode==='saury'){
      const [full,partial]=mode==='saury'?(fishing||[1,0]):[transport?.s,transport?.a];
      if(full>0)outcome+=s?1:sunk>=neededForA(enemy.length)?partial/full:0;
    }else outcome+=Number(s);
  }
  return {add,get severe(){return severe;},get loss(){return loss;},score(){
    return balancedScore(target?1:1-severe/samples,target&&mode!=='arrival'?outcome/samples:null,resourceCost(cost,samples));
  }};
}
function compare(a,b){
  return b.score()-a.score()||a.loss-b.loss;
}
module.exports={pilot,compare,neededForA};
