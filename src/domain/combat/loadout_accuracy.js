'use strict';
const {snapshotMemo}=require('../fleet/equipment_planner');
const {combatBonuses}=require('./equipment_bonuses');
const {fitForLoadout}=require('./gun_fit');

const number=v=>typeof v==='string'&&v.trim()?Number(v):typeof v==='number'?v:NaN;
const unknown=()=>({shelling:null,torpedo:null,fit:null});

// Ordinary daytime attacks: https://wikiwiki.jp/kancolle/命中と回避について
// Keep fractions until the hit formula. Raw accuracy is shared, but neither
// the visible shelling bonus nor day gun fit belongs in torpedo accuracy.
function calculate(store,target,blue){
  const items=target?.items;
  if(!Array.isArray(items))return unknown();
  if(!items.length)return {shelling:0,torpedo:0,fit:0};
  let raw=0,shelling=0,torpedo=0,hasGun=false;
  for(const item of items){
    const master=item?.master,instance=item?.instance,type=item?.type;
    if(!master||!(instance?.api_slotitem_id>0)||!Number.isInteger(type)||type<=0)return unknown();
    // Sparse masters omit zero stats. An explicitly unavailable/invalid value
    // must not be coerced to zero; negative equipment accuracy is legitimate.
    const accuracy='api_houm' in master?number(master.api_houm):0;
    raw+=accuracy;
    const star=number(instance.api_level),main=type===1||type===2||type===3||type===38;
    if(main)hasGun=true;
    if(!Number.isInteger(star)||star<0||star>10){
      shelling=NaN; // Visible bonuses may also be gated by improvement level.
      if(type===5)torpedo=NaN;
      continue;
    }
    if(!star)continue;
    if(main||type===19)shelling+=Math.sqrt(star);
    else if(type===4){
      const icon=number(master.api_type?.[3]);
      if(!Number.isInteger(icon)||icon<=0)shelling=NaN;
      else if(icon===16)shelling+=Math.sqrt(star);
    }else if(type===12||type===13||type===93)shelling+=(accuracy>=3?1.7:1)*Math.sqrt(star);
    // No verified coefficient for machine guns; do not reuse power bonuses.
    else if(type===5)torpedo+=2*Math.sqrt(star);
  }
  if(Number.isFinite(raw+shelling)&&target.ship?.api_ship_id>0&&target.master?.api_stype>0){
    // The full reading might be unknown only for unrelated stats.
    const bonus=blue?.known?blue:combatBonuses(store,target,{stat:'accuracy'});
    shelling=bonus.known?raw+shelling+bonus.accuracy:null;
  }else shelling=null;
  let fit=0;
  if(hasGun){
    const result=fitForLoadout(store,target.id,target.after);
    // The public fit API also returns estimates for unmeasured combinations.
    if(result.known&&!result.estimated)fit=result.value;
  }
  return {shelling,torpedo:Number.isFinite(raw+torpedo)?raw+torpedo:null,fit};
}

function loadoutAccuracy(store,target,blue=null){
  // projectShip reuses the target object only within immutable search scopes.
  return snapshotMemo(store,'loadoutAccuracy',target,()=>calculate(store,target,blue));
}
module.exports={loadoutAccuracy};
