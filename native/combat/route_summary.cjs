'use strict';
const {ROUTE,compactWords,summarizeSeries}=require('./route_packet.cjs');
const {metricRows,finishMetrics}=require('./route_metrics.cjs');
const {MAX_WORDS}=require('./batch.cjs');
const TAG=0x46414831,GROUP=64,ENVELOPE=7;

// Only the direct final-node comparison has this layout. Keep the compact
// reader for other objectives, capturing new checkpoints and adaptive runs.
function summaryPlan(request,size){
  const {data,context,steps,target,samples,rows,owner}=request;
  if(size!==GROUP||samples<2*GROUP||samples>16384||samples%GROUP||owner||
    data[0]!==ROUTE||(request.blocks?data.length!==data[31]:data[2]!==data.length)||data[3]!==samples||data[4]!==steps.length||data[6]!==rows.length||
    data.length+ENVELOPE+rows.length>MAX_WORDS||context.terminalExit||context.objectiveEnemyIds?.length||
    context.objectiveEnemyGroups||context.reviewAsw||target!==steps.length-1||steps.slice(0,-1).some(s=>s.target))return null;
  const boss=steps[target],encounters=boss.distribution?boss.alternatives.length:0;
  if(encounters>16||boss.distribution&&!encounters)return null;
  const variants=new Uint32Array(rows.length);
  for(let i=0;i<rows.length;i++){
    const {k,p,choice}=rows[i];
    if(k!==target)continue;
    if(choice.variant>encounters||!!choice.variant!==!!encounters||
      (p.foes.length<=6)!==(boss.prep.foes.length<=6))return null;
    variants[i]=choice.variant;
  }
  const prefix=compactWords(GROUP,steps.length,data[1]>=2),stride=26+7*steps.length+6*encounters;
  return {encounters,variants,prefix,stride,output:prefix+(samples/GROUP-1)*stride};
}

function validSummaryPlan(data,plan){
  const samples=data[3],steps=data[4],prefix=compactWords(GROUP,steps,data[1]>=2);
  const {encounters,variants}=plan,stride=26+7*steps+6*encounters;
  return samples>=2*GROUP&&samples%GROUP===0&&Number.isInteger(encounters)&&encounters>=0&&encounters<=16&&
    variants instanceof Uint32Array&&variants.length===data[6]&&plan.output===prefix+(samples/GROUP-1)*stride;
}

// Header and row -> encounter labels remain request-local even when the
// underlying numeric tables were sent by an earlier, unrelated candidate.
function summaryFrame(request,plan,pool){
  const {data,samples,steps}=request,offset=ENVELOPE+(plan?.variants.length??0);
  if(!(data instanceof Uint32Array)||data[0]!==ROUTE||![1,2,3].includes(data[1])||data[2]!==data.length||
    data[3]!==samples||!samples||samples>16384||data[4]!==steps.length||!data[4]||data[4]>12||
    request.owner||data.length+offset>MAX_WORDS)return null;
  if(plan&&!validSummaryPlan(data,plan))return null;
  const packed=pool?.pack(request,offset);
  const usePool=packed&&packed.payload.length+offset<=MAX_WORDS;
  if(!usePool){pool?.clear();if(!plan)return null;}
  const wire=usePool?new Uint32Array(packed.payload.buffer):new Uint32Array(offset+data.length);
  wire.set([TAG,1,wire.length,samples,(plan?1:0)|(usePool?2:0),plan?.encounters??0,offset-ENVELOPE]);
  if(plan)wire.set(plan.variants,ENVELOPE);
  if(!usePool)wire.set(data,offset);
  return {data:wire,output:plan?.output??compactWords(samples,steps.length,data[1]>=2),
    reused:usePool?packed.reused:0,pooled:!!usePool};
}

