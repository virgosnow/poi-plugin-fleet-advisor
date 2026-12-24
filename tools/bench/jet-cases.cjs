'use strict';
const {baseCases}=require('./base-cases.cjs');
const {projectShip,airPower}=require('../../src/domain/fleet/fleet_metrics');
const {projectedHull}=require('../../src/domain/combat/combat_projection');
const {routeJetAttacks,deriveFriendlyAir,deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');
const {prepareBattle}=require('../../src/domain/combat/combat_battle');
const {buildGroundAttack}=require('../../src/domain/combat/combat_ground');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {formationSlots}=require('../../src/domain/combat/enemy_land_air');
const {simulateAirPath,antiAirEnvelope}=require('../../src/domain/routes/route_air');

// Synthetic equipped CVB. Both jet slots also participate in ordinary air;
// the torpedo bomber has two ordinary power modes and never joins the assault.
function jetCases(){
  const store={info:{ships:{},equips:{},resources:[1000,1000,1000,1000]},const:{$ships:{},$equips:{}}};
  const entry={id:1,slots:[201,202,203],ex:0};
  const gear=[[199,'噴式景雲改',57,15,6,7],[200,'橘花改',57,11,12,4],[8,'合成艦攻',8,0,0,5]];
  for(const [i,[mid,name,type,bomb,aa,rank]] of gear.entries()){
    const id=entry.slots[i];
    store.info.equips[id]={api_id:id,api_slotitem_id:mid,api_level:0,api_alv:rank};
    store.const.$equips[mid]={api_id:mid,api_name:name,api_type:[0,0,type,type],api_baku:bomb,api_tyku:aa,
      api_raig:type===8?10:0,api_houg:0,api_tais:0,api_souk:0,api_houk:0,api_houm:0,api_leng:0};
  }
  store.const.$ships[1]={api_id:1,api_name:'合成装甲空母',api_stype:18,api_ctype:0,api_aftershipid:'0',
    api_slot_num:3,api_maxeq:[34,24,18],api_leng:2,api_houg:[65,65],api_raig:[0,0]};
  store.info.ships[1]={api_id:1,api_ship_id:1,api_lv:95,api_cond:55,api_slot:entry.slots,api_slot_ex:0,
    api_onslot:[31,17,12],api_nowhp:90,api_maxhp:90,api_lucky:[25,99],api_karyoku:[65,65],
    api_raisou:[0,0],api_soukou:[70,70],api_kyouka:[0,0,0,0,0],api_kaihi:[60,60]};
  const projected=[projectShip(store,1,entry)],air=airPower(store,projected);
  const nodes=require('../../data/sortie/encounters/6-4.json').nodes;
  function scenario(name,nodeId,pattern,base){
    const enemy=formationRecords(nodes[nodeId]).formations.find(row=>row.pattern===pattern);
    // The island and its cruiser escort have known AA but no aircraft.
    const ships=nodeId==='N'?enemy.ships.filter(s=>[1672,1554].includes(s.apiId)):enemy.ships;
    const formation={enemyShips:ships,formation:enemy.formation},slots=formationSlots(formation);
    const enemyAir=ships.map(s=>deriveEnemyAir(store,s,{nodeKind:'battle'}));
    if(!slots||slots.length||enemyAir.some(a=>a.status!=='known'||a.attacks.length))throw Error(`${name}: enemy aircraft`);
    const antiAir=antiAirEnvelope([formation]);
    const path=simulateAirPath(air,[{id:nodeId,kind:'battle',enemyAirPower:0,antiAir,enemyJets:false}]);
    if(path.status!=='estimated')throw Error(path.reason);
    const step=path.steps[0],slotRemaining=Object.fromEntries(step.aircraft.map(s=>[s.slot,s.planes]));
    const ownAir=[deriveFriendlyAir(store,entry,{nodeKind:'battle',slotRemaining,jetStageKnown:true})];
    const ground=[ships.map(s=>s.kind==='installation'?buildGroundAttack(store,entry,s,{slotRemaining}):null)];
    const prepared=prepareBattle([projectedHull(store,entry)],ships,{area:'6-4',nodeId,kind:'battle',projected,
      ownAir,enemyAir,ground,enemyFormation:enemy.formation[0],hitModel:'route'});
    prepared.ownJet=routeJetAttacks(projected,step.jetAssault,reason=>{throw Error(reason);});
    prepared.enemyDay={slots,ownAir:(step.before.min+step.before.max)/2};
    if(base)prepared.landBase=base;
    return {name,prepared,options:{conditions:[55],ammoByShip:[.8]}};
  }
  return [scenario('jet-assault','A',4),scenario('jet-lbas-air','A',4,baseCases()[0].prepared.landBase),
    scenario('jet-ground','N',2)];
}
module.exports={jetCases};
