'use strict';
const {cases}=require('./combat-cases.cjs');
const {airCases}=require('./air-cases.cjs');
const {airPower,projectShip}=require('../../src/domain/fleet/fleet_metrics');
const {projectedHull}=require('../../src/domain/combat/combat_projection');
const {deriveFriendlyAir,deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {formationSlots,power,stateFor}=require('../../src/domain/combat/enemy_land_air');
const {resolve}=require('../../src/domain/combat/enemy_equipment');
const {prepareBattle}=require('../../src/domain/combat/combat_battle');
const carrier=require('../../src/domain/combat/carrier_cutin');
const spotting=require('../../src/domain/combat/day_spotting');
const catalog=new Map(require('../../data/sortie/enemy_catalog.json').enemies.map(s=>[s.apiId,s]));

// Resolve the actual formation's equipment by Wiki anchor, keeping the ship
// catalogue's spelling for deriveEnemyAir. No prior waves: start at capacity.
function enemyReading(ship){
  const equipment=catalog.get(ship.apiId).equipment;
  const $equips=equipment.filter(e=>!e.notEquippable).map((ref,i)=>{
    const {equipmentTypeId,stats}=resolve(ref);
    return {api_id:1000+i,api_name:ref.name,api_type:[0,0,equipmentTypeId],api_baku:stats.bomber,api_raig:stats.torpedo};
  });
  return deriveEnemyAir({const:{$equips}},ship,{nodeKind:'battle',slotRemaining:equipment.map(e=>e.slotCapacity)});
}

// Synthetic equipped ships, as in day-cases. Preserve original capacities
// even when all bombers have been lost: prepareBattle must ground the CVL.
const bb={stype:9,hp:90,fire:105,types:[3,3,10,19],capacity:[0,0,4,0]};
const cl={stype:3,hp:48,fire:55,torpedo:72,asw:100,types:[14,22]};
const dd={stype:2,hp:30,fire:40,torpedo:65,asw:100,types:[14]};
const cv={stype:11,hp:90,fire:65,types:[8,7,6,6],capacity:[24,18,36,36]};
const cvl={stype:7,hp:60,fire:45,asw:70,types:[8,7,6],capacity:[18,12,12]};
function equip(store,{stype,hp,fire,torpedo=0,asw=0,types,capacity=types.map(()=>0),planes=capacity},id){
  const slots=types.map((type,j)=>{
    const slot=100*id+j;
    store.info.equips[slot]={api_id:slot,api_slotitem_id:type,api_level:0,api_alv:type===7?5:capacity[j]?7:0};
    store.const.$equips[type]={api_id:type,api_name:type===22?'甲標的 甲型':`合成装备${type}`,api_type:[0,0,type,type],
      api_houg:type===3?15:0,api_baku:type===7?12:0,api_raig:type===8?10:0,api_tyku:type===6?13:0,
      api_saku:type===10?6:3,api_tais:({8:9,7:4,14:10})[type]||0,api_souk:0,api_houk:0,api_houm:0,api_leng:0};
    return slot;
  });
  const base=stype===9?fire-30:fire;
  store.const.$ships[id]={api_id:id,api_name:`合成舰${id}`,api_stype:stype,api_ctype:0,api_aftershipid:'0',
    api_slot_num:slots.length,api_maxeq:capacity,api_leng:stype===9?3:stype===2?1:2,api_houg:[base,base],api_raig:[torpedo,torpedo]};
  store.info.ships[id]={api_id:id,api_ship_id:id,api_lv:95,api_cond:49,api_slot:slots,api_slot_ex:0,
    api_onslot:planes,api_nowhp:hp,api_maxhp:hp,api_lucky:[25,99],api_sakuteki:[60,90],api_taisen:[asw,asw],
    api_karyoku:[fire,fire],api_raisou:[torpedo,torpedo],api_soukou:[hp-10,hp-10],api_kyouka:[0,0,0,0,0],api_kaihi:[60,60]};
  return {id,slots,ex:0};
}

function scenario(name,area,fits,options={},includeNight=false){
  const node=require(`../../data/sortie/encounters/${area}.json`).nodes.J;
  const enemy=formationRecords(node).formations.find(row=>row.pattern===4);
  const slots=formationSlots({enemyShips:enemy.ships}),enemyAir=enemy.ships.map(enemyReading);
  const store={info:{ships:{},equips:{}},const:{$ships:{},$equips:{}}};
  const entries=fits.map((fit,i)=>equip(store,fit,i+1));
  const projected=entries.map(e=>projectShip(store,e.id,e)),friendly=entries.map(e=>projectedHull(store,e));
  const ownAir=entries.map((e,i)=>deriveFriendlyAir(store,e,{nodeKind:node.kind,
    slotRemaining:projected[i].ship.api_onslot,aviationAsw:friendly[i].asw.mode==='air'}));
  if(!slots||enemy.escort.length||[...ownAir,...enemyAir].some(r=>r.status!=='known'))throw Error(`${name}: incomplete air data`);
  const prepared=prepareBattle(friendly,enemy.ships,{area,nodeId:'J',kind:node.kind,projected,includeNight,
    ownAir,enemyAir,ownFormation:area==='7-4'?'lineAbreast':'lineAhead',enemyFormation:enemy.formation[0],hitModel:'route'});
  const air=airPower(store,projected),context=carrier.createContext(store,projected);
  prepared.enemyDay={slots,ownAir:(air.min+air.max)/2};
  prepared.ownDay=projected.map((target,i)=>{
    const reading=fits[i].stype===9?spotting.read(target,store,i===0,context):
      carrier.liveReading(context,target,i===0,slot=>target.ship.api_onslot[slot]>0);
    if(!reading)return null;
    if(reading.ci.reason)throw Error(reading.ci.reason);
    const modes=state=>reading.attacks.map((mode,k)=>({...mode,chance:reading.ci.rates[state].rows[k].chance}));
    return {superiority:modes('superiority'),supremacy:modes('supremacy')};
  });
  return {name,prepared,options};
}

// 6-4 J #4: Wo Kai (1618), one fighter and three attack slots of 36.
// Vary only the surviving friendly fighters and the interception inputs.
function fleetAir(name,fighters,{roll=0,weight=40,fixed=7}={}){
  const c=scenario(name,'6-4',[{...cv,planes:[24,18,...fighters]},bb,cl,dd],{conditions:[55,49,49,49]});
  const {slots,ownAir}=c.prepared.enemyDay;
  c.prepared.fleetAirDefense={weights:[weight,weight,weight,roll?224:weight],defense:roll?38.46:0,
    states:[stateFor(ownAir,power(slots,false))],barrages:[],
    cutins:roll?[{id:1,position:3,roll,fixed,multiplier:1.7}]:[]};
  return c;
}

function smoke(c,smokeLevel){
  return {...c,name:`smoke-${smokeLevel}-${c.name}`,options:{...c.options,smokeLevel}};
}
function combinedCases(){
  const basic=cases(),raids=airCases();
  // 7-4 J #4: three surface ships and three So flagships. Clearing the
  // submarines can let the CVL switch from ASW to shelling in round two.
  const mixed=(name,light,initialHp)=>scenario(name,'7-4',[light,bb,cl,dd],
    {conditions:[55,49,49,32],engagement:1.2,...(initialHp?{initialHp}:{})});
  return [
    fleetAir('fleet-air',[36,36],{roll:.4}),
    fleetAir('fleet-air-weak',[36,36],{weight:8}),
    // Synthetic guaranteed loss (35 + 1), independent of both AA rolls.
    fleetAir('fleet-air-wipeout',[36,36],{roll:1,fixed:35}),
    fleetAir('fleet-air-disadvantage',[9,0],{weight:8}),
    fleetAir('fleet-air-loss',[1,0],{weight:8}),
    mixed('capital-mixed',cvl),
    mixed('capital-mixed-near-medium',cvl,[31,46,25,16]),
    mixed('capital-mixed-medium',cvl,[30,45,24,15]),
    mixed('capital-mixed-grounded',{...cvl,planes:[0,0,12]}),
    scenario('capital-mixed-night','7-4',[bb,cl,dd,dd],{engagement:.8,conditions:[55,49,49,32]},true),
    smoke(raids.find(c=>c.name==='air-6-5-G-cutin'),1),
    smoke(basic.find(c=>c.name==='surface-range-shuffle'),2),
    smoke(basic.find(c=>c.name==='asw-range-shuffle'),3)
  ];
}
module.exports={combinedCases,enemyReading};
