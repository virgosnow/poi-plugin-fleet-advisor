'use strict';
// Both sides use the same reference. Search and equipment come from
// different sources for owned ships and catalogued enemies.
const fleetTerm=search=>Math.floor(Math.sqrt(search)+.1*search);
function observationTerm(luck,fleet,equipment,flagship,supremacy){
  return Math.floor(Math.floor(Math.sqrt(luck)+10)+
    (supremacy?.7*(fleet+1.6*equipment+10):.6*(fleet+1.2*equipment)))+(flagship?15:0);
}
module.exports={fleetTerm,observationTerm};