function check(ok){if(!ok)throw Error('Invalid native journey summary');}
function summarizeNative(request,words,plan){
  check(words instanceof Uint32Array&&words.length===plan.output);
  const {data,steps,context,start,opening,samples}=request,skip=opening?.skip??0;
  const {probe,metrics}=summarizeSeries({...request,samples:GROUP},words.subarray(0,plan.prefix),GROUP);
  const view=new DataView(words.buffer,words.byteOffset,words.byteLength);
  let at=plan.prefix;
  function number(max){
    const n=view.getFloat64(at*4,true);at+=2;
    check(Number.isFinite(n)&&n>=0&&n<=max);return n;
  }
  for(let base=GROUP;base<samples;base+=GROUP){
    const shared=opening?.groups[base/GROUP],rows=metricRows(context,GROUP,shared);
    const {target,totals,nodes,enrouteSevere}=rows;
    check(words[at++]===base&&words[at++]===GROUP);
    const visits=words[at++];check(visits<=GROUP);
    totals.completed=target.visits=visits;totals.stoppedBeforeTarget=GROUP-visits;
    let hitShips=0;
    for(let i=0;i<6;i++){
      const n=words[at++];check(n<=totals.stoppedBeforeTarget&&(!n||i<enrouteSevere.length));
      if(i<enrouteSevere.length){enrouteSevere[i].count+=n;check(enrouteSevere[i].count<=totals.stoppedBeforeTarget);}
      hitShips+=n;
    }
    target.sVictories=words[at++];const a=words[at++];
    if('aOrBetter' in target){check(a>=target.sVictories&&a<=visits);target.aOrBetter=a;}else check(!a);
    target.flagshipSunk=words[at++];target.severe=words[at++];
    check(target.severe<=visits&&target.flagshipSunk<=visits&&target.sVictories<=target.flagshipSunk);
    // Bind each reduced group to its wave member, including identical draws.
    let checksum=request.owner??0;
    for(let i=base*steps.length;i<(base+GROUP)*steps.length;i++)checksum=(checksum+Math.imul(data[start+4*i],2*i+1))>>>0;
    check(words[at++]===checksum);
    const flag=number(visits?1:0),loss=number(visits?1:0);
    target.flagshipDamage=visits?flag:null;target.fleetDamage=visits?loss:null;
    const progress=number(visits),squares=number(visits),even=number(32),odd=number(32);
    check(Math.abs(even+odd-progress)<1e-10&&squares<=progress+1e-10&&progress*progress<=visits*squares+1e-9);
    let expected=GROUP;
    if(opening)for(let i=base;i<base+GROUP;i++)if(opening.states[13*i]===3)expected--;
    const entrants=expected;
    for(let k=0;k<steps.length;k++){
      const node=nodes[k+skip];
      node.visits=words[at++];node.severe=words[at++];const victories=words[at++];
      check(node.visits===expected&&node.severe<=expected&&victories<=expected);
      if('sVictories' in node)node.sVictories=victories;else check(!victories);
      const own=number(expected?1:0),foe=number(expected?1:0);
      node.ownHpLoss=expected?own:null;
      node.enemyHpLoss=expected&&node.kind!=='aerialRaid'?foe:null;
      expected-=node.severe;
    }
    const last=nodes.at(-1);
    const preStop=context.fleet.some(s=>s.initialHp*4<=s.hp);
    check((preStop?!visits&&nodes[0].severe===GROUP:last.visits===visits&&last.severe===target.severe)&&
      (last.kind==='aerialRaid'||last.sVictories===target.sVictories)&&
      hitShips>=entrants-visits&&hitShips<=(entrants-visits)*context.fleet.length);
    let seen=0,clears=0,rankA=0,sunk=0;
    for(const e of target.encounters??[]){
      e.visits=words[at++];e.sVictories=words[at++];e.aOrBetter=words[at++];e.flagshipSunk=words[at++];
      e.residualSubmarine=words[at++];e.threeOrMoreSevere=words[at++];
      check(e.visits<=visits&&e.sVictories<=e.flagshipSunk&&e.flagshipSunk<=e.visits&&e.aOrBetter<=e.visits&&
        e.residualSubmarine+e.sVictories<=e.visits&&e.threeOrMoreSevere<=Math.min(e.visits,target.severe));
      seen+=e.visits;clears+=e.sVictories;rankA+=e.aOrBetter;sunk+=e.flagshipSunk;
    }
    if(plan.encounters)check(seen===visits&&clears===target.sVictories&&rankA===a&&sunk===target.flagshipSunk);
    metrics.push(finishMetrics(rows,shared,progress,squares,[{progress:even,count:32},{progress:odd,count:32}]));
  }
  check(at===words.length);
  return {probe,metrics};
}
module.exports={TAG,summaryPlan,summaryFrame,summarizeNative,validSummaryPlan};
