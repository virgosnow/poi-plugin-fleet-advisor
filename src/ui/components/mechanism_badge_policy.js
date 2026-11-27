'use strict';
const {fleetSpeed,speedBadge}=require('../../domain/combat/ship_mechanisms');

// Keep the full mechanics data available to other consumers; this policy only
// selects the badges that make sense in each player-facing context.
const PRACTICE_EXCLUDED=new Set(['ground','smoke','special-shelling','special-night','special-submarine']);
const MORALE_VISIBLE=new Set(['morale','morale-tired','morale-red']);
function selectBadges(kind,badges){
  const visible=(badges||[]).filter(badge=>{
    if(badge.key==='expedition-morale')return MORALE_VISIBLE.has(badge.category);
    if(kind==='expedition')return badge.key==='speed'||badge.key.startsWith('expedition-');
    if(kind==='normal'||kind==='practice'){
      if(badge.key.startsWith('expedition-'))return false;
      if(kind==='practice'&&PRACTICE_EXCLUDED.has(badge.key))return false;
    }
    return true;
  });
  return visible.some(badge=>badge.key==='speed')?visible:[speedBadge(),...visible];
}
function withSpeedBadges(store,slots,badges){
  const result=new Map(badges);let speed;
  try{speed=fleetSpeed(store,slots);}catch(_){speed={ships:[]};}
  for(const slot of slots||[]){
    if(!slot||!store.info?.ships?.[slot.id])continue;
    const existing=result.get(slot.id)||[];
    if(!existing.some(badge=>badge.key==='speed'))
      result.set(slot.id,[speedBadge(speed.ships.find(ship=>ship.shipId===slot.id)),...existing]);
  }
  return result;
}
module.exports={selectBadges,withSpeedBadges};
