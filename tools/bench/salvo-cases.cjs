'use strict';
const fixture=require('../../tests/helpers/workbench_fixture');
const {deriveFleetSpecial,prepareBattle}=require('../../src/domain/combat/combat_battle');
const {projectedHull}=require('../../src/domain/combat/combat_projection');
const {formationRecords}=require('../../src/domain/combat/combat_encounters');

// Adapt specialFleet in combat_battle.test.js. Give the flagship sole longest
// range so its salvo (or ordinary shot) starts each shelling round in the trace.
function specialFleet(names,ranges=[4,3,3,3,3,3]){
  const store=fixture();
  const entries=Array.from({length:6},(_,i)=>{
    const id=i+1;
    Object.assign(store.const.$ships[id],{api_name:names[i]||`测试舰${id}`,api_stype:9,
      api_houg:[100,100],api_raig:[0,0],api_ctype:0,api_aftershipid:'0',api_leng:ranges[i]});
    Object.assign(store.info.ships[id],{api_nowhp:100,api_maxhp:100,api_karyoku:[100,100],api_raisou:[0,0],
      api_kyouka:[0,0,0,0,0],api_lucky:[40,99],api_lv:99,api_soukou:[92,92],api_kaihi:[65,65]});
    return {id,slots:[-1,-1],ex:0};
  });
  return {fleet:entries.map(entry=>projectedHull(store,entry)),special:deriveFleetSpecial(store,entries)};
}

function salvoCases(){
  const node=require('../../data/sortie/encounters/7-5.json').nodes.C;
  const enemy=formationRecords(node).formations.find(row=>row.pattern===3);
  const triple=['大和改二','武蔵改二','長門改二'];
  function scenario(name,names,{ranges,includeNight=false,...options}={}){
    const {fleet,special}=specialFleet(names,ranges);
    const prepared=prepareBattle(fleet,enemy.ships,{area:'7-5',nodeId:'C',kind:node.kind,hitModel:'route',
      special,ownFormation:special.formation,enemyFormation:enemy.formation[0],includeNight});
    return {name,prepared,options:{conditions:[55,49,49,32,28,18],...options}};
  }
  return [
    scenario('yamato-day',triple),
    scenario('yamato-pair',triple.slice(0,2),{engagement:1.2}),
    scenario('nelson-touch',['Nelson改'],{engagement:.8}),
    scenario('yamato-hp-threshold',triple,{initialHp:[100,50,100,100,100,100]}),
    scenario('yamato-hp-above',triple,{initialHp:[100,51,100,100,100,100]}),
    scenario('yamato-already-used',triple,{specialUsed:true}),
    // Range groups change the shuffle draws: random(1) misses the first
    // activation roll, then opens secondShell with attackers 0,1,2.
    scenario('yamato-second-retry',triple,{engagement:.6,ranges:[4,3,3,2,2,1]}),
    scenario('yamato-followup-night',triple,{engagement:.6,ammo:.6,includeNight:true}),
    scenario('nagato-day',['長門改二','陸奥改二'],{engagement:.8})
  ];
}

module.exports={salvoCases};
