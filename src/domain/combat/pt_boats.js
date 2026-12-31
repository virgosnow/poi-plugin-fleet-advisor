'use strict';
// https://wikiwiki.jp/kancolle/命中と回避について#antiPtTerms
// https://wikiwiki.jp/kancolle/PT小鬼群#y6a20d6f
// B/C are measured estimates. For A/D use proxies giving the provisional
// line-ahead avoidance terms 81/84 at luck 60, not verified panel stats.
// Schnellboot lacks per-variant readings. Use the B/C midpoint as a proxy.
const estimates={
  1637:{evasion:230,source:'proxy'},
  1638:{evasion:220,source:'fit'},
  1639:{evasion:250,source:'fit'},
  1640:{evasion:270,source:'proxy'}
};
const midpoint=(estimates[1638].evasion+estimates[1639].evasion)/2;
for(const id of [2192,2193,2194])estimates[id]={evasion:midpoint,source:'midpoint'};
const isPT=id=>Object.hasOwn(estimates,id);
const assumedLuck=60;
const carrierAir={low:.5,high:.8,assumedLowChance:.5};
function routeHasPT(profile){
  if(!profile?.mapPreview?.nodes?.length)return false;
  const nodes=new Set(profile.routePaths?.flatMap(p=>p.nodes));
  return profile.mapPreview.nodes.some(n=>nodes.has(n.id)&&n.enemies?.some(e=>isPT(e.apiId)));
}
const amagiri=ship=>/^天霧改二丁?$/.test(ship?.master?.api_name);

// Compute once per outfit before simulation, including the expansion slot.
function outfit(stype,fleet,index){
  let small=0,mg=0,boats=0,stars=0,katsu=0,bombers=0,jets=0;
  let lookout=false,secondary=false,seaplane=false;
  for(const {type,instance,master} of fleet?.[index]?.items||[]){
    const id=instance?.api_slotitem_id??master?.api_id;
    if(type===1)small++;
    else if(type===21)mg++;
    else if(type===4)secondary=true;
    else if(type===11||type===45)seaplane=true;
    else if(type===7)bombers++;
    else if(type===57)jets++;
    else if(id===129||id===412)lookout=true;
    else if(id===408||id===409){boats++;stars+=instance?.api_level??0;}
    else if(id===525||id===526)katsu++;
  }
  const light=stype===1||stype===2;
  const aim=amagiri(fleet?.[index])?64:light&&(amagiri(fleet?.[index-1])||amagiri(fleet?.[index+1]))?32:0;
  const hull=light?1:[3,4,21].includes(stype)?.82:.7;
  const damage=[];
  let accuracy=1;
  function bonus(applies,hit,power){
    if(applies){accuracy*=hit;damage.push(power);}
  }
  bonus(small,1.3,1.5);bonus(small>=2,1.15,1.4);
  bonus(mg,1.45,1.2);bonus(mg>=2,1.35,1.2);
  bonus(boats,1.45,1.2);bonus(boats>=2||katsu>=2,1.3,1.1);
  bonus(lookout,1.75,1.1);bonus(secondary,1.55,1.3);bonus(seaplane,1.5,1.2);
  const air=Math.max(bombers,jets);
  // en.kancollewiki.net/Accuracy and zekamashi group jets with dive
  // bombers. Do not count one of each as a two-plane set.
  bonus(air,1.375,1.4);bonus(air>=2,1.2,1.3);
  // The mean includes every armed craft, but only two multipliers apply.
  if(stars)damage.push((1+stars/boats/50)**Math.min(boats,2));
  return {aim,hull,accuracy,damage};
}

function hitTerm(term,gear,phase){
  const reduced=Math.floor(term*.42+24);
  // Torpedo accuracy is poorly documented. Approximate with the unassisted
  // PT reduction, without gun, lookout, hull or Amagiri bonuses.
  if(phase==='torpedo'||phase==='openingTorpedo')return reduced;
  return Math.floor(reduced*gear.accuracy*gear.hull*(phase==='night'?.7:1));
}
function airPower(power,rng){
  // The two observed outcomes have no established weights.
  return power*(rng()<carrierAir.assumedLowChance?carrierAir.low:carrierAir.high);
}
function postCap(power,gear,phase,rng){
  if(phase==='air')return airPower(power,rng);
  let result=.3*power+Math.sqrt(power)+10;
  // Night remains a proxy. Do not apply the withdrawn 0.6 night modifier.
  if(phase==='shelling'||phase==='night')for(const factor of gear.damage)result*=factor;
  return result;
}
module.exports={isPT,routeHasPT,estimates,assumedLuck,outfit,hitTerm,airPower,postCap};
