'use strict';
const {projectShip}=require('../../src/domain/fleet/fleet_metrics');
const {projectedHull}=require('../../src/domain/combat/combat_projection');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {buildGroundAttack}=require('../../src/domain/combat/combat_ground');
const {prepareBattle,deriveOwnNight}=require('../../src/domain/combat/combat_battle');

// Synthetic equipped DDs: rocket, ordinary guns with radar, and improved
// landing craft. Project both surface and ground readings from the same fit.
function destroyers(store,count){
  const gear=[
    [2,'12.7cm連装砲',1,2,0],[88,'22号対水上電探改四',12,0,8],
    [126,'WG42 (Wurfgerät 42)',37,1,0],[166,'大発動艇(八九式中戦車＆陸戦隊)',24,2,0],
    [167,'特二式内火艇',46,0,0]
  ];
  for(const [id,name,type,fire,hit] of gear)store.const.$equips[id]={api_id:id,api_name:name,
    api_type:[0,0,type,type],api_houg:fire,api_houm:hit,api_leng:type===1?1:0,
    api_houk:0,api_raig:0,api_souk:0,api_tais:0};
  const fits=[[2,2,126],[2,2,88],[166,167,126],[2,2,166],[2,88,126],[2,2,167]];
  return fits.slice(0,count).map((fit,i)=>{
    const id=i+1,base=48+i,fire=fit.reduce((n,k)=>n+store.const.$equips[k].api_houg,base);
    const slots=fit.map((mid,j)=>{
      const slot=id*10+j;
      store.info.equips[slot]={api_id:slot,api_slotitem_id:mid,api_level:mid===166?6:mid===167?10:0};
      return slot;
    });
    store.const.$ships[id]={api_id:id,api_name:`合成駆逐艦${id}`,api_stype:2,api_ctype:0,api_aftershipid:'0',
      api_slot_num:3,api_maxeq:[0,0,0],api_leng:1,api_houg:[base,base],api_raig:[76,76]};
    store.info.ships[id]={api_id:id,api_ship_id:id,api_lv:88,api_cond:49,api_maxhp:32,api_nowhp:32,
      api_slot:slots,api_slot_ex:0,api_onslot:[0,0,0],api_kyouka:[0,0,0,0,0],api_soukou:[48,48],
      api_karyoku:[fire,fire],api_raisou:[76,76],api_taisen:[65,89],api_kaihi:[74+i,90],api_lucky:[18,59]};
    return {id,slots,ex:0};
  });
}

function groundCases(){
  const node=require('../../data/sortie/encounters/6-4.json').nodes.N;
  const {formations}=formationRecords(node);
  // Subsets, not full boss fleets: omit aircraft-bearing enemies and retain
  // the source order, formation, armour ranges and actual target identities.
  function scenario(name,pattern,keep,count,ownFormation,options){
    const enemy=formations.find(row=>row.pattern===pattern);
    const foes=enemy.ships.filter(s=>keep.includes(s.apiId));
    const store={info:{ships:{},equips:{}},const:{$ships:{},$equips:{}}};
    const entries=destroyers(store,count),projected=entries.map(e=>projectShip(store,e.id,e));
    const ground=entries.map(e=>foes.map(s=>s.kind==='installation'?buildGroundAttack(store,e,s):null));
    const prepared=prepareBattle(entries.map(e=>projectedHull(store,e)),foes,{area:'6-4',nodeId:'N',kind:node.kind,
      projected,ground,ownFormation,enemyFormation:enemy.formation[0],hitModel:'route'});
    return {name,prepared,options};
  }
  return [
    scenario('ground-battery',1,[1665],2,'lineAhead',{conditions:[49,55]}),
    scenario('ground-mixed',1,[1666,1665,1575],4,'doubleLine',{engagement:.8,conditions:[55,49,28,49],
      initialHp:[32,25,16,30],ammoByShip:[.8,1,.6,1],fuelByShip:[1,.7,.9,.5]}),
    scenario('ground-island-smoke',5,[1672,1667,1666,1665,1558],6,'echelon',{engagement:1.2,smokeLevel:1,
      conditions:[49,60,49,18,49,32],initialHp:[16,32,32,30,28,32],ammo:.8})
  ];
}

// Keep hull, surface and installation effects tied to one equipped loadout.
// The two carriers differ in dive bomber eligibility, not in target lists.
function capital(store,id,fit){
  const gear=[
    [7,'35.6cm連装砲',3,15],[35,'三式弾',18,0],[36,'九一式徹甲弾',19,8],
    [25,'零式水上偵察機',10,0],[20,'零式艦戦21型',6,0],[17,'天山',8,0],
    [24,'彗星',7,0],[233,'F4U-1D',7,1],[199,'噴式景雲改',57,0]
  ];
  for(const [mid,name,type,fire] of gear)store.const.$equips[mid]={api_id:mid,api_name:name,
    api_type:[0,0,type,type],api_houg:fire,api_leng:type===3?3:0,api_saku:type===10?5:0,
    api_raig:type===8?8:0,api_baku:type===7?7:type===57?15:0,api_tyku:type===6?5:0,
    api_souk:0,api_houk:0,api_houm:0,api_tais:0};
  const bb=fit.includes(7),stype=bb?9:fit.includes(199)?18:11;
  const planes=bb?[0,0,fit.includes(25)?4:0,0]:[24,20,16,12];
  const slots=fit.map((mid,j)=>{
    const slot=100*id+j;
    store.info.equips[slot]={api_id:slot,api_slotitem_id:mid,api_level:mid===7?6:0,api_alv:planes[j]?7:0};
    return slot;
  });
  const base=bb?80:60,fire=fit.reduce((n,k)=>n+store.const.$equips[k].api_houg,base);
  store.const.$ships[id]={api_id:id,api_name:`合成主力艦${id}`,api_stype:stype,api_ctype:0,api_aftershipid:'0',
    api_slot_num:4,api_maxeq:planes,api_leng:bb?3:2,api_houg:[base,base],api_raig:[0,0]};
  store.info.ships[id]={api_id:id,api_ship_id:id,api_lv:95,api_cond:49,api_slot:slots,api_slot_ex:0,
    api_onslot:planes.slice(),api_nowhp:90,api_maxhp:90,api_lucky:[25,99],api_sakuteki:[60,90],
    api_karyoku:[fire,fire],api_raisou:[0,0],api_soukou:[80,80],api_kyouka:[0,0,0,0,0],api_kaihi:[60,60]};
  return {id,slots,ex:0};
}

