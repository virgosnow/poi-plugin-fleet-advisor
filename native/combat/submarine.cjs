'use strict';
// Only the two verified forms of enemy scenarioPower fit the existing action
// rows: equal endpoints (still draw once), or Nu flagship's fixed reference
// (no draw). Do not turn an unresolved range into a deterministic endpoint.
const stat=n=>Number.isFinite(n)&&n>=0;
function resolved(s,night){
  const r=night?s.nightAsw:s.enemyAsw;
  if(!r||!['known','partial'].includes(r.status)||!stat(r.powerMin)||!stat(r.powerMax)||r.powerMax<r.powerMin)return false;
  if(s.carrier)return !night&&s.id===1560&&(r.eligible===true||r.eligible===null)&&r.mode==null&&
    stat(r.referencePower)&&r.referencePower>0&&r.powerMin<=r.referencePower&&r.referencePower<=r.powerMax;
  if(r.eligible!==true||r.powerMin!==r.powerMax||r.referencePower!=null)return false;
  return night||r.powerMin>0&&r.mode==='depth'&&stat(r.smallSonar)&&
    stat(s.torpedoReferenceStats?.level)&&stat(s.torpedoReferenceStats?.luck);
}
function supportsSubmarines(p){
  if(p.allies.some(s=>!!s.submarine!==(s.stype===13||s.stype===14)))return false;
  if(!p.allies.some(s=>s.submarine))return true;
  const night=p.kind==='nightBattle';
  // 2-1: six submarines, ordinary day battle with optional pursuit. Nu/Wo
  // carriers launch aircraft but have no ASW turn in either active phase.
  if(p.area==='2-1'){
    const inactive=r=>r?.status==='known'&&r.eligible===false;
    if(p.kind!=='battle'||p.allies.length!==6||!p.allies.every(s=>s.submarine)||
      p.foes.some(s=>s.carrier&&(!inactive(s.enemyAsw)||p.includeNight&&!inactive(s.nightAsw))))return false;
  }else if(!['2-3','6-1'].includes(p.area))return false;
  if(!night&&p.kind!=='battle'||p.combined||p.special||p.landBase||p.ownJet||
    p.foes.some(s=>s.submarine||s.installation)||p.allies.some((s,i)=>s.submarine&&
      (s.carrier||s.battleship||s.aswCapable||s.nightAswCapable||typeof s.openingTorpedo!=='boolean'||
       !stat(s.evasion)||!stat(s.luck)||!stat(s.condition)||
       p.ownAir?.[i]?.attacks?.length&&(s.stype!==14||!s.hasAircraft))))return false;
  return p.foes.every(s=>typeof s.aswCapable==='boolean'&&typeof s.nightAswCapable==='boolean'&&
    (night||(s.aswCapable?resolved(s,false):s.enemyAsw?.eligible!==true&&(!s.carrier||s.enemyAsw?.eligible===false)))&&
    (!(night||p.includeNight)||(s.nightAswCapable?resolved(s,true):s.nightAsw?.eligible!==true)));
}
module.exports={supportsSubmarines};
