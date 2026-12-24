'use strict';
const assert=require('node:assert/strict');
const {fromRatio}=require('../../src/domain/combat/combat_balance');

const requiredForA=[null,1,1,2,2,3,4];
const progressBalance=p=>fromRatio((p+.05)/(1-p+.05));

function targetCounters(step,objectiveEnemyIds,objectiveEnemyGroups){
  if(!step)return null;
  const {id,prep,distribution,alternatives}=step;
  const target={id,visits:0,sVictories:0,flagshipSunk:0,severe:0,flagshipDamage:0,fleetDamage:0,
    includeNight:prep.includeNight||prep.kind==='nightBattle'};
  if(requiredForA[prep.foes.length])target.aOrBetter=0;
  if(distribution)target.encounters=alternatives.map(({prep,count})=>({
    enemyIds:prep.foes.map(foe=>foe.id),enemyFormation:prep.enemyFormation,share:count/distribution.total,
    visits:0,sVictories:0,aOrBetter:0,flagshipSunk:0,residualSubmarine:0,threeOrMoreSevere:0
  }));
  if(Array.isArray(objectiveEnemyIds)&&objectiveEnemyIds.length)target.objective={seen:0,sunk:0,allSunk:0};
  if(objectiveEnemyGroups)target.objectiveGroups=Object.fromEntries(
    Object.keys(objectiveEnemyGroups).map(key=>[key,{seen:0,sunk:0}]));
  return target;
}

function recordObjective(counts,ids,foes,enemyHp){
  let seen=0,sunk=0;
  foes.forEach((foe,i)=>{
    if(ids.includes(foe.id)){seen++;if(enemyHp[i]===0)sunk++;}
  });
  counts.seen+=seen;counts.sunk+=sunk;
  if(seen&&seen===sunk&&'allSunk' in counts)counts.allSunk++;
}

function recordTarget(context,target,foes,{variant,result},alive,cleared){
  const {enemyHp,enemyLost,ownHp,severe}=result;
  const flagship=1-enemyHp[0]/foes[0].hp;
  const needed=requiredForA[foes.length];
  const aOrBetter=needed&&alive&&enemyHp.filter(hp=>hp===0).length>=needed;
  target.visits++;target.sVictories+=Number(cleared);
  if(aOrBetter)target.aOrBetter++;
  target.flagshipSunk+=Number(enemyHp[0]===0);
  target.severe+=Number(severe);
  target.flagshipDamage+=flagship;target.fleetDamage+=enemyLost;
  const encounter=variant&&target.encounters?.[variant-1];
  if(encounter){
    encounter.visits++;encounter.sVictories+=Number(cleared);
    if(aOrBetter)encounter.aOrBetter++;
    encounter.flagshipSunk+=Number(enemyHp[0]===0);
    if(foes.some((foe,i)=>foe.submarine&&enemyHp[i]>0))encounter.residualSubmarine++;
    if(severe&&ownHp.filter((hp,i)=>hp<=context.fleet[i].hp*.25).length>=3)encounter.threeOrMoreSevere++;
  }
  if(target.objective)recordObjective(target.objective,context.objectiveEnemyIds,foes,enemyHp);
  if(target.objectiveGroups)for(const [key,counts] of Object.entries(target.objectiveGroups))
    recordObjective(counts,context.objectiveEnemyGroups[key],foes,enemyHp);
  return alive?Math.max(0,Math.min(1,.7*flagship+.3*enemyLost)):0;
}

// Both decoders use the planner's own node metadata and encounter ordering.
function metricRows(context,samples,opening){
  const {fleet,steps,path,terminalExit,objectiveEnemyIds,objectiveEnemyGroups}=context;
  if(!samples)throw Error('No route samples');
  const targetStep=steps.find(step=>step.target&&step.id===path.at(-1));
  const target=targetCounters(targetStep,objectiveEnemyIds,objectiveEnemyGroups);
  const totals={samples,completed:0,stoppedBeforeTarget:0};
  if(terminalExit&&steps.at(-1).id===terminalExit)Object.assign(totals,{terminalExit,escortArrivals:0});
  const enrouteSevere=fleet.map(ship=>({shipId:ship.id,count:0}));
  const nodes=steps.map(({id,prep,smoke,supplyBefore,target})=>({
    id,kind:prep.kind,...(prep.allies.length>=4?{ownFormation:prep.ownFormation,...(smoke?{smoke}:{})}:{}),
    ...(prep.formationCompared?{formation:prep.ownFormation}:{}),supplyBefore:{...supplyBefore},
    visits:0,severe:0,...(prep.kind!=='aerialRaid'?{sVictories:0}:{}),
    ...(context.reviewAsw&&prep.kind==='asw'&&!target?{zeroSunk:0}:{}),ownHpLoss:0,enemyHpLoss:0
  }));
  if(opening)for(const [i,row] of enrouteSevere.entries())row.count=opening.severe[i];
  return {targetStep,target,totals,enrouteSevere,nodes};
}
function finishMetrics({target,totals,enrouteSevere,nodes},opening,objectiveProgress,squaredProgress,batches){
  // Never convert already-normalized per-seed opening losses back to sums.
  if(opening)for(let i=0;i<opening.skip;i++)nodes[i]={...nodes[i],...opening.nodes[i]};
  const balance=progressBalance(objectiveProgress/totals.samples);
  const uncertain=batches.some(({progress,count})=>count&&progressBalance(progress/count).rank!==balance.rank);
  return {journeys:totals,nodes,target,enrouteSevere,balance,objectiveProgress,squaredProgress,batches,uncertain};
}

