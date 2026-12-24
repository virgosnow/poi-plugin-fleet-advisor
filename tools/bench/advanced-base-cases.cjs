'use strict';
const {cases,extraCases}=require('./combat-cases.cjs');
const {groundCases}=require('./ground-cases.cjs');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');
const {prepareBattle}=require('../../src/domain/combat/combat_battle');
const {formationAir}=require('../../src/domain/combat/enemy_land_air');
const {antiAirEnvelope}=require('../../src/domain/routes/route_air');
const land=require('../../src/domain/combat/land_base');

// Synthetic friendly inventory, projected by the normal squadron inspector.
// [type, AA, torpedo, bomb, ASW, LoS]; slot array order differs from slot IDs.
const gear={
  101:[47,1,9,10,2],102:[47,3,11,13,8],103:[47,2,10,12,11],104:[53,3,12,15,0],
  105:[48,10,0,0,0],106:[6,9,0,0,0],107:[7,2,0,11,3],108:[8,1,9,0,7],
  109:[25,0,0,0,10],110:[10,1,0,0,9],311:[49,3,0,0,0,8],312:[49,3,0,0,0,9]
};
function squadron(rid,planes,repeat=2){
  const store={info:{equips:{}},const:{$equips:{}}};
  const slots=planes.map(([master,count,rank,stars],i)=>{
    const [type,aa,torpedo,bomb,asw,los=0]=gear[master],itemId=1000+rid*10+i;
    store.const.$equips[master]={api_type:[0,0,type],api_distance:8,api_tyku:aa,api_raig:torpedo,
      api_baku:bomb,api_tais:asw,api_saku:los};
    store.info.equips[itemId]={api_slotitem_id:master,api_level:stars,api_alv:rank};
    return {slotId:[3,1,4,2][i],itemId,count,maxCount:type===49?4:18,state:1};
  });
  const view=land.inspectSquadron(store,{rid,slots});
  if(view.status!=='ready')throw Error(view.reasons.join('; '));
  return Array.from({length:repeat},()=>({rid,slots:view.slots,reconMultiplier:view.reconMultiplier,
    reconAttackMultiplier:land.reconAttackMultiplier(view.slots),airPower:view.airPower}));
}
function scenario(name,{prepared,options},waves,formation){
  const group={enemyShips:prepared.foes.map(s=>({apiId:s.id})),formation};
  const {slots,landBaseAirPower}=formationAir(group);
  if(!slots)throw Error('Incomplete enemy aircraft for '+name);
  prepared.landBase={status:'partial',waves,enemyAirPower:landBaseAirPower,
    enemySlots:slots,antiAir:antiAirEnvelope([group])};
  return {name,prepared,options};
}
function advancedBaseCases(){
  // Use 5-3 Q as an air-combat fixture, not a claim that this map permits
  // bases. The actual 90-plane fighter slot and two recon slots participate
  // in LBAS, with no follow-up carrier launch or day spotting model.
  const [pair,patrol]=cases();
  const node=require('../../data/sortie/encounters/5-3.json').nodes.Q;
  const group=formationRecords(node).formations.find(f=>f.ships.some(s=>s.apiId===1548));
  const store={const:{$equips:{
    1:{api_id:1,api_name:'深海棲艦戦 Mark.II',api_type:[0,0,6],api_tyku:5},
    2:{api_id:2,api_name:'深海ソナー Mk.II',api_type:[0,0,14]}
  }}};
  const enemyAir=group.ships.map(s=>deriveEnemyAir(store,s,{nodeKind:'battle'}));
  const prepared=prepareBattle(pair.prepared.allies,group.ships,{area:'5-3',nodeId:'Q',kind:'battle',
    enemyAir,enemyFormation:group.formation[0],hitModel:'route'});
  const strike=[[101,18,2,0],[101,16,0,0],[101,9,0,0],[101,18,1,0]];
  const heavy=[[104,9,4,6],[102,16,7,4],[107,12,3,0],[312,4,7,0]];
  const patrolPlanes=[[103,18,7,3],[109,10,0,0],[110,4,3,2],[108,14,4,0]];
  return [
    scenario('base-multi',{prepared,options:{conditions:[49,55],ammoByShip:[.6,.8]}},[
      ...squadron(1,strike),...squadron(2,heavy),
      ...squadron(3,[[105,18,7,6],[106,18,7,2],[102,17,7,5],[311,4,5,0]])
    ],group.formation),
    scenario('base-ground',groundCases()[1],[...squadron(1,heavy),...squadron(3,strike,1)]),
    // A non-ASW wave against pure submarines must not consume RNG or planes.
    scenario('base-asw',patrol,[...squadron(1,strike),...squadron(2,patrolPlanes)]),
    scenario('base-mixed',extraCases()[0],[...squadron(3,patrolPlanes),...squadron(1,heavy,1)])
  ];
}
module.exports={advancedBaseCases};
