'use strict';
const {enemyCombinedCases}=require('./enemy-combined-cases.cjs');
const {combinedCases}=require('./combined-cases.cjs');
const {nightCases}=require('./night-cases.cjs');
const {salvoCases}=require('./salvo-cases.cjs');
const {advancedBaseCases}=require('./advanced-base-cases.cjs');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {formationAir,stateFor,power}=require('../../src/domain/combat/enemy_land_air');
const {antiAirEnvelope}=require('../../src/domain/routes/route_air');

// Real 6-5 M #1 main/escort and equipment, with synthetic friendly fittings.
// Keep the static aviation fixtures as well: they exercise the original v6
// launch block alongside the new directory, without fleet interception.
function unionDayCases(){
  const [fleet,,,mixed]=enemyCombinedCases(),p=fleet.prepared;
  const [joint]=combinedCases(),[yamato,,nelson]=salvoCases(),night=nightCases().at(-1).prepared;
  const row=formationRecords(require('../../data/sortie/encounters/6-5.json').nodes.M).formations.find(r=>r.pattern===1);
  const group={enemyShips:row.ships,escortFleet:{enemyShips:row.escort},formation:row.formation};
  const {slots,landBaseAirPower}=formationAir(group);
  const landBase={status:'partial',waves:advancedBaseCases()[0].prepared.landBase.waves.slice(0,4),
    enemyAirPower:landBaseAirPower,enemySlots:slots,antiAir:antiAirEnvelope([group])};
  const air=(ownAir,fixed=0)=>({enemyDay:{slots,ownAir},fleetAirDefense:{weights:[8,12,16,8,12,16],defense:0,
    states:[stateFor(ownAir,power(slots,false))],barrages:[],cutins:fixed?[{position:2,roll:1,id:1,fixed,multiplier:1.7}]:[]}});
  const observation=joint.prepared.ownDay[1],ownSpotting=[observation.supremacy,observation.superiority,null,null,null,null];
  const contact={states:['supremacy','superiority','disadvantage','parity','loss'],
    own:{candidates:[{shipIndex:2,bonus:9,rate:.43},{shipIndex:5,bonus:5,rate:1}]},
    enemy:{candidates:[{shipIndex:7,bonus:7,rate:.61},{shipIndex:0,bonus:5,rate:1}]}};
  const special=c=>({allies:c.prepared.allies,special:c.prepared.special,ownFormation:c.prepared.ownFormation});
  const scenario=(name,changes,options=fleet.options)=>({name,prepared:{...p,...changes},options});
  const full={...special(yamato),...air(275),landBase,ownSpotting,practiceNightContact:contact};
  const nightCarrier={allies:[night.allies[0],...p.allies.slice(1)],ownAir:night.ownAir,practiceNightContact:contact};
  return [
    scenario('union-spotting',{ownSpotting,includeNight:false}),
    scenario('union-contact',{ownSpotting,practiceNightContact:contact},
      {...fleet.options,smokeLevel:2,initialHp:[48,49,31,22,9,17],fuelByShip:[.6,.7,.8,.9,1,1]}),
    scenario('union-yamato',{...special(yamato),ownSpotting},{engagement:.6,ammo:.7}),
    scenario('union-spent',{...special(yamato),ownSpotting},{...fleet.options,specialUsed:true}),
    scenario('union-nelson',{...special(nelson),practiceNightContact:contact}),
    scenario('union-mixed-salvo',{...mixed.prepared,...special(nelson),allies:[...nelson.prepared.allies.slice(0,4),...p.allies.slice(4)]}),
    scenario('union-night-carrier',nightCarrier),
    scenario('union-enemy-ci',{...air(0),practiceNightContact:contact}),
    scenario('union-depleted',{...air(0,60),ownSpotting}),
    scenario('union-fba',{...air(650),allies:[joint.prepared.allies[0],...p.allies.slice(1)],ownAir:joint.prepared.ownAir,
      ownDay:[joint.prepared.ownDay[0],observation,null,null,null,null]}),
    scenario('union-base-salvo',full),
    scenario('union-base-stopped',full,{...fleet.options,initialHp:[25,100,100,100,100,100]})
  ];
}
module.exports={unionDayCases};
