'use strict';
// Immutable index for the two large, string-keyed fact tables. Every probe
// compares the complete key. Zero is the empty offset, not a cached value.
function position(key,mask){
  let hash=0;
  for(let i=0;i<key.length;i++)hash=Math.imul(hash,31)+key.charCodeAt(i)|0;
  return (hash^(hash>>>16))&mask;
}
function packFacts({namespace,entries,tokens}){
  const hulls=namespace==='hullFeasibility';
  if(!hulls&&namespace!=='equipmentEligibility')return;
  let length=1;
  for(const [key,value] of entries){
    if(typeof key!=='string'||key.length>255||/[^\x00-\x7f]/.test(key))return;
    if(hulls?(!Array.isArray(value)||value.length>255||value.some(x=>!Number.isInteger(x)||x<0||x>255)):typeof value!=='boolean')return;
    length+=2+key.length+(hulls?value.length:0);
  }
  const size=2**Math.ceil(Math.log2(Math.max(2,entries.size*2)));
  const slots=new Uint32Array(new SharedArrayBuffer(4*size)),bytes=new Uint8Array(new SharedArrayBuffer(length));
  let offset=1;
  for(const [key,value] of entries){
    let i=position(key,size-1);
    while(slots[i])i=(i+1)&(size-1);
    slots[i]=offset;
    bytes[offset++]=key.length;
    for(let j=0;j<key.length;j++)bytes[offset++]=key.charCodeAt(j);
    if(hulls){bytes[offset++]=value.length;bytes.set(value,offset);offset+=value.length;}
    else bytes[offset++]=Number(value);
  }
  return {slots,bytes,hulls,tokens:new Map(tokens)};
}
function lookupFact({slots,bytes,hulls},key){
  const mask=slots.length-1;
  probe:for(let i=position(key,mask);slots[i];i=(i+1)&mask){
    let at=slots[i];
    if(bytes[at++]!==key.length)continue;
    for(let j=0;j<key.length;j++)if(bytes[at++]!==key.charCodeAt(j))continue probe;
    if(!hulls)return Boolean(bytes[at]);
    const count=bytes[at++],result=[];
    for(let j=0;j<count;j++)result.push(bytes[at++]);
    return result;
  }
}
module.exports={packFacts,lookupFact};
