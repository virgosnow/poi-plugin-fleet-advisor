'use strict';
const {compile,decode,baseKeys,baseCounts,strideFor}=require('./packet.cjs');
const {MAX_WORDS}=require('./batch.cjs');
const {scouts}=require('./base.cjs');
const TAG=0x46415731,HEADER=7,STRIDE=29;
const band=(v,combined)=>v<29?0:v<33?1:combined&&v>=50?v<53?3:4:v<53?2:3;

// Only power depends on the arrival complement. Keep the full power/AA
// curves for targeting and use the JS reference's midpoint proficiency and
// recon multiplier before comparing integer powers on the device.
function departure(wave,counts){
  let sum=0;
  for(const s of wave.slots){
    const n=counts[`${wave.rid}:${s.slotId}:${s.itemId}`]??s.count;
    if(n>0&&(scouts.has(s.type)||[6,7,8,11,45,56,47,48,53].includes(s.type)))
      sum+=Math.floor(s.aa*Math.sqrt(n)+(s.proficiency[0]+s.proficiency[1])/2);
  }
  return Math.floor(sum*wave.reconMultiplier);
}
function arrivalPacket(p,options,rows,compiler){
  if(!rows.length||rows.length>16384)return null;
  const levels=p.combined?[20,29,33,50,53]:[20,29,33,53],waves=[],keys=p.landBase?baseKeys(p):[];
  const capacities=new Map();
  if(p.landBase){
    for(const wave of p.landBase.waves){
      if(waves.at(-1)?.rid!==wave.rid)waves.push(wave);
      for(const s of wave.slots)capacities.set(`${wave.rid}:${s.slotId}:${s.itemId}`,s.count);
    }
    if(waves.length>3||keys.length>12)return null;
  }
  const n=p.allies.length,seen=Array.from({length:n},()=>new Set());
  for(const {state} of rows){
    if(state.hp.length!==n||state.conditions.length!==n)return null;
    for(let i=0;i<n;i++){
      const c=state.conditions[i],hp=state.hp[i];
      if(!Number.isInteger(c)||c<0||c>100||!Number.isInteger(hp)||hp<0||hp>p.allies[i].hp)return null;
      seen[i].add(band(c,p.combined));
    }
  }
  const tiers=levels.map((_,tier)=>seen.map(set=>levels[set.has(tier)?tier:set.values().next().value]));
  const opts={...options,initialHp:p.allies.map(s=>s.hp),specialUsed:false};
  const fits=t=>t&&t.length*levels.length+HEADER+rows.length*STRIDE<=MAX_WORDS;
  let tables;
  if(compiler?.compileMorale){
    const result=compiler.compileMorale(p,opts,tiers);
    if(!fits(result?.first))return null;
    tables=require('./morale_tables.cjs').materialize(result.first,result.overlays);
  }else{
    const compiled=new Map();tables=[];
    for(const conditions of tiers){
      const key=conditions.join(':');
      if(!compiled.has(key)){
        const input={...opts,conditions};
        const t=compiler?compiler.compile(p,input):compile(p,input);
        if(!fits(t)||tables.length&&t.length!==tables[0].length)return null;
        compiled.set(key,t);
      }
      tables.push(compiled.get(key));
    }
  }
  for(const t of tables){t[2]=t.length+1;t[3]=1;}
  const width=tables[0].length,start=HEADER+width*levels.length;
  const data=new Uint32Array(start+rows.length*STRIDE);
  data.set([TAG,1,data.length,rows.length,width,levels.length,start]);
  for(const [i,table] of tables.entries())data.set(table,HEADER+i*width);
  for(const [i,{state,choice}] of rows.entries()){
    const pos=start+i*STRIDE;
    data[pos]=choice.seed;data[pos+1]=Number(state.used);
    data.set(state.hp,pos+2);data.set(state.conditions,pos+8);
    for(const [j,key] of keys.entries()){
      const count=state.counts[key]??capacities.get(key);
      if(!Number.isInteger(count)||count<0||count>capacities.get(key))return null;
      data[pos+14+j]=count;
    }
    for(const [j,wave] of waves.entries()){
      const power=departure(wave,state.counts);
      if(!Number.isInteger(power)||power<0||power>65535)return null;
      data[pos+26+j]=power;
    }
  }
  return {data,keys};
}
async function runArrivals(runner,p,options,rows,compiler,signal){
  const request=arrivalPacket(p,options,rows,compiler);
  if(!request)return null;
  const {data,keys}=request,words=await runner.runArrivals(data,{signal});
  const stride=strideFor(p);
  if(words.length!==rows.length*stride)return null;
  return rows.map(({state},i)=>{
    const result=decode(p,{conditions:state.conditions,specialUsed:state.used},words,i);
    if(state.used&&(words[i*stride+31]&4))throw Error('Repeated route salvo');
    if(!!result.stopped!==state.hp.some((v,j)=>v*4<=p.allies[j].hp)||
      result.severe!==result.ownHp.some((v,j)=>v*4<=p.allies[j].hp))throw Error('Invalid arrival damage state');
    const counts={...state.counts};
    if(keys.length&&!result.stopped){
      const after=baseCounts(p,words,i,keys);
      for(const [j,key] of keys.entries())if(Object.hasOwn(after,key)){
        if(after[key]>data[data[6]+i*STRIDE+14+j])throw Error('Increased route slot count');
        counts[key]=after[key];
      }
    }
    return {result,baseCounts:counts};
  });
}
module.exports={TAG,HEADER,STRIDE,arrivalPacket,runArrivals};
