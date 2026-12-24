'use strict';
const {MAX_WORDS}=require('./batch.cjs');
const {MAX_EXPANDED}=require('./route_batch.cjs');
const {ROUTE,compactWords}=require('./route_packet.cjs');
const TAG=0x46415a31;

// A large route's armor curves and aviation tables often recur at different
// alignments. Encode literals and backwards copies in words. The index is just
// a hint: a match must compare equal all the way to its last word.
function routeBlocks(request){
  const input=request.data;
  if(!(input instanceof Uint32Array)||input[0]!==ROUTE||input[1]!==2||input[2]!==input.length||
    input.length>MAX_EXPANDED||!input[3]||input[3]>16384||!input[4]||input[4]>12)return null;
  const index=new Uint32Array(65536),out=new Uint32Array(Math.min(MAX_WORDS,input.length+7));
  let pos=5,start=0;
  const literal=end=>{
    if(start===end)return true;
    if(pos+1+end-start>out.length)return false;
    out[pos++]=end-start;out.set(input.subarray(start,end),pos);pos+=end-start;
    return true;
  };
  for(let i=0;i+3<input.length;){
    const hint=Math.imul(input[i]^Math.imul(input[i+1],0x9e3779b1),0x1e35a7bd)>>>16;
    const prior=index[hint];index[hint]=i;
    let length=0;
    if(prior)while(i+length<input.length&&input[prior+length]===input[i+length])length++;
    if(length<4){i++;continue;}
    if(!literal(i)||pos+2>out.length)return null;
    out[pos++]=length|0x80000000;out[pos++]=i-prior;
    i+=length;start=i;
  }
  if(!literal(input.length))return null;
  out.set([TAG,1,pos,input[3],input.length]);
  return {data:out.subarray(0,pos),output:compactWords(input[3],input[4],true),members:[{request,owner:1}]};
}
module.exports={TAG,routeBlocks};
