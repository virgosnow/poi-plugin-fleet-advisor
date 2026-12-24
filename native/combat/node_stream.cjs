'use strict';
const {MAX_WORDS}=require('./batch.cjs');
const {MAX_OUTPUT,MAX_EXPANDED}=require('./route_batch.cjs');
const {compactWords}=require('./route_packet.cjs');
const {validSummaryPlan}=require('./route_summary.cjs');
const TAG=0x46414932,COUNT=512,STATS=8;
const sessions=new WeakMap();

// Skip native output reservations and unused action slots before crossing a
// worker boundary. Each control word describes up to 32 following literals.
function literals(first){
  const size=first.length,groups=Math.ceil(size/32),packed=new Uint32Array(size);
  let at=0;
  for(let i=0;i<groups;i++){
    if(at+1>=size)return first;
    const pos=at++,end=Math.min(size,i*32+32);let mask=0;
    for(let k=i*32;k<end;k++)if(first[k]){
      if(at+1>=size)return first;
      mask|=1<<(k&31);packed[at++]=first[k];
    }
    packed[pos]=mask;
  }
  return packed.slice(0,at);
}

// The table compiler owns immutable definitions, keyed by the complete
// preparation, options and morale vectors. Never use an ID supplied by a
// player, or a shortened fingerprint, as proof of a cache hit.
function session(){
  const known=new WeakMap(),ring=[];
  let last=0,generation=0,retained=0;
  function pack(entries,limit=MAX_WORDS){
    if(!entries.length||entries.length>64||generation===0xffffffff||!Number.isInteger(limit)||limit>MAX_WORDS||limit<7)return null;
    const samples=entries[0].data[3],members=[],parts=[];
    let length=7,expanded=0,output=0,device=0,refs=0,loads=0,reusedWords=0;
    // Budget a whole member before publishing any of its new identities.
    for(const entry of entries){
      const {data,blocks,plan,literal}=entry;
      if(!(data instanceof Uint32Array)||data[3]!==samples||data[31]!==data.length||blocks.length!==data[6]||
        !Number.isSafeInteger(literal)||literal<=0||plan&&!validSummaryPlan(data,plan))throw Error('Invalid table stream member');
      const full=compactWords(samples,data[4],data[1]>=2),size=plan?.output??full;
      if(length+literal>limit||device+full>MAX_OUTPUT||expanded+data[2]>MAX_EXPANDED||
         (members.length+1)*samples>524288)break;
      parts.push(plan?.encounters??0,plan?.variants.length??0);
      length+=2+data.length;
      if(plan){parts.push(plan.variants);length+=plan.variants.length;}
      parts.push(data);
      for(const {block,appendix,repeats} of blocks){
        parts.push(repeats);length++;
        const {first,overlays,recipe,width}=block;
        const old=known.get(block),words=width+overlays.length;
        if(old){
          parts.push(old);length++;refs++;reusedWords+=words+recipe.length;
        }else{
          if(last===0xffffffff||words>MAX_WORDS)throw Error('Exhausted table stream');
          while(ring.length>=COUNT||retained+words>MAX_WORDS){
            const prior=ring.shift();known.delete(prior);retained-=prior.width+prior.overlays.length;
          }
          known.set(block,++last);ring.push(block);retained+=words;
          parts.push(0,overlays.length,recipe.length,first.length,first,overlays,recipe);
          length+=4+first.length+overlays.length+recipe.length;loads++;
        }
        if(appendix.length){parts.push(appendix);length+=appendix.length;}
      }
      expanded+=data[2];device+=full;
      members.push({owner:members.length+1,offset:output,length:size});output+=size;
    }
    if(!members.length)return null;
    if(length>limit)throw Error('Exceeded table stream budget');
    const data=new Uint32Array(length);
    data.set([TAG,1,length,samples,++generation,members.length,expanded]);
    let pos=7;
    for(const part of parts){
      if(typeof part==='number')data[pos++]=part;
      else{data.set(part,pos);pos+=part.length;}
    }
    if(pos!==length)throw Error('Incomplete table stream');
    return {data,members,output,tableRefs:refs,tableLoads:loads,reusedWords,literalWords:length-7};
  }
  return {pack};
}
function packCompiled(runner,entries){
  if(!sessions.has(runner))sessions.set(runner,session());
  return sessions.get(runner).pack(entries);
}
async function runCompiled(runner,frame,options){
  const {data,output,tableRefs,tableLoads,reusedWords,literalWords}=frame;
  const result=await runner.exchange(data,[{length:output+STATS,route:true,compact:true}],null,options);
  const [damageRows,damageHits,attackRows,attackHits,aviationRows,aviationHits,groundRows,groundHits]=result.subarray(output);
  if(result.length!==output+STATS||damageHits>damageRows||attackHits>attackRows||aviationHits>aviationRows||groundHits>groundRows||
     damageRows+attackRows+aviationRows+groundRows>data[2]){
    const error=Error('Invalid node compilation reply');runner.fail(error);throw error;
  }
  frame.compiler={damageRows,damageHits,attackRows,attackHits,aviationRows,aviationHits,groundRows,groundHits,
    residentFrames:1,tableRefs,tableLoads,reusedWords,literalWords};
  return result.subarray(0,output);
}
module.exports={TAG,session,packCompiled,runCompiled,literals};
