'use strict';
const {isDeepStrictEqual}=require('node:util');
const WIDTH=13,RETIRED=3;

// One immutable report, one physical group of 64-sample seeds. The JS route
// planner assigns step.shared only after comparing the entire opening chain,
// and stops before any land-base wave (including alternative encounters).
function openingGroup(seeds){
  const prefix=new Map(),draws=seeds.slice();
  const saved=new WeakMap();
  function match(context,seeds,size){
    const {steps,terminalExit}=context;
    if(size!==64||seeds.length>32||!isDeepStrictEqual(draws,seeds)||terminalExit||
      !steps.at(-1)?.target||steps.length>12||context.branchUncertain)return null;
    let depth=0,opening=null;
    for(const step of steps){
      if(step.target||!step.shared||step.prep.landBase||step.alternatives.some(a=>a.prep.landBase))break;
      const point=saved.get(step.shared);
      if(point&&point.skip===depth+1&&point.parent===opening)opening=point;
      depth++;
    }
    return depth?{depth,opening}:null;
  }
  function capture(request,size,depth){
    const {context,steps,opening,samples,boundaries}=request,skip=opening?.skip??0;
    if(depth<=skip)return null;
    const checkpoints=Array.from({length:depth-skip},(_,k)=>{
      const states=new Uint32Array(samples*WIDTH);
      // Later slots default to retired: an earlier retreat leaves no data.
      for(let i=0;i<samples;i++)states[i*WIDTH]=RETIRED;
      return {token:steps[k].shared,skip:skip+k+1,states,...boundaries[k],
        groups:draws.map((_,i)=>({skip:skip+k+1,severe:opening?.groups[i].severe.slice()??context.fleet.map(()=>0)}))};
    });
    function record(sample,k,hp,conditions,special,severe){
      if(k>=checkpoints.length)return;
      const {states}=checkpoints[k],at=sample*WIDTH;
      if(severe){
        const group=Math.floor(sample/size);
        for(let i=0;i<hp.length;i++)if(hp[i]*4<=context.fleet[i].hp)
          for(let j=k;j<checkpoints.length;j++)checkpoints[j].groups[group].severe[i]++;
        return;
      }
      states[at]=special;states.set(hp,at+1);states.set(conditions,at+7);
    }
    // Publish only after both the independent replay and all public outcome
    // checks succeed. Keep node statistics, never later dispatch outcomes.
    function commit({metrics,probe}){
      const nodes=metrics.map(m=>m.nodes.slice(0,depth).map(({visits,severe,ownHpLoss,enemyHpLoss,sVictories,zeroSunk})=>
        ({visits,severe,ownHpLoss,enemyHpLoss,...(sVictories!=null?{sVictories}:{}),...(zeroSunk!=null?{zeroSunk}:{})})));
      const history=probe.map(j=>({steps:j.steps.slice(0,depth)}));
      let parent=opening??null;
      for(const point of checkpoints){
        point.parent=parent;point.probe=history;
        for(const [i,group] of point.groups.entries())group.nodes=nodes[i];
        saved.set(point.token,point);parent=point;
      }
    }
    return {record,commit};
  }
  return {prefix,match,capture};
}
module.exports={openingGroup};
