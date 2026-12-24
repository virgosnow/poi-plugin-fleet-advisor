'use strict';
const {combinedCases}=require('./combined-cases.cjs');
const {enemyCombinedCases}=require('./enemy-combined-cases.cjs');
const {groundAirCases}=require('./ground-air-cases.cjs');
const {jetCases}=require('./jet-cases.cjs');
const {advancedBaseCases}=require('./advanced-base-cases.cjs');
const {formationSlots,power}=require('../../src/domain/combat/enemy_land_air');
const {antiAirEnvelope}=require('../../src/domain/routes/route_air');

// Keep the actual formation, slot IDs and AA data. Base allocation and
// aircraft are synthetic combat fixtures, not statements of map eligibility.
function withStrikes(c,{waves,jet,ownAir}){
  const {prepared:p,options}=structuredClone(c);
  const ids=ships=>ships.map(s=>({apiId:s.id}));
  const group={enemyShips:ids(p.combined?p.enemyMain:p.foes),formation:[p.enemyFormation],
    ...(p.combined?{escortFleet:{enemyShips:ids(p.enemyEscort)}}:{})};
  const slots=formationSlots(group);
  if(!slots)throw Error(`Incomplete dynamic formation ${c.name}`);
  if(waves)p.landBase={waves,enemySlots:slots,enemyAirPower:power(slots,true),antiAir:antiAirEnvelope([group])};
  if(jet)p.ownJet=jet;
  if(ownAir!=null)p.enemyDay={slots,ownAir};
  if(p.combined){
    p.fleetAirDefense={weights:p.allies.map((s,i)=>i===0?180:70),defense:36.5,states:['parity'],
      barrages:[{position:1,rate:.35}],cutins:[{id:1,position:0,roll:.4,fixed:7,multiplier:1.7}]};
    p.ownSpotting=p.allies.map((_,i)=>i?null:[{id:'doubleAttack',chance:.55,multiplier:1.2,hits:2}]);
  }
  return {name:c.name+(jet?'-jet':'')+(waves?'-base':'')+(ownAir==null?'':'-'+ownAir),prepared:p,options};
}
function dynamicAirCases(){
  const [air]=combinedCases(),[union]=enemyCombinedCases(),[multi]=advancedBaseCases(),[jet]=jetCases();
  const jets=jet.prepared.ownJet,waves=multi.prepared.landBase.waves.slice(0,4);
  const rows=[withStrikes(air,{jet:jets,ownAir:130}),withStrikes(air,{jet:jets,waves,ownAir:90}),
    ...[0,45,95,180].map(ownAir=>withStrikes(air,{waves,ownAir})),
    withStrikes(union,{ownAir:0}),withStrikes(union,{waves,ownAir:150}),
    ...groundAirCases().slice(0,4).map(c=>withStrikes(c,{waves,ownAir:120}))];
  const stopped=structuredClone(rows[7]);stopped.name+='-stopped';
  stopped.options.initialHp=stopped.prepared.allies.map((s,i)=>i?s.hp:1);
  const smoke=structuredClone(rows[7]);smoke.name+='-smoke';smoke.options.smokeLevel=2;
  const raids=require('./air-cases.cjs').airCases();
  const installation=groundAirCases()[2];
  installation.name='installation-raid';
  Object.assign(installation.prepared,{kind:'aerialRaid',includeNight:false,practiceNightContact:null,
    ownDay:null,enemyDay:null,ownAir:null});
  return [...rows,stopped,smoke,...[raids[2],raids[4],installation].map(c=>withStrikes(c,{waves})),installation];
}
module.exports={withStrikes,dynamicAirCases};
