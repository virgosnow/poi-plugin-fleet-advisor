'use strict';
const {salvoCases}=require('./salvo-cases.cjs');
const {baseCases}=require('./base-cases.cjs');
const {cases,extraCases}=require('./combat-cases.cjs');
const {prepareBattle,scenarioPlan}=require('../../src/domain/combat/combat_battle');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');
const {deriveEnemyAir}=require('../../src/domain/combat/combat_air_asw');
const smoke=require('../../src/domain/combat/smoke');

// Short synthetic journeys, not assertions about map connectivity. A repeated
// encounter gets a distinct node ID so the two combat RNG streams differ.
function step(prepared,id,{fuel=1,ammo=1,target=false}={}){
  const prep={...prepared,nodeId:id};
  return {id,prep,plan:scenarioPlan(prep),target,ammo,supplyBefore:{fuel,ammo},
    fuelByShip:prep.allies.map(()=>fuel),alternatives:[]};
}
function route(name,steps,terminalExit=null){
  const path=steps.map(s=>s.id);
  if(terminalExit)path.push('N');
  return {name,context:{fleet:steps[0].prep.allies,steps,path,terminalExit,samples:256,recordNodeVictories:true}};
}

function surface(fleet,area,nodeId,formation,includeNight=false){
  const enemyAir=formation.ships.map(s=>deriveEnemyAir({const:{$equips:{}}},s,{nodeKind:'battle'}));
  return prepareBattle(fleet,formation.ships,{area,nodeId,kind:'battle',hitModel:'route',
    enemyFormation:formation.formation[0],enemyAir,includeNight});
}

function smokeAndVariants(opening){
  const fleet=opening.allies;
  const formations=formationRecords(require('../../data/sortie/encounters/1-1.json').nodes.C).formations;
  // Synthetic weights only. The sampler matches formation objects by identity.
  const rows=formations.map((formation,i)=>({formation,count:i+1}));
  const alternatives=rows.map(row=>{
    const prep=surface(fleet,'1-1','C',row.formation,true);
    return {...row,prep,plan:scenarioPlan(prep)};
  });
  const target=step(alternatives[0].prep,'C',{fuel:.8,ammo:.8,target:true});
  target.distribution={rows,total:rows.reduce((n,row)=>n+row.count,0)};
  target.alternatives=alternatives;
  // One improved generator, with the fixture flagship's actual luck. Draw
  // no smoke / single / double independently of the enemy roll at this node.
  target.smoke=smoke.profile(null,fleet.map((ship,i)=>({ship:{api_lucky:[ship.luck]},
    items:i===1?[{master:{api_name:'発煙装置改(煙幕)'},instance:{api_level:0}}]:[]})));
  return route('smoke-enemy-distribution',[step(opening,'A'),target]);
}

function edgeCases(){
  const yamato=salvoCases()[0].prepared;
  // The two DDs in lbas-single almost never survive to the second strike.
  // Use the sturdy fixture hulls without a special, retaining the entire
  // single-wave base, slot identities, AA and enemy formation at both nodes.
  const single=baseCases()[0].prepared;
  const base={...single,allies:yamato.allies.map(ship=>({...ship}))};
  const opening=cases().find(c=>c.name==='surface-range-shuffle').prepared;
  const night=extraCases().find(c=>c.name==='night-followup-1-1-c').prepared;
  const stopped={...night,allies:night.allies.map((ship,i)=>i===1?{...ship,initialHp:Math.floor(ship.hp/4)}:ship)};
  const b=formationRecords(require('../../data/sortie/encounters/1-6.json').nodes.B).formations.find(f=>f.pattern===1);
  const exit=surface(opening.allies,'1-6','B',b);
  return [
    route('yamato-salvo-ammo',[step(yamato,'C'),step(yamato,'D',{fuel:.8,ammo:.55,target:true})]),
    route('lbas-split',[step(base,'A'),step(base,'B',{fuel:.8,ammo:.8,target:true})]),
    smokeAndVariants(opening),
    route('pre-battle-stop',[step(stopped,'C',{target:true})]),
    // N is passive: only new escort damage at B permits a severe arrival.
    route('1-6-terminal-exit',[step(exit,'B',{fuel:.7,ammo:.8})],'B')
  ];
}
module.exports={edgeCases};
