'use strict';
const battle=require('../../src/domain/combat/combat_battle');
const observedFormations=require('../../src/domain/combat/encounter_distribution');
const smoke=require('../../src/domain/combat/smoke');
const {advanceMorale}=require('../../src/domain/combat/route_morale');

function nodeScenarioSeed(seed,sample,id){
  let hash=(0x4b414e43+sample*7919+(Number(seed)||0))>>>0;
  for(const char of String(id))hash=Math.imul(hash^char.charCodeAt(0),16777619)>>>0;
  return hash;
}

function selectStep(step,seed,sample){
  const stream=suffix=>battle.random(nodeScenarioSeed(seed,sample,step.id+suffix));
  const selected=step.distribution?observedFormations.choose(step.distribution,stream(':enemy')):null;
  const variant=selected?step.alternatives.findIndex(row=>row.formation===selected)+1:0;
  const active=variant?step.alternatives[variant-1]:step;
  return {variant,engagement:active.engagement?.(seed,sample)??1,
    smokeLevel:step.smoke?smoke.roll(step.smoke,stream(':smoke')):0,
    seed:nodeScenarioSeed(seed,sample,step.id)};
}

// Replay from the JS preparation alone, never from cached prefix results,
// checkpoints or native tables. Only the state within one journey carries over.
function routeReference(context,seed,samples=context.samples){
  const {fleet,steps,path,terminalExit}=context;
  const target=steps.find(step=>step.target&&step.id===path.at(-1)),last=steps.at(-1);
  const journeys=[];
  for(let sample=0;sample<samples;sample++){
    const history=[],landBaseState={counts:{}};
    let hp=fleet.map(ship=>ship.initialHp),conditions=fleet.map(ship=>ship.condition);
    let specialUsed=false,specialAmmoCost=null,reachedTarget=false,stopped=false;
    for(const step of steps){
      const choice=selectStep(step,seed,sample);
      const active=choice.variant?step.alternatives[choice.variant-1]:step;
      const initialHp=hp;
      const ammoByShip=specialAmmoCost?.map(cost=>Math.min(1,Math.max(0,step.ammo-cost)*2));
      const result=battle.runScenario(active.prep,battle.random(choice.seed),{
        plan:active.plan,engagement:choice.engagement,smokeLevel:choice.smokeLevel,
        initialHp,conditions,ammo:Math.min(1,step.ammo*2),ammoByShip,
        fuel:step.supplyBefore.fuel,fuelByShip:step.fuelByShip,specialUsed,landBaseState
      });
      if(result.status!=='estimated')throw Error(`JS route sample ${sample} node ${step.id}: ${result.status}`);
      history.push({id:step.id,...choice,initialHp,conditions,ammoByShip:ammoByShip??null,result,
        baseCounts:{...landBaseState.counts}});
      hp=result.ownHp;
      specialUsed=result.specialUsed;
      if(result.specialAmmoCost)specialAmmoCost=result.specialAmmoCost;
      if(step===target&&!result.stopped)reachedTarget=true;
      if(result.severe){
        // On 1-6 the fixed final leg permits newly damaged escorts to arrive.
        const escortOnly=step.id===terminalExit&&step===last&&!result.stopped&&
          hp[0]>fleet[0].hp*.25&&hp.every(value=>value>0)&&hp.some((value,i)=>value<=fleet[i].hp*.25);
        stopped=!escortOnly;
        break;
      }
      if(step!==last&&!result.stopped)conditions=advanceMorale(conditions,active.prep,initialHp,result);
    }
    const completed=reachedTarget||!stopped;
    journeys.push({steps:history,completed,stoppedBeforeTarget:!completed,reachedTarget});
  }
  return journeys;
}
module.exports={routeReference,nodeScenarioSeed,selectStep};
