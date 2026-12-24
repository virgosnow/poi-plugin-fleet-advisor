'use strict';
const {chance}=require('../../src/domain/combat/critical_reference');
const cutoff=p=>Math.ceil(p*2**32);

// A shot uses the friendly attacker's morale, or the friendly victim's for
// incoming attacks. Damage, targeting, activation and RNG are independent of it.
function writeRates(data,pos,damage,index,phase,rateAt,bonus,mode){
  const value=damage.conditions?.[index],rate=rateAt(value);
  if(!Number.isFinite(rate)||rate<0||rate>=1)return false;
  const hit=cutoff(rate),crit=cutoff(chance(phase,rate,bonus,mode));
  data[pos]=hit;data[pos+1]=crit;
  const patches=damage.morale;
  if(!patches)return true;
  let last=value,nextHit=hit,nextCrit=crit;
  for(let tier=1;tier<patches.conditions.length;tier++){
    const next=patches.conditions[tier][index];
    if(next===value)continue;
    if(next!==last){
      const other=rateAt(next);
      if(!Number.isFinite(other)||other<0||other>=1)return false;
      nextHit=cutoff(other);nextCrit=cutoff(chance(phase,other,bonus,mode));last=next;
    }
    if(hit!==nextHit)patches.change(data,tier,pos,nextHit);
    if(crit!==nextCrit)patches.change(data,tier,pos+1,nextCrit);
  }
  return true;
}

// Some phases build a local array while appending damage rows to the main
// table. Rebase only their changed words once the final address is known.
function moraleTables(conditions){
  const offsets=new Map(),tiers=conditions.map(()=>[]);
  function change(data,tier,pos,value){tiers[tier].push({data,pos,value});}
  function place(data,offset){offsets.set(data,offset);}
  function finish(first){
    // The kernel derives protection from live morale, but dense replay must
    // also reproduce the original per-actor header bits, on both sides.
    for(let tier=1;tier<tiers.length;tier++)for(let side=0;side<2;side++){
      for(let i=0;i<Math.min(first[4+side],first[4]);i++){
        if((conditions[tier][i]<=19)===(conditions[0][i]<=19))continue;
        const id=6*side+i,pos=first[1]===6?49+id*6:10+id*5;
        change(first,tier,pos,first[pos]^1);
      }
    }
    place(first,0);
    const count=tiers.length,words=new Uint32Array(count+2*tiers.reduce((n,t)=>n+t.length,0));
    let at=count;
    for(const [i,changes] of tiers.entries()){
      for(const item of changes)item.pos+=offsets.get(item.data);
      changes.sort((a,b)=>a.pos-b.pos);
      let prev=0;
      for(const {pos,value} of changes){
        if(!Number.isInteger(pos)||pos<=prev||pos>=first.length)throw Error('Invalid morale patch address');
        words[at++]=pos;words[at++]=value;prev=pos;
      }
      words[i]=at;
    }
    return words;
  }
  return {conditions,change,place,finish};
}

// Narrow journeys and standalone arrival frames retain the old dense layout.
function materialize(first,overlays){
  const tables=[first];
  for(let i=1;i<overlays[0];i++){
    const start=overlays[i-1],end=overlays[i],row=start===end?first:first.slice();
    for(let j=start;j<end;j+=2)row[overlays[j]]=overlays[j+1];
    tables.push(row);
  }
  return tables;
}
module.exports={writeRates,moraleTables,materialize};