function capitalGroundCases(){
  const {deriveFriendlyAir,routeJetAttacks}=require('../../src/domain/combat/combat_air_asw');
  const {formationSlots}=require('../../src/domain/combat/enemy_land_air');
  const {airPower}=require('../../src/domain/fleet/fleet_metrics');
  const node=require('../../data/sortie/encounters/6-4.json').nodes.N;
  const enemy=formationRecords(node).formations.find(row=>row.pattern===5);
  function scenario(name,fits,options,{opening=false,pursuit=false,base=false,jet=false}={}){
    // Omit the aircraft-bearing depot. Batteries have unresolved special AA,
    // so the land-base case uses just the island and the surface transport.
    const foes=enemy.ships.filter(s=>s.apiId!==1656&&(!base||[1672,1558].includes(s.apiId)));
    const store={info:{ships:{},equips:{}},const:{$ships:{},$equips:{}}};
    const dd=destroyers(store,3);
    for(const e of dd)store.info.ships[e.id].api_sakuteki=[40,50];
    const entries=[...fits.map((fit,i)=>capital(store,4+i,fit)),...dd];
    const projected=entries.map(e=>projectShip(store,e.id,e));
    const kind=opening?'nightBattle':'battle';
    const airOpts=e=>({nodeKind:kind,slotRemaining:store.info.ships[e.id].api_onslot,jetStageKnown:jet});
    const ownAir=entries.map(e=>deriveFriendlyAir(store,e,airOpts(e)));
    const ownNight=entries.map(e=>deriveOwnNight(store,e,airOpts(e)));
    const ground=entries.map((e,i)=>foes.map(s=>s.kind==='installation'?
      buildGroundAttack(store,e,s,{...airOpts(e),nightCarrier:ownNight[i]}):null));
    const prepared=prepareBattle(entries.map(e=>projectedHull(store,e)),foes,{area:'6-4',nodeId:'N',kind,
      projected,ground,ownAir,ownNight,includeNight:pursuit,ownFormation:'doubleLine',enemyFormation:enemy.formation[0],hitModel:'route'});
    const formation={enemyShips:foes,formation:enemy.formation},enemySlots=formationSlots(formation);
    if(fits[0].includes(25)){
      // The BB can spot against the transport, but not the installations.
      const context=require('../../src/domain/combat/carrier_cutin').createContext(store,projected);
      const reading=require('../../src/domain/combat/day_spotting').read(projected[0],store,true,context);
      if(reading.ci.reason)throw Error(reading.ci.reason);
      const modes=state=>reading.attacks.map((m,i)=>({...m,chance:reading.ci.rates[state].rows[i].chance}));
      prepared.ownDay=entries.map((_,i)=>i?null:{supremacy:modes('supremacy'),superiority:modes('superiority')});
      const air=airPower(store,projected);
      prepared.enemyDay={slots:enemySlots,ownAir:(air.min+air.max)/2};
    }
    if(jet)prepared.ownJet=routeJetAttacks(projected,{active:[true,true],attacks:[
      {shipId:entries[1].id,slot:0,masterId:199,planes:[24,24]}
    ]},reason=>{throw Error(reason);});
    if(base){
      store.info.equips[901]={api_slotitem_id:901,api_level:4,api_alv:7};
      store.const.$equips[901]={api_type:[0,0,47],api_distance:7,api_tyku:3,api_baku:12,api_raig:9};
      const wave={areaId:6,rid:1,targets:['N'],slots:[{itemId:901,slotId:2,state:1,count:18,maxCount:18}]};
      const air=require('../../src/domain/combat/land_base').prepare(store,[wave],{area:'6-4',nodeId:'N',nodeKind:kind,enemyAirPower:0});
      const antiAir=require('../../src/domain/routes/route_air').antiAirEnvelope([formation]);
      prepared.landBase={...air,enemySlots,antiAir};
      prepared.enemyDay={slots:enemySlots,ownAir:0};
    }
    return {name,prepared,options};
  }
  const bb=[7,7,35,36],scout=[7,7,25,36],cv=[233,17,20,20],blocked=[24,17,20,20];
  return [
    scenario('capital-ground',[bb],{conditions:[55,49,49,28],initialHp:[90,16,30,32],
      engagement:.8,ammoByShip:[.8,1,.6,.8],fuelByShip:[1,.8,.7,1]},{pursuit:true}),
    scenario('capital-ground-opening-night',[[7,7,7,35]],{conditions:[49,55,49,49],initialHp:[45,32,16,30],smokeLevel:1},{opening:true}),
    scenario('capital-ground-carriers',[scout,cv,blocked],{conditions:[60,55,49,49,49,49],engagement:1.2}),
    scenario('capital-ground-jet',[scout,[199,233,17,20]],{conditions:[49,55,49,49,49]},{jet:true}),
    scenario('capital-ground-base',[bb],{conditions:[49,49,55,49],ammo:.8},{base:true})
  ];
}
module.exports={groundCases,capitalGroundCases,destroyers,capital};