// Fixed path, recordNodeVictories enabled. Keep the original sample order for
// both floating point sums and the even/odd split used by simulatePrepared.
function routeMetrics(context,journeys,opening){
  const {fleet,steps,terminalExit}=context,skip=opening?.skip??0;
  const rows=metricRows(context,journeys.length,opening),{targetStep,target,totals,enrouteSevere,nodes}=rows;
  const batches=[{progress:0,count:0},{progress:0,count:0}];
  let objectiveProgress=0,squaredProgress=0;
  for(const [sample,journey] of journeys.entries()){
    let reachedTarget=false,stopped=skip>0&&!journey.steps.length,targetProgress=0;
    for(const [k,entry] of journey.steps.entries()){
      const index=k+skip,step=steps[index],node=nodes[index];
      const {id,variant,initialHp,result}=entry;
      const active=variant===0?step:step?.alternatives[variant-1];
      if(stopped||!active||step.id!==id||result.status!=='estimated')
        throw Error(`Invalid route sample ${sample} at step ${index} (${id})`);
      const {ownHp,enemyHp,severe}=result;
      // JS node visits include pre-battle stops. Target visits and victory
      // counters require a fought battle; a post-target taiha still arrives.
      node.visits++;node.severe+=Number(severe);
      node.ownHpLoss+=fleet.reduce((sum,ship,i)=>sum+Math.max(0,(initialHp[i]-ownHp[i])/ship.hp),0)/fleet.length;
      node.enemyHpLoss+=result.enemyLost;
      const foughtTarget=step===targetStep&&!result.stopped;
      if(!result.stopped&&(foughtTarget||node.kind!=='aerialRaid')){
        const {foes}=active.prep;
        if(!Array.isArray(enemyHp)||enemyHp.length!==foes.length||enemyHp.some(hp=>!Number.isFinite(hp)||hp<0))
          throw Error(`Invalid enemy HP in sample ${sample} at ${id}`);
        const alive=ownHp.every(hp=>hp>0),cleared=alive&&enemyHp.every(hp=>hp===0);
        if(cleared&&node.kind!=='aerialRaid')node.sVictories++;
        if(node.zeroSunk!=null&&!enemyHp.includes(0))node.zeroSunk++;
        if(foughtTarget){
          reachedTarget=true;
          targetProgress=recordTarget(context,target,foes,entry,alive,cleared);
        }
      }
      if(severe){
        if(!foughtTarget)fleet.forEach((ship,i)=>{if(ownHp[i]<=ship.hp*.25)enrouteSevere[i].count++;});
        // A newly damaged escort on the verified final leg still counts as
        // en-route damage, but does not prevent reaching a passive destination.
        const escortOnly=id===terminalExit&&step===steps.at(-1)&&!result.stopped&&
          ownHp[0]>fleet[0].hp*.25&&ownHp.every(hp=>hp>0)&&ownHp.some((hp,i)=>hp<=fleet[i].hp*.25);
        if(escortOnly)totals.escortArrivals++;
        stopped=!escortOnly;
      }
    }
    const completed=reachedTarget||!stopped;
    if((!stopped&&journey.steps.length+skip!==steps.length)||journey.reachedTarget!==reachedTarget||
      journey.completed!==completed||journey.stoppedBeforeTarget!==!completed)
      throw Error(`Inconsistent route completion in sample ${sample}`);
    totals.completed+=Number(completed);totals.stoppedBeforeTarget+=Number(!completed);
    const progress=completed?(target?targetProgress:1):0;
    objectiveProgress+=progress;squaredProgress+=progress*progress;
    const batch=batches[sample%2];batch.progress+=progress;batch.count++;
  }
  for(const node of nodes){
    node.ownHpLoss=node.visits?node.ownHpLoss/node.visits:null;
    node.enemyHpLoss=node.visits&&node.kind!=='aerialRaid'?node.enemyHpLoss/node.visits:null;
  }
  if(target){
    target.flagshipDamage=target.visits?target.flagshipDamage/target.visits:null;
    target.fleetDamage=target.visits?target.fleetDamage/target.visits:null;
  }
  return finishMetrics(rows,opening,objectiveProgress,squaredProgress,batches);
}

function assertRouteMetrics(metrics,jsResult){
  assert.equal(jsResult.status,'estimated');
  assert.equal(metrics.journeys.samples,jsResult.samples);
  const {journeys,nodes,target,enrouteSevere,balance,uncertain}=metrics;
  const d=jsResult.diagnostics;
  // Raw progress sums are checkpoint data, not public evaluateRoute fields.
  assert.deepStrictEqual({journeys,nodes,target,enrouteSevere,balance,uncertain},{
    journeys:d.journeys,nodes:d.nodes,target:d.target,enrouteSevere:d.enrouteSevere,
    balance:jsResult.balance,uncertain:jsResult.uncertain
  });
}
module.exports={routeMetrics,assertRouteMetrics,metricRows,finishMetrics};
