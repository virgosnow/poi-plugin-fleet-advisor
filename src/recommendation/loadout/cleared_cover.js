'use strict';
const {coverage}=require('./surface_cover');
const {equipmentForFleet}=require('./equipment_borrowing');
const {preservesRouting}=require('../../application/joint_fitting_comparison');
const {preservesEnrouteParity}=require('../../application/surface_air_comparison');

// Cleared 5-5 S has two air thresholds, but the K/J/H and P fights still
// precede it. Use the lower bound *at S*, not the departure air power.
function clearedCover(store,base,{option,inventory,automaticFilters,heldSlots,fit}){
  if(base.route.area!=='5-5'||base.route.encounterStage!=='after'||!fit||!inventory||
    !base.route.ships.some(h=>[7,11,18].includes(h.stype))||!coverage(base.scores,'S'))return [];
  const {clearedCarrierFits}=require('./cleared_carrier');
  const stock=equipmentForFleet(inventory,base.scheme.ships,automaticFilters);
  const tiers=new Map();
  for(const scheme of clearedCarrierFits(store,base.scheme,stock,heldSlots)){
    const candidate=fit({name:'cleared-cover',scheme});if(!candidate)continue;
    const {row}=candidate,air=coverage(row.scores,'S');
    if(!air?.parity||!air.covered||row.route.encounterStage!=='after'||
      row.scores.openingAswCount<base.scores.openingAswCount||row.scores.openingTorpedoCount<base.scores.openingTorpedoCount||
      !preservesRouting(base,row,option)||!preservesEnrouteParity(store,base,row,option))continue;
    const old=tiers.get(air.covered);
    if(!old||row.scores.strengthProxy>old.row.scores.strengthProxy)tiers.set(air.covered,candidate);
  }
  return [...tiers.values()];
}
module.exports={clearedCover};
