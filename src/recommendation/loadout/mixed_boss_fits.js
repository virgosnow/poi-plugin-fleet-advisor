'use strict';
const {bossAswFits}=require('./boss_asw');
const {balancedCoverLoadouts}=require('./carrier_cover');
const {safeDefenseFit}=require('./smoke_refit');
const {equipmentForFleet}=require('./equipment_borrowing');

// Expand only representative fleets, not every single-slot permutation. Give
// the original, its best escort and a different hull set a chance to compete
// with the same air-base dispatches. The pilot, not the equipment proxy, ranks them.
function mixedBossFits(store,finalists,inventory,args,option,goal,finalist,pilot){
  const base=finalists[0].row,extra=[],seen=new Set();
  const hulls=row=>row.scheme.ships.map(s=>s.id).sort((a,b)=>a-b).join(',');
  const primary=hulls(base),other=finalists.find(c=>hulls(c.row)!==primary)?.row;
  const opening=finalists.find(c=>c.name==='mixed-opening')?.row;
  const armored=finalists.find(c=>c.name==='search-armored')?.row;
  function checked(source,scheme,name){
    const key=JSON.stringify(scheme.ships);
    if(seen.has(key))return null;
    const candidate=finalist({name,scheme});
    if(!candidate||!safeDefenseFit(source,candidate.row,option,args.landBases))return null;
    seen.add(key);return candidate;
  }
  const stock=row=>equipmentForFleet(inventory,row.scheme.ships,args.automaticFilters);
  const escorts=(row,limit)=>{
    const fits=bossAswFits(store,row.scheme,stock(row),{profile:row.profile,heldSlots:args.heldSlots,goal});
    let accepted=0;
    for(const scheme of fits){
      const trial=checked(row,scheme,row===armored?'armored-asw':'boss-asw');
      if(!trial)continue;
      extra.push(trial);
      if(++accepted>=limit)break;
    }
  };
  escorts(base,3);
  const escort=extra[0]?.row;
  const retained=pilot&&checked(pilot,pilot.scheme,'boss-asw');
  if(retained)extra.push(retained);
  const covered=new Set([primary]);
  for(const row of [armored,other,opening])if(row&&!covered.has(hulls(row))){
    covered.add(hulls(row));escorts(row,1);
  }
  if((args.airGoal??'superiority')==='superiority'&&base.scores.airGoalShortfall>0){
    // Evaluate legal layouts before picking the cover representative. A
    // stronger fighter can cost the scout that guarantees the Boss branch.
    const covers=balancedCoverLoadouts(store,base.scheme,stock(base),args.heldSlots);
    const best=covers.map(scheme=>checked(base,scheme,'boss-cover')).filter(Boolean)
      .sort((a,b)=>a.row.scores.airGoalShortfall-b.row.scores.airGoalShortfall||
        b.row.scores.carrierStrikeProxy-a.row.scores.carrierStrikeProxy)[0];
    if(best){
      extra.push(best);
      if(escort){
        const ships=best.row.scheme.ships.map((ship,i)=>
          [7,11,18].includes(base.route.ships[i].stype)?ship:escort.scheme.ships[i]);
        const combined=checked(escort,{...escort.scheme,ships},'boss-asw-cover');
        if(combined)extra.push(combined);
      }
    }
  }
  return extra;
}
module.exports={mixedBossFits};
