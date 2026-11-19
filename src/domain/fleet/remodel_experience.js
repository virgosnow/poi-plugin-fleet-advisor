'use strict';

// Ship experience through Lv.99: https://wikiwiki.jp/kancolle/経験値
// Level 100 and above use a different table; do not estimate unknown targets.
const thresholds=[0,0];
for(let current=1;current<99;current++) {
  const increment=current<=50?current*100:current<=60?5000+(current-50)*200:
      current<=70?7000+(current-60)*300:current<=80?10000+(current-70)*400:
      current<=90?14000+(current-80)*500:[20000,22000,25000,30000,40000,60000,90000,148500][current-91];
  thresholds[current+1]=thresholds[current]+increment;
}
function levelExperience(level) {
  return Number.isInteger(level)&&level>=1&&level<=99?thresholds[level]:null;
}
function remodelExperience(master,ship) {
  const next=Number(master?.api_aftershipid),target=Number(master?.api_afterlv),level=Number(ship?.api_lv);
  if(master?.api_aftershipid==null || !Number.isInteger(next) || next<0) return {status:'unknown'};
  if(next===0) return {status:'none'};
  if(!Number.isInteger(target)||target<1||!Number.isInteger(level)||level<1) return {status:'unknown'};
  if(level>=target) return {status:'ready',remaining:0};
  const goal=levelExperience(target),base=levelExperience(level),nextLevel=levelExperience(level+1);
  const raw=ship?.api_exp?.[0],total=typeof raw==='number'?raw:NaN;
  if(goal===null||base===null||nextLevel===null||!Number.isSafeInteger(total)||total<base||total>=nextLevel) return {status:'unknown'};
  return {status:'remaining',remaining:goal-total};
}
function compareRemodelExperience(a,b,descending=false) {
  const rank={remaining:0,ready:1,unknown:2,none:3};
  const x=a.remodelExperience||{status:'unknown'},y=b.remodelExperience||{status:'unknown'};
  return (rank[x.status]??2)-(rank[y.status]??2)||(x.status==='remaining'?(descending?y.remaining-x.remaining:x.remaining-y.remaining):0)||b.level-a.level||a.id-b.id;
}
module.exports={levelExperience,remodelExperience,compareRemodelExperience};
