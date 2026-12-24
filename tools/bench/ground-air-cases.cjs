'use strict';
const {capital,destroyers}=require('./ground-cases.cjs');
const {enemyReading}=require('./combined-cases.cjs');
const {airPower,projectShip}=require('../../src/domain/fleet/fleet_metrics');
const {projectedHull}=require('../../src/domain/combat/combat_projection');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {formationSlots,power}=require('../../src/domain/combat/enemy_land_air');
const {deriveFriendlyAir,deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');
const {deriveOwnNight,prepareBattle}=require('../../src/domain/combat/combat_battle');
const {buildGroundAttack}=require('../../src/domain/combat/combat_ground');
const contact=require('../../src/domain/combat/practice_night_contact');
const defense=require('../../src/domain/combat/fleet_air_defense');
const carrier=require('../../src/domain/combat/carrier_cutin');
const spotting=require('../../src/domain/combat/day_spotting');

// Complete enemy formations. The carriers have different dive bombers, so
// only one can shell installations; neither has night aircraft in these fits.
function groundAirCase(area,nodeId,pattern,{ddOnly=false,nightAir=false,knownEligibility=false}={}){
  const node=require(`../../data/sortie/encounters/${area}.json`).nodes[nodeId];
  const enemy=formationRecords(node).formations.find(row=>row.pattern===pattern);
  const store={info:{ships:{},equips:{}},const:{$ships:{},$equips:{}}};
  const dd=destroyers(store,ddOnly?6:3),entries=ddOnly?dd:[capital(store,4,[7,7,25,35]),
    capital(store,5,[233,17,20,20]),capital(store,6,[24,17,20,20]),...dd];
  for(const e of entries){
    store.info.ships[e.id].api_sakuteki??=[40,50];
    store.const.$ships[e.id].api_tyku=[60,90];
  }
  for(const e of Object.values(store.const.$equips))e.api_tyku??=0;
  if(!ddOnly){
    const gear=store.const.$equips;
    gear[25].api_type[3]=50;gear[25].api_houm=2;
    gear[20].api_tyku=11;
    if(nightAir){
      store.const.$ships[6].api_name='赤城改二戊';
      gear[20].api_type[3]=45;gear[17].api_type[3]=46;
    }
  }
  const projected=entries.map(e=>projectShip(store,e.id,e)),friendly=entries.map(e=>projectedHull(store,e));
  const ownAir=entries.map((e,i)=>deriveFriendlyAir(store,e,{nodeKind:node.kind,slotRemaining:projected[i].ship.api_onslot}));
  const ownNight=entries.map((e,i)=>deriveOwnNight(store,e,{flagship:i===0,slotRemaining:projected[i].ship.api_onslot}));
  const ground=entries.map((e,i)=>enemy.ships.map(foe=>{
    if(foe.kind!=='installation')return null;
    const reading=buildGroundAttack(store,e,foe,{slotRemaining:projected[i].ship.api_onslot,nightCarrier:ownNight[i]});
    // The production badge leaves this case unknown. Only the explicit
    // synthetic targeting case supplies a surface-only night flight rule.
    if(knownEligibility&&nightAir&&e.id===6)reading.night.eligible=false;
    return reading;
  }));
  const enemyAir=enemy.ships.map(s=>s.aircraft?.max===0?deriveEnemyAir(store,s,{nodeKind:node.kind}):enemyReading(s));
  const slots=formationSlots({enemyShips:enemy.ships});
  const prepared=prepareBattle(friendly,enemy.ships,{area,nodeId,kind:node.kind,projected,ground,ownAir,enemyAir,
    ownNight,hitModel:'route',includeNight:!ddOnly,ownFormation:'lineAhead',enemyFormation:enemy.formation[0]});
  const before=airPower(store,projected),enemyPower=power(slots,false);
  prepared.enemyDay={slots,ownAir:(before.min+before.max)/2};
  const step={before,required:{supremacy:enemyPower*3,superiority:Math.ceil(enemyPower*1.5)}};
  prepared.fleetAirDefense=defense.prepare(store,projected,prepared.ownFormation,[step]);
  // Synthetic interception recipes make both AA success and failure observable.
  prepared.fleetAirDefense.cutins.push({id:1,position:4,roll:.42,fixed:7,multiplier:1.7});
  if(!ddOnly){
    const ctx=carrier.createContext(store,projected);
    prepared.ownDay=projected.map((target,i)=>{
      const r=i===0?spotting.read(target,store,true,ctx):carrier.liveReading(ctx,target,false,k=>target.ship.api_onslot[k]>0);
      if(!r)return null;
      if(r.ci.reason)throw Error(r.ci.reason);
      const modes=state=>r.attacks.map((m,k)=>({...m,chance:r.ci.rates[state].rows[k].chance}));
      return {supremacy:modes('supremacy'),superiority:modes('superiority')};
    });
    prepared.practiceNightContact={states:prepared.fleetAirDefense.states,own:contact.friendly(store,{ships:entries})};
  }
  const name=`ground-air-${area}-${nodeId}-${pattern}`+(ddOnly?'-dd':nightAir?'-night-air':'');
  return {name,prepared,options:{conditions:[55,48,49,25,60,18],ammoByShip:[.8,1,.6,1,.8,.8],fuelByShip:[1,.7,.9,.5,1,.8]}};
}
function groundAirCases(){
  return [groundAirCase('4-3','N',6),groundAirCase('4-5','T',6),groundAirCase('6-4','N',3),groundAirCase('7-5','Q',6),
    groundAirCase('6-4','N',1,{ddOnly:true}),groundAirCase('4-3','N',6,{nightAir:true,knownEligibility:true})];
}
module.exports={groundAirCase,groundAirCases};
