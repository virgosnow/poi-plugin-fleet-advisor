'use strict';
const {airPower,projectShip}=require('../../src/domain/fleet/fleet_metrics');
const {projectedHull}=require('../../src/domain/combat/combat_projection');
const {deriveFriendlyAir,deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {formationSlots}=require('../../src/domain/combat/enemy_land_air');
const {prepareBattle}=require('../../src/domain/combat/combat_battle');
const carrier=require('../../src/domain/combat/carrier_cutin');
const spotting=require('../../src/domain/combat/day_spotting');

// Synthetic, already-equipped ships. Keep capacity separate from known live
// counts: an empty bomber slot still belongs to the projected carrier loadout.
function fleet(store,fits){
  return fits.map(({stype,types,planes,ranks},i)=>{
    const id=i+1,bb=stype===9,fire=bb?105:65;
    const slots=types.map((type,j)=>{
      const slot=100*id+j,mid=type;
      store.info.equips[slot]={api_id:slot,api_slotitem_id:mid,api_level:0,api_alv:ranks[j]};
      store.const.$equips[mid]={api_id:mid,api_name:`合成装备${type}`,api_type:[0,0,type,type],
        api_houg:type===3?15:0,api_baku:type===7?15:0,api_raig:type===8?10:0,
        api_tyku:[6,45].includes(type)?9:0,api_saku:type===10?6:3,api_tais:0,
        api_souk:0,api_houk:0,api_houm:0,api_leng:type===3?3:0};
      return slot;
    });
    store.const.$ships[id]={api_id:id,api_name:`合成舰${id}`,api_stype:stype,api_ctype:0,api_aftershipid:'0',
      api_slot_num:slots.length,api_maxeq:bb?[0,0,4,4]:[34,24,18,18],api_leng:bb?3:2,
      api_houg:bb?[75,75]:[65,65],api_raig:[0,0]};
    store.info.ships[id]={api_id:id,api_ship_id:id,api_lv:95,api_cond:49,api_slot:slots,api_slot_ex:0,
      api_onslot:planes.slice(),api_nowhp:90,api_maxhp:90,api_lucky:[25,99],api_sakuteki:[60,90],
      api_karyoku:[fire,fire],api_raisou:[0,0],api_soukou:[70,70],api_kyouka:[0,0,0,0,0],api_kaihi:[60,60]};
    return {id,slots,ex:0};
  });
}

// As in route_estimate.dayOptions, each roll is conditional on all previous
// modes failing. The battle selects the state, not the projected loadout.
function dayOptions(store,projected){
  const context=carrier.createContext(store,projected);
  return projected.map((target,i)=>{
    const alive=slot=>target.ship.api_onslot[slot]>0;
    const reading=target.master.api_stype===9?spotting.read(target,store,i===0,context):
      carrier.liveReading(context,target,i===0,alive);
    if(!reading)return null;
    if(reading.ci.reason)throw Error(reading.ci.reason);
    const modes=state=>reading.attacks.map((mode,k)=>({...mode,chance:reading.ci.rates[state].rows[k].chance}));
    return {superiority:modes('superiority'),supremacy:modes('supremacy')};
  });
}

function scenario(name,fits,options,missingAir=false){
  const store={info:{ships:{},equips:{}},const:{$ships:{},$equips:{}}};
  const entries=fleet(store,fits),projected=entries.map(e=>projectShip(store,e.id,e));
  const friendly=entries.map(e=>projectedHull(store,e));
  const node=require('../../data/sortie/encounters/3-1.json').nodes.F;
  const enemy=formationRecords(node).formations.find(row=>row.pattern===4);
  const ownAir=entries.map((e,i)=>deriveFriendlyAir(store,e,{nodeKind:node.kind,slotRemaining:fits[i].planes}));
  const enemyAir=enemy.ships.map(s=>deriveEnemyAir(store,s,{nodeKind:node.kind}));
  const prepared=prepareBattle(friendly,enemy.ships,{area:'3-1',nodeId:'F',kind:node.kind,projected,
    ownAir,enemyAir,enemyFormation:enemy.formation[0],hitModel:'route'});
  const ownDay=dayOptions(store,projected);
  if(ownDay.some(Boolean))prepared.ownDay=ownDay;
  // The cruisers carry scouts only. No air-control reading is different from
  // a known 0 vs 0: keep the recipes in both cases to exercise the state gate.
  if(!missingAir){
    const air=airPower(store,projected),slots=formationSlots({enemyShips:enemy.ships});
    prepared.enemyDay={slots,ownAir:(air.min+air.max)/2};
  }
  return {name,prepared,options};
}

function dayCases(){
  const cv={stype:11,types:[8,7,7,6],planes:[28,20,16,18],ranks:[7,5,7,7]};
  const bb={stype:9,types:[3,3,10,45],planes:[0,0,4,4],ranks:[0,0,0,7]};
  return [
    scenario('carrier-day',[cv],{conditions:[55],engagement:1.2}),
    scenario('battleship-day',[bb],{conditions:[49]}),
    scenario('carrier-medium',[cv],{conditions:[49],initialHp:[45]}),
    scenario('armored-carrier-medium',[{...cv,stype:18}],{conditions:[49],initialHp:[45]}),
    scenario('carrier-grounded',[{...cv,planes:[0,0,0,18]}],{conditions:[49]}),
    scenario('carrier-battleship-day',[cv,{...bb,types:[3,3,10,19],planes:[0,0,4,0],ranks:[0,0,0,0]}],
      {conditions:[60,28],engagement:.8,fuelByShip:[.7,.8],ammoByShip:[1,.8]}),
    scenario('battleship-zero-air',[{...bb,planes:[0,0,4,0]}],{conditions:[49]}),
    scenario('carrier-missing-air',[cv],{conditions:[55],engagement:1.2},true)
  ];
}

module.exports={dayCases};
